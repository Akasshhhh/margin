import { Router } from "express";
import { query } from "../db.js";
import {
  SESSION_COOKIE,
  clearSessionCookie,
  createSession,
  destroySession,
  hashPassword,
  requireAuth,
  setSessionCookie,
  userOf,
  verifyPassword,
} from "../auth.js";

import { rateLimit } from "../ratelimit.js";

export const authRouter = Router();

const AUTH_LIMIT = 20;
const AUTH_WINDOW_MS = 60_000;

/** Cheap first line of defence against credential stuffing. */
function guardAuth(req: import("express").Request, res: import("express").Response): boolean {
  const result = rateLimit(`auth:${req.ip ?? "unknown"}`, AUTH_LIMIT, AUTH_WINDOW_MS);
  if (result.allowed) return true;
  res.setHeader("Retry-After", String(Math.ceil(result.retryAfterMs / 1000)));
  res.status(429).json({ error: "Too many attempts. Wait a minute and try again." });
  return false;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

authRouter.post("/signup", async (req, res) => {
  if (!guardAuth(req, res)) return;
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  if (!EMAIL.test(email) || email.length > 254) {
    res.status(400).json({ error: "Enter a valid email address" });
    return;
  }
  if (password.length < 8 || password.length > 200) {
    res.status(400).json({ error: "Password must be at least 8 characters" });
    return;
  }
  let row: { id: string; email: string };
  try {
    const created = await query<{ id: string; email: string }>(
      "insert into users(email, password_hash) values ($1, $2) returning id, email",
      [email, await hashPassword(password)],
    );
    row = created.rows[0];
  } catch (err) {
    if ((err as { code?: string }).code === "23505") {
      res.status(409).json({ error: "That email is already registered" });
      return;
    }
    throw err;
  }
  const { token, expires } = await createSession(row.id);
  setSessionCookie(res, token, expires);
  res.status(201).json({ user: row });
});

authRouter.post("/login", async (req, res) => {
  if (!guardAuth(req, res)) return;
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const found = await query<{ id: string; email: string; password_hash: string }>(
    "select id, email, password_hash from users where email = $1",
    [email],
  );
  const user = found.rows[0];
  const ok = user ? await verifyPassword(password, user.password_hash) : false;
  if (!ok) {
    res.status(401).json({ error: "Incorrect email or password" });
    return;
  }
  const { token, expires } = await createSession(user.id);
  setSessionCookie(res, token, expires);
  res.json({ user: { id: user.id, email: user.email } });
});

authRouter.post("/logout", async (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) await destroySession(token);
  clearSessionCookie(res);
  res.status(204).end();
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: userOf(req) });
});
