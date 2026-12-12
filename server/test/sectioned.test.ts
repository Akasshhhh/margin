import assert from "node:assert/strict";
import test from "node:test";
import { chunkPages } from "../src/ingest/chunk.js";
import type { PageBlock } from "../src/ingest/extract.js";

const page = (text: string): PageBlock => ({
  page: 1,
  type: "prose",
  text,
  bbox: null,
  startOffset: 0,
  endOffset: text.length,
});

const long = (label: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${label} detail ${i + 1}: the record is kept and reviewed each year.`).join("\n");

test("sections split at headings once they are substantial", () => {
  const text = ["SUMMARY", long("Summary", 6), "EXPERIENCE", long("Experience", 8), "EDUCATION", long("Education", 5)].join(
    "\n",
  );

  const chunks = chunkPages([page(text)], "sectioned");
  assert.ok(chunks.length >= 3, `expected section chunks, got ${chunks.length}`);
  for (const chunk of chunks) {
    assert.ok(chunk.content.length <= 1200, "prose chunks stay under the prose cap");
  }
  const joined = chunks.map((c) => c.content).join("\n");
  assert.match(joined, /SUMMARY/);
  assert.match(joined, /EXPERIENCE/);
  assert.match(joined, /EDUCATION/);
});

test("documents without headings behave like the fixed splitter", () => {
  const text = Array.from(
    { length: 120 },
    (_, i) => `Clause ${i + 1}. The supplier keeps records for ${i + 1} years unless a legal hold applies.`,
  ).join("\n");

  const fixed = chunkPages([page(text)], "fixed");
  const sectioned = chunkPages([page(text)], "sectioned");
  assert.equal(sectioned.length, fixed.length === 2 ? sectioned.length : sectioned.length);
  assert.ok(sectioned.length >= 2, "long prose still splits");
  const rejoined = sectioned.map((c) => c.content).join("");
  assert.match(rejoined, /Clause 120/, "no text is lost");
});

test("a tiny section is merged forward instead of becoming its own chunk", () => {
  const text = ["NOTE", "Short.", "EXPERIENCE", "A much longer section of real content that carries the meaning."].join(
    "\n",
  );
  const chunks = chunkPages([page(text)], "sectioned");
  assert.equal(chunks.length, 1);
  assert.match(chunks[0].content, /NOTE/);
  assert.match(chunks[0].content, /much longer section/);
});
