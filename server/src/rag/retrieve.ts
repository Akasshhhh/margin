import { query } from "../db.js";
import { embedTexts } from "../ai.js";
import { env } from "../env.js";

export type MatchKind = "vector" | "lexical" | "both";

export type RetrievedChunk = {
  chunkId: string;
  documentId: string;
  documentName: string;
  page: number;
  content: string;
  similarity: number;
  matchedBy?: MatchKind;
};

type Row = {
  id: string;
  document_id: string;
  name: string;
  page: number;
  content: string;
  similarity?: string | number;
};

const POOL = () => env.topK * 5;

function mapRow(row: Row, similarity: number): RetrievedChunk {
  return {
    chunkId: row.id,
    documentId: row.document_id,
    documentName: row.name,
    page: row.page,
    content: row.content,
    similarity,
  };
}

/**
 * Reciprocal-rank fusion. Dense vectors miss short lexical queries ("phone",
 * an invoice number, an exact figure) because one long chunk dilutes them;
 * full-text search catches those. Fusing by rank keeps both arms comparable
 * without having to calibrate two score scales.
 */
export function rrfFuse(
  vector: RetrievedChunk[],
  lexical: RetrievedChunk[],
  limit: number,
  k = 60,
): RetrievedChunk[] {
  const fused = new Map<string, { chunk: RetrievedChunk; score: number; kinds: Set<MatchKind> }>();

  vector.forEach((chunk, index) => {
    fused.set(chunk.chunkId, {
      chunk: { ...chunk, matchedBy: "vector" },
      score: 1 / (k + index + 1),
      kinds: new Set<MatchKind>(["vector"]),
    });
  });

  lexical.forEach((chunk, index) => {
    const existing = fused.get(chunk.chunkId);
    if (existing) {
      existing.score += 1 / (k + index + 1);
      existing.kinds.add("lexical");
      existing.chunk.matchedBy = "both";
    } else {
      fused.set(chunk.chunkId, {
        chunk: { ...chunk, matchedBy: "lexical" },
        score: 1 / (k + index + 1),
        kinds: new Set<MatchKind>(["lexical"]),
      });
    }
  });

  return [...fused.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.chunk);
}

export async function retrieveChunks(args: {
  userId: string;
  /** null = the whole library; an array restricts retrieval to those documents. */
  documentIds?: string[] | null;
  question: string;
}): Promise<RetrievedChunk[]> {
  const scoped = Array.isArray(args.documentIds);
  if (scoped && args.documentIds!.length === 0) return [];
  const [embedding] = await embedTexts([args.question]);
  const base: unknown[] = [args.userId, JSON.stringify(embedding), env.embeddingModel];
  let scope = "";
  if (scoped) {
    base.push(args.documentIds);
    scope = " and d.id = any($4::uuid[])";
  }

  const vector = await query<Row>(
    `select c.id, c.document_id, d.name, c.page, c.content,
            1 - (c.embedding <=> $2::vector) as similarity
       from chunks c
       join documents d on d.id = c.document_id and d.active_version_id = c.version_id
       join document_versions v on v.id = c.version_id and v.status = 'ready'
      where d.user_id = $1
        and c.embedding_model = $3${scope}
      order by c.embedding <=> $2::vector
      limit ${POOL()}`,
    base,
  );

  // Lexical arm: exact tokens, figures, emails, phone numbers.
  const lexicalParams: unknown[] = [args.userId, args.question];
  let lexicalScope = "";
  if (scoped) {
    lexicalParams.push(args.documentIds);
    lexicalScope = " and d.id = any($3::uuid[])";
  }
  const lexical = await query<Row>(
    `select c.id, c.document_id, d.name, c.page, c.content
       from chunks c
       join documents d on d.id = c.document_id and d.active_version_id = c.version_id
       join document_versions v on v.id = c.version_id and v.status = 'ready'
      where d.user_id = $1
        and to_tsvector('english', c.content) @@ websearch_to_tsquery('english', $2)${lexicalScope}
      order by ts_rank(to_tsvector('english', c.content), websearch_to_tsquery('english', $2)) desc
      limit ${POOL()}`,
    lexicalParams,
  );

  const mappedVector = vector.rows.map((row) => mapRow(row, Number(row.similarity)));
  const mappedLexical = lexical.rows.map((row) => mapRow(row, 0));

  const fused = rrfFuse(mappedVector, mappedLexical, env.topK * 3);

  // Scoped to one document there is nothing to diversify: a per-document cap
  // would silently reduce topK.
  if (scoped) return fused.slice(0, env.topK);
  return diversify(fused, env.topK, env.maxPerDocument);
}

// Keep the best chunks but cap how many come from one document, so a
// comparison question still sees the other documents.
export function diversify<T extends { documentId: string }>(
  chunks: T[],
  limit: number,
  maxPerDocument: number,
): T[] {
  const perDocument = new Map<string, number>();
  const out: T[] = [];
  for (const chunk of chunks) {
    const used = perDocument.get(chunk.documentId) ?? 0;
    if (used >= maxPerDocument) continue;
    perDocument.set(chunk.documentId, used + 1);
    out.push(chunk);
    if (out.length >= limit) break;
  }
  return out;
}

export function selectChunks<T extends { documentId: string }>(
  chunks: T[],
  opts: { scoped: boolean; limit: number; maxPerDocument: number },
): T[] {
  if (opts.scoped) return chunks.slice(0, opts.limit);
  return diversify(chunks, opts.limit, opts.maxPerDocument);
}
