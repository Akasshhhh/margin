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
  const params: unknown[] = [args.userId, JSON.stringify(embedding)];
  let documentFilter = "";
  if (args.documentId) {
    params.push(args.documentId);
    documentFilter = " and d.id = $3";
  }
  const result = await query<Row>(
    `select c.id, c.document_id, d.name, c.page, c.content,
            1 - (c.embedding <=> $2::vector) as similarity
       from chunks c
       join documents d on d.id = c.document_id and d.active_version_id = c.version_id
       join document_versions v on v.id = c.version_id and v.status = 'ready'
      where d.user_id = $1${documentFilter}
      order by c.embedding <=> $2::vector
      limit ${env.topK}`,
    params,
  );
  return result.rows.map((row) => ({
    chunkId: row.id,
    documentId: row.document_id,
    documentName: row.name,
    page: row.page,
    content: row.content,
    similarity: Number(row.similarity),
  }));
}
