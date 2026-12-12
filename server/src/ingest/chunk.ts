import type { BBox, PageBlock } from "./extract.js";

export type ChunkInput = {
  page: number;
  content: string;
  contentType: "prose" | "table";
  bbox: BBox | null;
  startOffset: number;
  endOffset: number;
};

// ~700 tokens at ~4 chars/token.
const MAX_CHARS = 2800;
const OVERLAP_CHARS = Math.floor(MAX_CHARS * 0.15);

export function chunkPages(pages: PageBlock[]): ChunkInput[] {
  const chunks: ChunkInput[] = [];
  let currentPage = 0;
  let heading = "";

  for (const block of pages) {
    if (block.page !== currentPage) {
      currentPage = block.page;
      heading = "";
    }
    if (block.type === "prose") {
      const firstLine = block.text.trim().split("\n")[0].trim();
      if (firstLine.length >= 3 && firstLine.length <= 160) heading = firstLine;
    }
    if (block.type === "table" && block.rows && block.rows.length > 0) {
      const prefix = heading ? `TABLE: ${heading}\n` : "";
      for (const content of splitTable(block.rows)) {
        chunks.push({
          page: block.page,
          content: prefix + content,
          contentType: "table",
          bbox: block.bbox,
          startOffset: block.startOffset,
          endOffset: block.endOffset,
        });
      }
      continue;
    }

    for (const piece of splitProse(block.text)) {
      chunks.push({
        page: block.page,
        content: piece.text,
        contentType: "prose",
        bbox: block.bbox,
        startOffset: block.startOffset + piece.start,
        endOffset: block.startOffset + piece.end,
      });
    }
  }

  return chunks;
}

function splitProse(text: string): { text: string; start: number; end: number }[] {
  const out: { text: string; start: number; end: number }[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + MAX_CHARS);
    if (end < text.length) {
      const window = text.slice(start, end);
      const cut = Math.max(window.lastIndexOf("\n"), window.lastIndexOf(" "));
      if (cut > OVERLAP_CHARS) end = start + cut;
    }
    const piece = text.slice(start, end).trim();
    if (piece) out.push({ text: piece, start, end });
    if (end >= text.length) break;
    start = Math.max(start + 1, end - OVERLAP_CHARS);
  }
  return out;
}

function splitTable(rows: string[][]): string[] {
  const header = rows[0].join(" | ");
  const out: string[] = [];
  let current = [header];
  let length = header.length;

  for (const row of rows.slice(1)) {
    const line = row.join(" | ");
    // Never split a row; start a new chunk (with the header repeated) when it would overflow.
    if (current.length > 1 && length + 1 + line.length > MAX_CHARS) {
      out.push(current.join("\n"));
      current = [header];
      length = header.length;
    }
    current.push(line);
    length += 1 + line.length;
  }

  out.push(current.join("\n"));
  return out;
}
