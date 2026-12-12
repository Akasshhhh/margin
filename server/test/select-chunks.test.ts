import assert from "node:assert/strict";
import test from "node:test";
import { selectChunks } from "../src/rag/retrieve.js";

const chunk = (documentId: string, n: number) => ({ documentId, n });

test("scoped retrieval is not capped per document", () => {
  const input = Array.from({ length: 10 }, (_, i) => chunk("only", i));
  const out = selectChunks(input, { scoped: true, limit: 8, maxPerDocument: 4 });
  assert.equal(out.length, 8, "topK is honoured, not the per-document cap");
});

test("library-wide retrieval still caps per document", () => {
  const input = [...Array.from({ length: 6 }, (_, i) => chunk("a", i)), chunk("b", 9)];
  const out = selectChunks(input, { scoped: false, limit: 8, maxPerDocument: 4 });
  assert.equal(out.filter((c) => c.documentId === "a").length, 4);
  assert.equal(out.filter((c) => c.documentId === "b").length, 1);
});
