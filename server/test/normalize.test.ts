import assert from "node:assert/strict";
import test from "node:test";
import { normalizeOutput, resolveCitations } from "../src/rag/answer.js";
import type { RetrievedChunk } from "../src/rag/retrieve.js";
import { selectChunks } from "../src/rag/retrieve.js";

const chunks: RetrievedChunk[] = [
  {
    chunkId: "11111111-1111-1111-1111-111111111111",
    documentId: "doc-a",
    documentName: "contract.pdf",
    page: 1,
    content: "Either party may terminate with 30 days written notice.",
    similarity: 0.4,
  },
];

test("canonical shape is preserved", () => {
  const out = normalizeOutput({
    answer: "30 days.",
    citations: [{ chunk_id: chunks[0].chunkId }],
  });
  assert.equal(out.answer, "30 days.");
  assert.equal(out.citations?.length, 1);
});

test("bare citation IDs are accepted", () => {
  const out = normalizeOutput({ answer: "30 days.", citations: [chunks[0].chunkId] });
  assert.deepEqual(out.citations, [{ chunk_id: chunks[0].chunkId }]);
});

test("an answer under a question-shaped key is recovered", () => {
  const out = normalizeOutput({
    days_written_notice_required_to_terminate: 30,
    citations: [chunks[0].chunkId],
  });
  assert.ok(out.answer);
  assert.match(out.answer!, /30/);
  assert.equal(resolveCitations(chunks, out).length, 1, "still resolves to real evidence");
});

test("a response with no answer field and no usable value fails closed", () => {
  const out = normalizeOutput({ citations: [chunks[0].chunkId] });
  assert.equal(out.answer, undefined);
});

test("scoped selects honour topK instead of the per-document cap", () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ documentId: "only", n: i }));
  assert.equal(selectChunks(many, { scoped: true, limit: 8, maxPerDocument: 4 }).length, 8);
});
