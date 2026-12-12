import type { BBox, PageBlock } from "./extract.js";

export type ChunkInput = {
  page: number;
  content: string;
  contentType: "prose" | "table";
  bbox: BBox | null;
  startOffset: number;
  endOffset: number;
};

// Tables need more room per chunk than prose: rows must stay intact.
const MAX_CHARS = 2800;
const OVERLAP_CHARS = Math.floor(MAX_CHARS * 0.15);

// Prose splits at section headings and aims at ~300 tokens per chunk.
const PROSE_MAX_CHARS = 1200;
const PROSE_OVERLAP_CHARS = Math.floor(PROSE_MAX_CHARS * 0.15);
const MIN_SECTION_CHARS = 300;

export type ChunkStrategy = "fixed" | "sectioned";

export function chunkPages(pages: PageBlock[], strategy: ChunkStrategy = "sectioned"): ChunkInput[] {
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

    for (const piece of splitProseStrategy(block.text, strategy)) {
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

function isHeading(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 3 || trimmed.length > 80) return false;
  const letters = trimmed.replace(/[^A-Za-z]/g, "");
  if (letters.length < 3) return false;
  const upper = letters.replace(/[^A-Z]/g, "").length / letters.length;
  return upper > 0.85 && trimmed.split(/\s+/).length <= 8;
}

/** Split prose at ALL-CAPS-ish headings; documents without headings are unaffected. */
function sectionRanges(text: string): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  let offset = 0;
  let currentStart = 0;
  let found = false;
  for (const line of text.split("\n")) {
    if (isHeading(line) && offset > currentStart) {
      ranges.push({ start: currentStart, end: offset });
      currentStart = offset;
      found = true;
    }
    offset += line.length + 1;
  }
  ranges.push({ start: currentStart, end: text.length });
  return found ? ranges : [];
}

function splitProseStrategy(
  text: string,
  strategy: ChunkStrategy,
): { text: string; start: number; end: number }[] {
  if (strategy === "fixed") return splitProse(text, MAX_CHARS, OVERLAP_CHARS);

  const sections = sectionRanges(text);
  // No headings: behave exactly like the fixed splitter, just at the prose size.
  if (sections.length === 0) return splitProse(text, PROSE_MAX_CHARS, PROSE_OVERLAP_CHARS);

  // A short section on its own has no context; merge it into the next one.
  const merged: { start: number; end: number }[] = [];
  let pendingStart: number | null = null;
  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    const start: number = pendingStart ?? section.start;
    const length = section.end - start;
    const isLast = i === sections.length - 1;
    if (length < MIN_SECTION_CHARS && !isLast) {
      pendingStart = start;
      continue;
    }
    merged.push({ start, end: section.end });
    pendingStart = null;
  }

  const out: { text: string; start: number; end: number }[] = [];
  for (const range of merged) {
    for (const piece of splitProse(text.slice(range.start, range.end), PROSE_MAX_CHARS, PROSE_OVERLAP_CHARS)) {
      out.push({ text: piece.text, start: range.start + piece.start, end: range.start + piece.end });
    }
  }
  return out;
}

function splitProse(
  text: string,
  maxChars: number,
  overlapChars: number,
): { text: string; start: number; end: number }[] {
  const out: { text: string; start: number; end: number }[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + maxChars);
    if (end < text.length) {
      const window = text.slice(start, end);
      const cut = Math.max(window.lastIndexOf("\n"), window.lastIndexOf(" "));
      if (cut > overlapChars) end = start + cut;
    }
    const piece = text.slice(start, end).trim();
    if (piece) out.push({ text: piece, start, end });
    if (end >= text.length) break;
    start = Math.max(start + 1, end - overlapChars);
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
