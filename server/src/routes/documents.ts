import { Router } from "express";
import multer from "multer";
import path from "node:path";
import { rm } from "node:fs/promises";
import { query, withTransaction } from "../db.js";
import { env } from "../env.js";
import { requireAuth, userOf } from "../auth.js";
import { saveUpload, removeUpload } from "../storage.js";
import { ingestVersion } from "../ingest/pipeline.js";
import { HttpError } from "../http.js";
import { rateLimit } from "../ratelimit.js";

export const documentsRouter = Router();
documentsRouter.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 1 },
});

type SummaryRow = {
  id: string;
  name: string;
  created_at: Date;
  active_version: number | null;
  page_count: number | null;
  extraction_warnings: string[] | null;
  latest_status: string | null;
  latest_error: string | null;
  version_count: string;
};

const SUMMARY_SQL = `
  with latest as (
    select distinct on (document_id) document_id, status, page_count, extraction_warnings, error
      from document_versions
     order by document_id, version desc
  ), counts as (
    select document_id, count(*) as cnt from document_versions group by document_id
  )
  select d.id, d.name, d.created_at,
         av.version as active_version, av.page_count as active_pages,
         l.status as latest_status, l.page_count as latest_pages,
         l.extraction_warnings, l.error as latest_error,
         coalesce(c.cnt, 0)::text as version_count
    from documents d
    left join document_versions av on av.id = d.active_version_id
    left join latest l on l.document_id = d.id
    left join counts c on c.document_id = d.id
   where d.user_id = $1`;

function toSummary(row: SummaryRow & { active_pages?: number | null; latest_pages?: number | null }) {
  const status = row.active_version
    ? "ready"
    : row.latest_status === "failed"
      ? "failed"
      : row.latest_status === "processing"
        ? "processing"
        : "none";
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at.toISOString(),
    status,
    activeVersion: row.active_version,
    versionCount: Number(row.version_count),
    pageCount: row.active_version ? row.active_pages ?? null : row.latest_pages ?? null,
    error: status === "failed" ? row.latest_error : null,
    warnings: row.extraction_warnings ?? [],
  };
}

async function summaryFor(userId: string, documentId: string) {
  const result = await query<SummaryRow>(`${SUMMARY_SQL} and d.id = $2`, [userId, documentId]);
  return result.rows[0] ? toSummary(result.rows[0]) : null;
}

documentsRouter.get("/", async (req, res) => {
  const rows = await query<SummaryRow>(`${SUMMARY_SQL} order by d.created_at desc`, [userOf(req).id]);
  res.json({ documents: rows.rows.map(toSummary) });
});

function assertPdf(file: Express.Multer.File | undefined): string | null {
  if (!file) return "No file uploaded";
  const looksPdf = file.buffer.subarray(0, 5).toString("latin1") === "%PDF-";
  const nameOk = file.originalname.toLowerCase().endsWith(".pdf");
  if (!looksPdf || !nameOk) return "Only PDF files are supported";
  return null;
}

const UPLOAD_LIMIT = 20;
const UPLOAD_WINDOW_MS = 60_000;

function guardUpload(userId: string, res: import("express").Response): boolean {
  const result = rateLimit(`upload:${userId}`, UPLOAD_LIMIT, UPLOAD_WINDOW_MS);
  if (result.allowed) return true;
  res.setHeader("Retry-After", String(Math.ceil(result.retryAfterMs / 1000)));
  res.status(429).json({ error: "Too many uploads. Wait a minute and try again." });
  return false;
}

function startIngest(versionId: string): void {
  void ingestVersion(versionId).catch((err) => console.error("[ingest] failed", versionId, err));
}

documentsRouter.post("/", upload.single("file"), async (req, res) => {
  const user = userOf(req);
  if (!guardUpload(user.id, res)) return;
  const file = req.file;
  const invalid = assertPdf(file);
  if (invalid || !file) {
    res.status(400).json({ error: invalid ?? "No file uploaded" });
    return;
  }
  const storagePath = await saveUpload(file.buffer);
  let documentId: string;
  let versionId: string;
  try {
    const ids = await withTransaction(async (client) => {
      const doc = await client.query<{ id: string }>(
        "insert into documents(user_id, name) values ($1, $2) returning id",
        [user.id, path.parse(file.originalname).name.slice(0, 200) || "Untitled"],
      );
      const ver = await client.query<{ id: string }>(
        `insert into document_versions(document_id, version, status, storage_path, original_filename)
         values ($1, 1, 'processing', $2, $3) returning id`,
        [doc.rows[0].id, storagePath, file.originalname.slice(0, 255)],
      );
      return { documentId: doc.rows[0].id, versionId: ver.rows[0].id };
    });
    documentId = ids.documentId;
    versionId = ids.versionId;
  } catch (err) {
    await rm(storagePath, { force: true });
    throw err;
  }
  startIngest(versionId);
  res.status(201).json({ document: await summaryFor(user.id, documentId) });
});

documentsRouter.post("/:id/versions", upload.single("file"), async (req, res) => {
  const user = userOf(req);
  if (!guardUpload(user.id, res)) return;
  const file = req.file;
  const invalid = assertPdf(file);
  if (invalid || !file) {
    res.status(400).json({ error: invalid ?? "No file uploaded" });
    return;
  }
  const storagePath = await saveUpload(file.buffer);
  let versionId: string;
  try {
    versionId = await withTransaction(async (client) => {
      // Serialize replacements for one document so two parallel uploads
      // cannot compute the same version number.
      const lock = await client.query<{ id: string }>(
        "select id from documents where id = $1 and user_id = $2 for update",
        [req.params.id, user.id],
      );
      if (!lock.rowCount) throw new HttpError(404, "Document not found");

      const next = await client.query<{ n: number }>(
        "select coalesce(max(version), 0) + 1 as n from document_versions where document_id = $1",
        [req.params.id],
      );
      await client.query(
        "update documents set active_version_id = null, updated_at = now() where id = $1",
        [req.params.id],
      );
      const ver = await client.query<{ id: string }>(
        `insert into document_versions(document_id, version, status, storage_path, original_filename)
         values ($1, $2, 'processing', $3, $4) returning id`,
        [req.params.id, next.rows[0].n, storagePath, file.originalname.slice(0, 255)],
      );
      return ver.rows[0].id;
    });
  } catch (err) {
    await rm(storagePath, { force: true });
    if ((err as { code?: string }).code === "23505") {
      res.status(409).json({ error: "Another update for this document is already in progress" });
      return;
    }
    throw err;
  }
  startIngest(versionId);
  res.status(201).json({ document: await summaryFor(user.id, req.params.id) });
});

documentsRouter.post("/:id/retry", async (req, res) => {
  const user = userOf(req);
  const latest = await query<{ id: string; status: string }>(
    `select v.id, v.status
       from document_versions v
       join documents d on d.id = v.document_id
      where v.document_id = $1 and d.user_id = $2
      order by v.version desc
      limit 1`,
    [req.params.id, user.id],
  );
  if (!latest.rowCount) {
    res.status(404).json({ error: "Document not found" });
    return;
  }
  const version = latest.rows[0];
  if (version.status === "ready") {
    res.status(409).json({ error: "This document is already indexed" });
    return;
  }
  if (version.status === "processing") {
    res.status(409).json({ error: "This document is already indexing" });
    return;
  }
  await query("update document_versions set status = 'processing', error = null where id = $1", [
    version.id,
  ]);
  startIngest(version.id);
  res.status(202).json({ document: await summaryFor(user.id, req.params.id) });
});

documentsRouter.get("/:id/status", async (req, res) => {
  const summary = await summaryFor(userOf(req).id, req.params.id);
  if (!summary) {
    res.status(404).json({ error: "Document not found" });
    return;
  }
  res.json({ document: summary });
});

documentsRouter.get("/:id/file", async (req, res) => {
  const user = userOf(req);
  const result = await query<{ storage_path: string; original_filename: string }>(
    `select v.storage_path, v.original_filename
       from documents d
       join document_versions v on v.id = coalesce(d.active_version_id,
         (select id from document_versions x where x.document_id = d.id order by x.version desc limit 1))
      where d.id = $1 and d.user_id = $2`,
    [req.params.id, user.id],
  );
  const row = result.rows[0];
  if (!row) {
    res.status(404).json({ error: "Document not found" });
    return;
  }
  res.download(row.storage_path, row.original_filename);
});

documentsRouter.delete("/:id", async (req, res) => {
  const user = userOf(req);
  const owned = await query<{ id: string }>(
    "select id from documents where id = $1 and user_id = $2",
    [req.params.id, user.id],
  );
  if (!owned.rowCount) {
    res.status(404).json({ error: "Document not found" });
    return;
  }
  const versions = await query<{ id: string; storage_path: string }>(
    "select id, storage_path from document_versions where document_id = $1 and storage_path is not null",
    [req.params.id],
  );

  const queued: { id: string; storage_path: string }[] = [];
  await withTransaction(async (client) => {
    // Queue rows are written inside the transaction: if the delete fails,
    // the rollback removes them and nothing unlinks a live file.
    for (const row of versions.rows) {
      const q = await client.query<{ id: string }>(
        "insert into cleanup_queue(storage_path) values ($1) returning id",
        [row.storage_path],
      );
      queued.push({ id: q.rows[0].id, storage_path: row.storage_path });
    }
    await client.query(
      `delete from messages m
        where m.role = 'assistant'
          and exists (select 1 from citations c where c.message_id = m.id and c.document_id = $1)`,
      [req.params.id],
    );
    await client.query("delete from citations where document_id = $1", [req.params.id]);
    await client.query("delete from conversations where document_id = $1 and user_id = $2", [
      req.params.id,
      user.id,
    ]);
    await client.query("delete from chunks where document_id = $1 and user_id = $2", [
      req.params.id,
      user.id,
    ]);
    await client.query("delete from document_versions where document_id = $1", [req.params.id]);
    await client.query("delete from documents where id = $1 and user_id = $2", [req.params.id, user.id]);
  });

  for (const row of queued) {
    try {
      await removeUpload(row.storage_path);
      await query("update cleanup_queue set done_at = now() where id = $1", [row.id]);
    } catch (err) {
      await query("update cleanup_queue set attempts = attempts + 1, last_error = $2 where id = $1", [
        row.id,
        String((err as Error).message).slice(0, 300),
      ]);
    }
  }
  res.status(204).end();
});
