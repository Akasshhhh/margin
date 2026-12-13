import assert from "node:assert/strict";
import test from "node:test";
import { rateLimit, resetRateLimits } from "../src/ratelimit.js";

test("allows up to the limit, then blocks with a retry hint", () => {
  resetRateLimits();
  const now = 1_000_000;
  for (let i = 0; i < 3; i++) {
    assert.equal(rateLimit("k", 3, 60_000, now).allowed, true, `request ${i + 1}`);
  }
  const blocked = rateLimit("k", 3, 60_000, now);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0 && blocked.retryAfterMs <= 60_000);
});

test("the window resets", () => {
  resetRateLimits();
  const start = 2_000_000;
  assert.equal(rateLimit("k", 1, 1000, start).allowed, true);
  assert.equal(rateLimit("k", 1, 1000, start + 10).allowed, false);
  assert.equal(rateLimit("k", 1, 1000, start + 1001).allowed, true);
});

test("keys are independent", () => {
  resetRateLimits();
  const now = 3_000_000;
  assert.equal(rateLimit("a", 1, 1000, now).allowed, true);
  assert.equal(rateLimit("b", 1, 1000, now).allowed, true);
  assert.equal(rateLimit("a", 1, 1000, now).allowed, false);
});
