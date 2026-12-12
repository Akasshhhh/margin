import { query } from "../db.js";
import { embedTexts } from "../ai.js";
import { env } from "../env.js";

export type RetrievedChunk = {
  chunkId: string;
  documentId: string;
  documentName: string;
  page: number;
  content: string;
  similarity: number;
};

type Row = {
  id: string;
  document_id: string;
  name: string;
  page: number;
  content: string;
  similarity: string | number;
};

export async function retrieveChunks(args: {
  userId: string;
  documentId?: string | null;
  question: string;
}): Promise<RetrievedChunk[]> {
  const [embedding] = await embedTexts([args.question]);
  const params: unknown[] = [args.userId, JSON.stringify(embedding), env.embeddingModel];
  let documentFilter = "";
  if (args.documentId) {
    params.push(args.documentId);
    documentFilter = " and d.id = $4";
  }
  const result = await query<Row>(
    `select c.id, c.document_id, d.name, c.page, c.content,
            1 - (c.embedding <=> $2::vector) as similarity
       from chunks c
       join documents d on d.id = c.document_id and d.active_version_id = c.version_id
       join document_versions v on v.id = c.version_id and v.status = 'ready'
      where d.user_id = $1
        and c.embedding_model = $3${documentFilter}
      order by c.embedding <=> $2::vector
      limit ${env.topK * 3}`,
    params,
  );
  const mapped = result.rows.map((row) => ({
    chunkId: row.id,
    documentId: row.document_id,
    documentName: row.name,
    page: row.page,
    content: row.content,
    similarity: Number(row.similarity),
  }));

  return selectChunks(mapped, {
    scoped: Boolean(args.documentId),
    limit: env.topK,
    maxPerDocument: env.maxPerDocument,
  });
}

/**
 * Scoped to one document there is nothing to diversify: a per-document cap
 * would silently reduce topK from 8 to 4.
 */
export function selectChunks<T extends { documentId: string }>(
  chunks: T[],
  opts: { scoped: boolean; limit: number; maxPerDocument: number },
): T[] {
  if (opts.scoped) return chunks.slice(0, opts.limit);
  return diversify(chunks, opts.limit, opts.maxPerDocument);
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
