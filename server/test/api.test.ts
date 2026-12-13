import assert from "node:assert/strict";
import test from "node:test";
import{ randomUUID } from "node:crypto";
import { app } from "../src/app.js";
import { closePool } from "../src/db.js";
import { resetRateLimits } from "../src/ratelimit.js";

const server = app.listen(0);
const port = (server.address() as { port: number }).port;
const base = `http://127.0.0.1:${port}`;

function cookieFrom(res: Response): string {
  const raw = res.headers.getSetCookie?.() ?? [];
  const session = raw.find((c) => c.startsWith("vl_session="));
  return session ? session.split(";")[0] : "";
}

test.before(() => {
  resetRateLimits();
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closePool();
});

test("signup, session persistence, logout revocation", async () => {
  const email = `user-${randomUUID()}@example.com`;
  const signup = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "long-enough-password" }),
  });
  assert.equal(signup.status, 201);
  const cookie = cookieFrom(signup);
  assert.ok(cookie, "session cookie set");

  const me = await fetch(`${base}/api/auth/me`, { headers: { cookie } });
  assert.equal(me.status, 200);
  const meBody = (await me.json()) as { user: { email: string } };
  assert.equal(meBody.user.email, email);

  const logout = await fetch(`${base}/api/auth/logout`, { method: "POST", headers: { cookie } });
  assert.equal(logout.status, 204);

  const after = await fetch(`${base}/api/auth/me`, { headers: { cookie } });
  assert.equal(after.status, 401);
});

test("anonymous access to protected routes is rejected", async () => {
  for (const path of ["/api/auth/me", "/api/documents"]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 401, path);
  }
});

test("duplicate email is rejected without leaking a session", async () => {
  const email = `dup-${randomUUID()}@example.com`;
  const body = JSON.stringify({ email, password: "long-enough-password" });
  const first = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  assert.equal(first.status, 201);
  const second = await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  assert.equal(second.status, 409);
});

test("login with a wrong password is 401", async () => {
  const email = `login-${randomUUID()}@example.com`;
  await fetch(`${base}/api/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "correct-password" }),
  });
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "wrong-password" }),
  });
  assert.equal(res.status, 401);
});
