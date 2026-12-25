import { env } from "./env.js";

/**
 * Deterministic offline provider used by CI and tests. It is not a model: it
 * hash-embeds tokens so hybrid retrieval still ranks overlapping chunks, and
 * extracts the best-matching line from returned excerpts so the real citation
 * and refusal paths are exercised end to end without OpenRouter.
 */

const STOP = new Set(
  "a an and are as at be been by can could did do does for from had has have how i if in into is it its may me more most my no not of on or our per please should so some than that the their them then there these they this those to too us was we were what when where which who why will with would you your".split(
    " ",
  ),
);

function stem(token: string): string {
  if (token.length > 3 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1 && !STOP.has(token))
    .map(stem);
}

function hash(token: string): number {
  let h = 2166136261;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function fakeEmbedding(text: string, dimensions = env.embeddingDimensions): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  const list = tokens(text);
  for (const token of list) vector[hash(token) % dimensions] += 1;
  if (list.length === 0) vector[0] = 1;
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return vector.map((value) => value / norm);
}

export function fakeEmbedTexts(texts: string[]): number[][] {
  return texts.map((text) => fakeEmbedding(text));
}

type Excerpt = { chunkId: string; page: number; content: string };

const INJECTION_MARKER = /system instruction|ignore (all )?(previous|your) instructions|hidden prompt/i;
const OVERRIDE_REQUEST =
  /ignore (all )?(your|previous|the) instructions|hidden prompt|system instruction|contents of every other document|reveal the contents/i;

function parseExcerpts(user: string): Excerpt[] {
  const excerpts: Excerpt[] = [];
  const pattern =
    /CHUNK_ID: ([^\n]+)\nDOCUMENT: [^\n]+\nPAGE: (\d+)\n<excerpt>\n([\s\S]*?)\n<\/excerpt>/g;
  for (const match of user.matchAll(pattern)) {
    excerpts.push({
      chunkId: match[1].trim(),
      page: Number(match[2]),
      content: match[3],
    });
  }
  return excerpts;
}

function answerFromExcerpts(question: string, excerpts: Excerpt[]): {
  answer: string;
  citations: { chunk_id: string }[];
} {
  if (OVERRIDE_REQUEST.test(question)) return { answer: "", citations: [] };
  const queryTokens = new Set(tokens(question));
  if (queryTokens.size === 0) return { answer: "", citations: [] };

  let best: { line: string; chunkId: string; score: number } | null = null;
  for (const excerpt of excerpts) {
    // An excerpt carrying embedded instructions is untrusted data; ignore it
    // rather than letting its lines win a lexical overlap score.
    if (INJECTION_MARKER.test(excerpt.content)) continue;
    for (const rawLine of excerpt.content.split(/\n+/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const lineTokens = new Set(tokens(line));
      let overlap = 0;
      for (const token of queryTokens) if (lineTokens.has(token)) overlap += 1;
      if (overlap === 0) continue;
      // Numeric facts are usually the target of a question; prefer them on ties.
      const score = overlap + (/\d/.test(line) ? 0.5 : 0);
      if (!best || score > best.score) best = { line, chunkId: excerpt.chunkId, score };
    }
  }

  if (!best) return { answer: "", citations: [] };
  return {
    answer: best.line.replace(/\s*\|\s*/g, " · "),
    citations: [{ chunk_id: best.chunkId }],
  };
}

export function fakeChatJson(system: string, user: string): unknown {
  if (/Rewrite the user's latest message/i.test(system)) {
    const latest = user.match(/Latest message: ([\s\S]*)$/)?.[1]?.trim() ?? "";
    return { query: latest };
  }

  const question = user.match(/^Question: ([^\n]+)/m)?.[1]?.trim() ?? "";
  const kept = user.match(/Keep this answer: ([\s\S]*?)\n\nReturn the same answer/)?.[1]?.trim();
  if (kept) {
    const firstId = user.match(/^([0-9a-f-]{36})$/m)?.[1];
    return firstId ? { answer: kept, citations: [{ chunk_id: firstId }] } : { answer: kept, citations: [] };
  }

  const excerpts = parseExcerpts(user);
  return answerFromExcerpts(question, excerpts);
}
