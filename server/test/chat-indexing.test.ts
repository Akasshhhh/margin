import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { query, closePool } from "../src/db.js";
import { resetRateLimits } from "../src/ratelimit.js";

process.env.RAG_READY_WAIT_MS = "300";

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
  const setCookie = res.headers.getSetCookie?.() ?? [];
  const session = setCookie.find((c) => c.startsWith("vl_session="));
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

async function seedAccountWithVersion(status: string) {
  const email = `indexing-${randomUUID()}@example.com`;
  const signup = await api("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "indexing-password" }),
  });
  assert.equal(signup.status, 201);
  const { user } = (await signup.json()) as { user: { id: string } };
  const docId = randomUUID();
  const versionId = randomUUID();
  await query("insert into documents(id, user_id, name) values ($1, $2, 'policy.pdf')", [
    docId,
    user.id,
  ]);
  await query(
    `insert into document_versions(id, document_id, version, status, storage_path, original_filename)
     values ($1, $2, 1, $3, '/tmp/none.pdf', 'policy.pdf')`,
    [versionId, docId, status],
  );
  return { userId: user.id, docId };
}

const ask = (documentId: string) =>
  api("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "What is the termination notice period?", documentId }),
  });

test("a scoped question during indexing returns an explicit state, not a refusal", async () => {
  const { userId, docId } = await seedAccountWithVersion("processing");
  try {
    const res = await ask(docId);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      status: string;
      pendingDocuments: { id: string }[];
      retryAfterMs: number;
      answer?: string;
    };
    assert.equal(body.status, "indexing");
    assert.equal(body.pendingDocuments.length, 1);
    assert.equal(body.pendingDocuments[0].id, docId);
    assert.ok(body.retryAfterMs > 0);
    assert.equal(body.answer, undefined, "no answer text is fabricated while indexing");
  } finally {
    await query("delete from users where id = $1", [userId]);
  }
});

test("a failed update tells the client to stop polling and retry", async () => {
  const { userId, docId } = await seedAccountWithVersion("failed");
  try {
    const res = await ask(docId);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { status: string; retryAfterMs: number; failed?: boolean };
    assert.equal(body.status, "indexing");
    assert.equal(body.failed, true);
    assert.equal(body.retryAfterMs, 0);
  } finally {
    await query("delete from users where id = $1", [userId]);
  }
});

test("a greeting is a conversational reply, not a refusal", async () => {
  const email = `greet-${randomUUID()}@example.com`;
  const signup = await api("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "greeting-password" }),
  });
  assert.equal(signup.status, 201);

  const res = await api("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "yooo" }),
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    kind: string;
    refused: boolean;
    answer: string;
    citations: unknown[];
  };
  assert.equal(body.kind, "clarify");
  assert.equal(body.refused, false);
  assert.deepEqual(body.citations, []);
  assert.match(body.answer, /ask me anything/i);

  const { user } = (await (
    await api("/api/auth/me")
  ).json()) as { user: { id: string } };
  await query("delete from users where id = $1", [user.id]);
});
