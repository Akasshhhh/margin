import assert from "node:assert/strict";
import test from "node:test";
import { diversify } from "../src/rag/retrieve.js";

const chunk = (documentId: string, n: number) => ({ documentId, n });

test("diversify caps chunks per document so other documents stay visible", () => {
  const input = [
    ...Array.from({ length: 6 }, (_, i) => chunk("doc-a", i)),
    ...Array.from({ length: 2 }, (_, i) => chunk("doc-b", i)),
  ];
  const out = diversify(input, 6, 4);
  assert.equal(out.length, 6);
  assert.equal(out.filter((c) => c.documentId === "doc-a").length, 4);
  assert.equal(out.filter((c) => c.documentId === "doc-b").length, 2);
});

test("diversify keeps ranking order and fills up to the limit", () => {
  const input = [chunk("a", 1), chunk("a", 2), chunk("b", 3), chunk("a", 4), chunk("b", 5)];
  const out = diversify(input, 4, 2);
  assert.deepEqual(
    out.map((c) => `${c.documentId}${c.n}`),
    ["a1", "a2", "b3", "b5"],
  );
});
