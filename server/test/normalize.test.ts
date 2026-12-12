import assert from "node:assert/strict";
import test from "node:test";
import { normalizeOutput, resolveCitations } from "../src/rag/answer.js";
import type { RetrievedChunk } from "../src/rag/retrieve.js";

const chunk: RetrievedChunk = {
  chunkId: "11111111-1111-1111-1111-111111111111",
  documentId: "doc-a",
  documentName: "resume.pdf",
  page: 1,
  content: "Junior AI Full Stack Engineer | CloudJune Private Limited",
  similarity: 0.37,
};

test("canonical shape", () => {
  const out = normalizeOutput({ answer: "CloudJune", citations: [{ chunk_id: chunk.chunkId }] });
  assert.equal(out.answer, "CloudJune");
  assert.equal(resolveCitations([chunk], out).length, 1);
});

test("bare ID strings", () => {
  const out = normalizeOutput({ answer: "CloudJune", citations: [chunk.chunkId] });
  assert.equal(resolveCitations([chunk], out).length, 1);
});

test("a single citation OBJECT instead of an array", () => {
  const out = normalizeOutput({ answer: "CloudJune", citations: { chunk_id: chunk.chunkId } });
  assert.equal(resolveCitations([chunk], out).length, 1);
});

test("alternate id keys: id / chunkId / source", () => {
  for (const key of ["id", "chunkId", "source"]) {
    const out = normalizeOutput({ answer: "CloudJune", citations: [{ [key]: chunk.chunkId }] });
    assert.equal(resolveCitations([chunk], out).length, 1, key);
  }
});

test("singular `citation` key and `sources` key", () => {
  assert.equal(
    resolveCitations([chunk], normalizeOutput({ answer: "x", citation: { id: chunk.chunkId } })).length,
    1,
  );
  assert.equal(
    resolveCitations([chunk], normalizeOutput({ answer: "x", sources: [chunk.chunkId] })).length,
    1,
  );
});

test("question-shaped answer key is recovered", () => {
  const out = normalizeOutput({ days_written_notice: 30, citations: [chunk.chunkId] });
  assert.match(out.answer ?? "", /30/);
});

test("unknown ids are still dropped (no invented evidence)", () => {
  const out = normalizeOutput({ answer: "x", citations: ["99999999-9999-9999-9999-999999999999"] });
  assert.deepEqual(resolveCitations([chunk], out), []);
});

test("no answer fails closed even with a valid citation", () => {
  const out = normalizeOutput({ citations: [chunk.chunkId] });
  assert.equal(out.answer, undefined);
});
