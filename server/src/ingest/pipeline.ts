import { readFile } from "node:fs/promises";
import { embedTexts } from "../ai.js";
import { query, withTransaction } from "../db.js";
import { env } from "../env.js";
import { sanitizeText } from "../text.js";
import { friendlyIngestError } from "../errors.js";
import { chunkPages } from "./chunk.js";
import { extractPages } from "./extract.js";

export type { BBox, PageBlock } from "./extract.js";
export type { ChunkInput } from "./chunk.js";
export { chunkPages } from "./chunk.js";
export { extractPages } from "./extract.js";

type Superseded = { id: string; storage_path: string };

/**
 * Once a version is active, older versions keep their metadata (audit) but
 * lose their chunks and file. The queue row and the cleared storage_path are
 * written in the same transaction, so the cleanup worker can delete the file
 * without ever racing a live reference.
 */
export async function retireSuperseded(
  client: {
    query: (text: string, params?: unknown[]) => Promise<{ rowCount: number | null; rows?: unknown[] }>;
  },
  documentId: string,
  keepVersionNumber: number,
): Promise<number> {
  const older = (await client.query(
    `select id, storage_path
       from document_versions
      where document_id = $1 and version < $2 and storage_path is not null`,
    [documentId, keepVersionNumber],
  )) as { rows?: Superseded[] };
  const rows = older.rows ?? [];
  if (rows.length === 0) return 0;

  for (const row of rows) {
    await client.query("insert into cleanup_queue(storage_path) values ($1)", [row.storage_path]);
  }
  await client.query("delete from chunks where document_id = $1 and version_id in (select id from document_versions where document_id = $1 and version < $2)", [
    documentId,
    keepVersionNumber,
  ]);
  await client.query(
    `update document_versions
        set status = 'superseded', storage_path = null, error = null
      where document_id = $1 and version < $2`,
    [documentId, keepVersionNumber],
  );
  return rows.length;
}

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

  const startedAt = Date.now();
  const stageTimings: Record<string, number> = {};
  let stage = "load";

  try {
    const buffer = await readFile(version.storage_path);
    stage = "extract";
    const extractStart = Date.now();
    const { pageCount, warnings, pages } = await extractPages(buffer, env.maxPdfPages);
    stageTimings.extract = Date.now() - extractStart;
    stage = "chunk";
    const chunkStart = Date.now();
    const chunks = chunkPages(pages);
    stageTimings.chunk = Date.now() - chunkStart;
    if (chunks.length === 0) throw new Error("No extractable text found in PDF");

    stage = "embed";
    const embedStart = Date.now();
    const embeddings = await embedTexts(chunks.map((chunk) => chunk.content));
    stageTimings.embed = Date.now() - embedStart;
    if (embeddings.length !== chunks.length) {
      throw new Error(`Embedding count mismatch: ${embeddings.length} for ${chunks.length} chunks`);
    }

    stage = "commit";
    const commitStart = Date.now();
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
            sanitizeText(chunk.content),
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
        [versionId, pageCount, JSON.stringify(warnings.map(sanitizeText))],
      );
      if (!marked.rowCount) {
        throw new Error("Version was superseded or removed while indexing");
      }

      const activated = await activateIfLatest(
        client,
        version.document_id,
        versionId,
        version.version,
      );
      if (activated) {
        const retired = await retireSuperseded(client, version.document_id, version.version);
        if (retired > 0) console.log(`[ingest] retired ${retired} superseded version(s)`);
      }
    });
    stageTimings.commit = Date.now() - commitStart;

    console.log(
      JSON.stringify({
        event: "ingest.ready",
        versionId,
        documentId: version.document_id,
        pages: pageCount,
        chunks: chunks.length,
        ms: Date.now() - startedAt,
        stages: stageTimings,
      }),
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    try {
      await query(`update document_versions set status = 'failed', error = $2 where id = $1`, [
        versionId,
        sanitizeText(friendlyIngestError(message)).slice(0, 500),
      ]);
    } catch (updateErr) {
      // Never hide a failed state write: if this fails the version stays
      // 'processing' and the boot sweep will reconcile it on restart.
      console.error("[ingest] could not record failure", versionId, updateErr);
    }
    console.error(
      JSON.stringify({
        event: "ingest.failed",
        versionId,
        documentId: version.document_id,
        stage,
        error: message.slice(0, 200),
        ms: Date.now() - startedAt,
        stages: stageTimings,
      }),
    );
    throw err;
  }
}
