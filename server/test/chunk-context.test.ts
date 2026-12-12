import assert from "node:assert/strict";
import test from "node:test";
import { chunkPages } from "../src/ingest/chunk.js";
import type { PageBlock } from "../src/ingest/extract.js";

const block = (partial: Partial<PageBlock> & Pick<PageBlock, "page" | "type">): PageBlock => ({
  text: "",
  bbox: null,
  startOffset: 0,
  endOffset: 0,
  ...partial,
});

test("table chunks carry the page's nearest heading, prose chunks still exist", () => {
  const pages: PageBlock[] = [
    block({ page: 1, type: "prose", text: "2026 Tax Table — Head of Household" }),
    block({
      page: 1,
      type: "table",
      text: "Income | Tax",
      rows: [
        ["Income", "Tax"],
        ["48,350", "5,457"],
        ["48,400", "5,457"],
      ],
    }),
  ];
  const chunks = chunkPages(pages);
  const tables = chunks.filter((c) => c.contentType === "table");
  const prose = chunks.filter((c) => c.contentType === "prose");
  assert.ok(prose.length >= 1, "prose chunk kept");
  assert.ok(tables.length >= 1, "table chunk created");
  assert.match(tables[0].content, /^TABLE: 2026 Tax Table — Head of Household\n/);
  assert.match(tables[0].content, /48,350 \| 5,457/);
});

test("a table with no heading on its page is left unprefixed", () => {
  const pages: PageBlock[] = [
    block({
      page: 2,
      type: "table",
      text: "A | B",
      rows: [
        ["A", "B"],
        ["1", "2"],
      ],
    }),
  ];
  const chunks = chunkPages(pages);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].content.startsWith("TABLE:"), false);
});

test("heading resets between pages", () => {
  const pages: PageBlock[] = [
    block({ page: 1, type: "prose", text: "Earned Income Credit Table" }),
    block({ page: 2, type: "table", rows: [["A", "B"], ["1", "2"]], text: "A | B" }),
  ];
  const chunks = chunkPages(pages);
  const table = chunks.find((c) => c.contentType === "table");
  assert.ok(table);
  assert.equal(table.content.startsWith("TABLE: Earned"), false);
});
