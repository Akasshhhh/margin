import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { query, closePool } from "../src/db.js";
import { resetRateLimits } from "../src/ratelimit.js";

process.env.RAG_READY_WAIT_MS = "50";
const { app } = await import("../src/app.js");

const server = app.listen(0);
const port = (server.address() as { port: number }).port;
const base = `http://127.0.0.1:${port}`;
let cookie = "";

async function api(path: string, init: RequestInit = {}) {
  const res = await fetch(base + path, {
    ...init,
    headers: { ...(init.headers ?? {}), ...(cookie ? { cookie } : {}) },
  });
  const session = (res.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("vl_session="));
  if (session) cookie = session.split(";")[0];
  return res;
}

test.before(() => {
  resetRateLimits();
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closePool();
});

async function account() {
  const email = `sources-${randomUUID()}@example.com`;
  const res = await api("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "sources-password" }),
  });
  assert.equal(res.status, 201);
  const { user } = (await res.json()) as { user: { id: string } };
  return user.id;
}

async function seedDocument(userId: string, name: string): Promise<string> {
  const id = randomUUID();
  await query("insert into documents(id, user_id, name) values ($1, $2, $3)", [id, userId, name]);
  return id;
}

test("an empty source set is rejected instead of silently answering", async () => {
  const userId = await account();
  try {
    const res = await api("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "What is this?", documentIds: [] }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: string };
    assert.match(body.error, /at least one document/i);
  } finally {
    await query("delete from users where id = $1", [userId]);
  }
});

test("a source that is not yours is a 404, not an empty answer", async () => {
  const owner = await account();
  const docId = await seedDocument(owner, "private.pdf");
  cookie = "";
  const stranger = await account();
  try {
    const res = await api("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "What is this?", documentIds: [docId] }),
    });
    assert.equal(res.status, 404);
  } finally {
    await query("delete from users where id in ($1, $2)", [owner, stranger]);
  }
});

test("a conversation remembers the documents it was scoped to", async () => {
  const userId = await account();
  try {
    const first = await seedDocument(userId, "one.pdf");
    const second = await seedDocument(userId, "two.pdf");
    const conversationId = randomUUID();
    await query(
      "insert into conversations(id, user_id, document_ids, scope) values ($1, $2, $3, 'document')",
      [conversationId, userId, [first, second]],
    );

    const detail = (await (await api(`/api/conversations/${conversationId}`)).json()) as {
      conversation: { documentIds: string[] | null; documentNames: string[] };
    };
    assert.deepEqual([...(detail.conversation.documentIds ?? [])].sort(), [first, second].sort());
    assert.deepEqual([...detail.conversation.documentNames].sort(), ["one.pdf", "two.pdf"]);

    const list = (await (await api("/api/conversations")).json()) as {
      conversations: { documentIds: string[] | null; documentNames: string[] }[];
    };
    assert.equal(list.conversations.length, 1);
    assert.equal(list.conversations[0].documentNames.length, 2);
  } finally {
    await query("delete from users where id = $1", [userId]);
  }
});
