import assert from "node:assert/strict";
import test from "node:test";
import { bestQuote } from "../src/rag/answer.js";
import { rrfFuse } from "../src/rag/retrieve.js";
import type { RetrievedChunk } from "../src/rag/retrieve.js";

const chunk = (id: string, similarity = 0.4): RetrievedChunk => ({
  chunkId: id,
  documentId: "doc",
  documentName: "resume.pdf",
  page: 1,
  content: "text",
  similarity,
});

test("RRF ranks a chunk found by both arms first", () => {
  const vector = [chunk("a"), chunk("b"), chunk("c")];
  const lexical = [chunk("c"), chunk("d")];
  const fused = rrfFuse(vector, lexical, 4);
  assert.equal(fused[0].chunkId, "c", "found by both arms");
  assert.equal(fused[0].matchedBy, "both");
  assert.deepEqual(
    fused.map((f) => f.chunkId).sort(),
    ["a", "b", "c", "d"],
  );
});

test("RRF keeps a lexical-only hit that vectors missed", () => {
  const fused = rrfFuse([chunk("a")], [chunk("phone-chunk")], 2);
  const ids = fused.map((f) => f.chunkId);
  assert.ok(ids.includes("phone-chunk"));
  assert.equal(fused.find((f) => f.chunkId === "phone-chunk")?.matchedBy, "lexical");
});

test("RRF respects the limit", () => {
  const vector = Array.from({ length: 10 }, (_, i) => chunk(`v${i}`));
  assert.equal(rrfFuse(vector, [], 3).length, 3);
});

test("bestQuote picks the sentence that matches the answer", () => {
  const content =
    "Akash Mishra Blockchain and DeFi Engineer. Skills include Solidity and Hardhat. Contact: +91 98962 38086 | akashmishra9896@gmail.com. Education: Chitkara University.";
  const quote = bestQuote(content, "You can reach him at akashmishra9896@gmail.com or +91 98962 38086.");
  assert.match(quote, /Contact/i);
  assert.match(quote, /98962/);
});

test("bestQuote falls back to the chunk head when nothing matches", () => {
  const content = "Alpha beta gamma. Delta epsilon zeta.";
  assert.match(bestQuote(content, "completely unrelated words"), /^Alpha beta gamma/);
});
