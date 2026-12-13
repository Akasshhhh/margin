import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeText } from "../src/text.js";

test("NUL bytes are removed", () => {
  assert.equal(sanitizeText("a\u0000b\u0000c"), "abc");
});

test("other C0 controls are removed but tabs and newlines survive", () => {
  const input = "line1\u0001\u0002\nline2\tvalue\u0007\u001f end";
  assert.equal(sanitizeText(input), "line1\nline2\tvalue end");
});

test("ordinary text and unicode are untouched", () => {
  const input = "Records kept for 2 years — §4.1 · café";
  assert.equal(sanitizeText(input), input);
});

test("DEL is removed", () => {
  assert.equal(sanitizeText("a\u007fb"), "ab");
});
