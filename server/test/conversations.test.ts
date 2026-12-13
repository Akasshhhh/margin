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

test("conversation list is per-user, newest first, with the first question as title", async () => {
  const email = `conv-${randomUUID()}@example.com`;
  const signup = await api("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "conversations-password" }),
  });
  assert.equal(signup.status, 201);
  const { user } = (await signup.json()) as { user: { id: string } };

  const older = randomUUID();
  const newer = randomUUID();
  for (const [id, title, minutesAgo] of [
    [older, "Which companies did he work at?", 10],
    [newer, "What is the notice period?", 1],
  ] as const) {
    await query(
      "insert into conversations(id, user_id, scope, created_at) values ($1, $2, 'all', now() - ($3 || ' minutes')::interval)",
      [id, user.id, String(minutesAgo)],
    );
    await query(
      "insert into messages(conversation_id, role, content, created_at) values ($1, 'user', $2, now() - ($3 || ' minutes')::interval)",
      [id, title, String(minutesAgo)],
    );
  }

  const res = await api("/api/conversations");
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    conversations: { id: string; title: string; messageCount: number }[];
  };
  assert.equal(body.conversations.length, 2);
  assert.equal(body.conversations[0].id, newer, "newest first");
  assert.match(body.conversations[0].title, /notice period/);
  assert.equal(body.conversations[0].messageCount, 1);

  // Another user must not see them.
  cookie = "";
  const otherEmail = `conv-other-${randomUUID()}@example.com`;
  const other = await api("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: otherEmail, password: "conversations-password" }),
  });
  assert.equal(other.status, 201);
  const otherList = (await (await api("/api/conversations")).json()) as { conversations: unknown[] };
  assert.equal(otherList.conversations.length, 0, "tenant isolation on the list");

  await query("delete from users where email in ($1, $2)", [email, otherEmail]);
});
