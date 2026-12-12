import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { chunkPages } from "../src/ingest/chunk.js";
import { extractPages, type PageBlock } from "../src/ingest/extract.js";

function proseBlock(page: number, text: string): PageBlock {
  return { page, type: "prose", text, bbox: null, startOffset: 0, endOffset: text.length };
}

function tableBlock(page: number, rows: string[][]): PageBlock {
  return {
    page,
    type: "table",
    text: rows.map((r) => r.join(" | ")).join("\n"),
    rows,
    bbox: null,
    startOffset: 0,
    endOffset: 0,
  };
}

test("chunkPages never spans pages and keeps overlap bounded", () => {
  const long = Array.from({ length: 120 }, (_, i) => `page one sentence ${i} about retrieval.`).join(" ");
  const other = "second page starts here and stays on page two.";
  const chunks = chunkPages([proseBlock(1, long), proseBlock(2, other)]);

  assert.ok(chunks.length >= 3);
  for (const chunk of chunks) {
    assert.ok(chunk.content.length <= 2800);
  }
  assert.deepEqual(
    chunks.filter((c) => c.content.includes("second page")).map((c) => c.page),
    [2],
  );
  for (const chunk of chunks.filter((c) => c.page === 2)) assert.ok(!chunk.content.includes("retrieval"));
});

test("chunkPages repeats the table header in every chunk and never splits a row", () => {
  const header = ["Item", "Details"];
  const rows = [header, ...Array.from({ length: 60 }, (_, i) => [`Item ${i}`, `Details for item ${i} `.padEnd(60, "x")])];
  const chunks = chunkPages([tableBlock(3, rows)]);

  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) {
    assert.equal(chunk.contentType, "table");
    assert.equal(chunk.page, 3);
    assert.equal(chunk.content.split("\n")[0], header.join(" | "));
  }
  const expected = new Set(rows.slice(1).map((r) => r.join(" | ")));
  for (const chunk of chunks) {
    for (const line of chunk.content.split("\n").slice(1)) {
      assert.ok(expected.has(line), `row was split or mangled: ${line}`);
    }
  }
});

test("chunkPages keeps a single oversized table row intact", () => {
  const header = ["Item", "Details"];
  const huge = ["Huge", "y".repeat(4000)];
  const chunks = chunkPages([tableBlock(1, [header, huge])]);
  const last = chunks[chunks.length - 1].content;

  assert.equal(chunks.length, 1);
  assert.ok(last.includes(huge.join(" | ")));
  assert.equal(last.split("\n")[0], header.join(" | "));
});

test("extractPages reads the brief PDF page by page", async () => {
  const pdf = await readFile(
    new URL("../../ViralLens_Take-Home__Chat_With_Your_Documents.pdf", import.meta.url),
  );
  const { pageCount, warnings, pages } = await extractPages(pdf);

  assert.ok(pageCount >= 2);
  assert.ok(pages.length > 0);
  assert.ok(pages.every((page) => page.page >= 1 && page.page <= pageCount));
  const text = pages.map((page) => page.text).join("\n");
  assert.ok(text.replace(/\s/g, "").length > 200, "expected extractable text");
  assert.ok(pages.some((page) => page.text.includes("ViralLens")));
  for (const page of pages) {
    assert.ok(page.startOffset >= 0 && page.endOffset > page.startOffset);
    assert.ok(["prose", "table"].includes(page.type));
  }
  assert.ok(Array.isArray(warnings));
});
