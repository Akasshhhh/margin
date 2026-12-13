import assert from "node:assert/strict";
import test from "node:test";
import { friendlyIngestError } from "../src/errors.js";

test("NUL-byte failure explains itself", () => {
  const out = friendlyIngestError('invalid byte sequence for encoding "UTF8": 0x00');
  assert.match(out, /text encoding/i);
  assert.match(out, /re-export/i);
  assert.doesNotMatch(out, /byte sequence/);
});

test("scanned document explains OCR is missing", () => {
  assert.match(friendlyIngestError("No extractable text found in PDF"), /scanned/i);
});

test("encrypted PDF", () => {
  assert.match(friendlyIngestError("PasswordException: password required"), /password/i);
});

test("page limit keeps the real number", () => {
  const raw = "PDF has 400 pages; the limit is 100";
  assert.equal(friendlyIngestError(raw), raw);
});

test("unknown errors are trimmed, not hidden", () => {
  const raw = "x".repeat(400);
  const out = friendlyIngestError(raw);
  assert.ok(out.length <= 201);
  assert.match(out, /…$/);
});
