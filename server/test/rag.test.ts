import assert from "node:assert/strict";
import test from "node:test";
import { resolveCitations } from "../src/rag/answer.js";
import type { RetrievedChunk } from "../src/rag/retrieve.js";

const chunks: RetrievedChunk[] = [
  {
    chunkId: "11111111-1111-1111-1111-111111111111",
    documentId: "doc-a",
    documentName: "contract.pdf",
    page: 7,
    content: "Termination requires 30 days written notice.  Extra   spaces.",
    similarity: 0.8,
  },
  {
    chunkId: "22222222-2222-2222-2222-222222222222",
    documentId: "doc-b",
    documentName: "policy.pdf",
    page: 2,
    content: "Refunds are processed within 14 days.",
    similarity: 0.6,
  },
];

test("resolves only chunk IDs that were actually retrieved", () => {
  const out = resolveCitations(chunks, {
    citations: [
      { chunk_id: chunks[0].chunkId },
      { chunk_id: "99999999-9999-9999-9999-999999999999" },
    ],
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].chunkId, chunks[0].chunkId);
  assert.equal(out[0].page, 7);
  assert.match(out[0].quote, /Termination requires 30 days/);
});

test("drops duplicate citations and preserves stored text", () => {
  const out = resolveCitations(chunks, {
    citations: [{ chunk_id: chunks[1].chunkId }, { chunk_id: chunks[1].chunkId }],
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].documentName, "policy.pdf");
  assert.match(out[0].quote, /Refunds are processed/);
});

test("no valid citations yields an empty list (caller refuses)", () => {
  assert.deepEqual(resolveCitations(chunks, { citations: [] }), []);
  assert.deepEqual(resolveCitations(chunks, { citations: [{ chunk_id: "nope" }] }), []);
  assert.deepEqual(resolveCitations(chunks, {}), []);
});
