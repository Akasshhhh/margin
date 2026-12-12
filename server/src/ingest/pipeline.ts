import { readFile } from "node:fs/promises";
import { embedTexts } from "../ai.js";
import { query, withTransaction } from "../db.js";
import { env } from "../env.js";
import { chunkPages } from "./chunk.js";
import { extractPages } from "./extract.js";

export type { BBox, PageBlock } from "./extract.js";
export type { ChunkInput } from "./chunk.js";
export { chunkPages } from "./chunk.js";
export { extractPages } from "./extract.js";

export async function activateIfLatest(
  client: { query: (text: string, params?: unknown[]) => Promise<{ rowCount: number | null }> },
  documentId: string,
  versionId: string,
  versionNumber: number,
): Promise<boolean> {
  const result = await client.query(
    `update documents d
        set active_version_id = $2, updated_at = now()
      where d.id = $1
        and not exists (
          select 1 from document_versions newer
           where newer.document_id = d.id and newer.version > $3
        )`,
    [documentId, versionId, versionNumber],
  );
  return (result.rowCount ?? 0) > 0;
}

type VersionRow = {
  id: string;
  document_id: string;
  storage_path: string;
  version: number;
  status: string;
  user_id: string;
};

export async function ingestVersion(versionId: string): Promise<void> {
  const result = await query<VersionRow>(
    `select dv.id, dv.document_id, dv.storage_path, dv.version, dv.status, d.user_id
       from document_versions dv
       join documents d on d.id = dv.document_id
      where dv.id = $1`,
    [versionId],
  );
  const version = result.rows[0];
  if (!version) throw new Error(`Version ${versionId} not found`);

  try {
    const buffer = await readFile(version.storage_path);
    const { pageCount, warnings, pages } = await extractPages(buffer, env.maxPdfPages);
    const chunks = chunkPages(pages);
    if (chunks.length === 0) throw new Error("No extractable text found in PDF");

    const embeddings = await embedTexts(chunks.map((chunk) => chunk.content));
    if (embeddings.length !== chunks.length) {
      throw new Error(`Embedding count mismatch: ${embeddings.length} for ${chunks.length} chunks`);
    }

    await withTransaction(async (client) => {
      await client.query(`delete from chunks where version_id = $1`, [versionId]);

      for (let ord = 0; ord < chunks.length; ord++) {
        const chunk = chunks[ord];
        await client.query(
          `insert into chunks
             (user_id, document_id, version_id, page, ord, content, content_type, bbox,
              start_offset, end_offset, embedding, embedding_model)
           values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12)`,
          [
            version.user_id,
            version.document_id,
            versionId,
            chunk.page,
            ord,
            chunk.content,
            chunk.contentType,
            chunk.bbox ? JSON.stringify(chunk.bbox) : null,
            chunk.startOffset,
            chunk.endOffset,
            JSON.stringify(embeddings[ord]),
            env.embeddingModel,
          ],
        );
      }

      // Generation guard: if a newer upload superseded this version, or the
      // version was deleted while we were embedding, do not resurrect it.
      const marked = await client.query(
        `update document_versions
            set status = 'ready', page_count = $2, extraction_warnings = $3::jsonb, error = null
          where id = $1 and status = 'processing'`,
        [versionId, pageCount, JSON.stringify(warnings)],
      );
      if (!marked.rowCount) {
        throw new Error("Version was superseded or removed while indexing");
      }

      await activateIfLatest(client, version.document_id, versionId, version.version);
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    try {
      await query(`update document_versions set status = 'failed', error = $2 where id = $1`, [
        versionId,
        message.slice(0, 500),
      ]);
    } catch (updateErr) {
      // Never hide a failed state write: if this fails the version stays
      // 'processing' and the boot sweep will reconcile it on restart.
      console.error("[ingest] could not record failure", versionId, updateErr);
    }
    throw err;
  }
}
