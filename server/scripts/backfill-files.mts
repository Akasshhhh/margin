/**
 * One-off: copy PDFs that were stored on disk into document_files.
 * Run BEFORE migration 006 drops document_versions.storage_path.
 *
 *   cd server && npx tsx scripts/backfill-files.mts
 */
import { readFile } from "node:fs/promises";
import { query, closePool } from "../src/db.js";

const rows = await query<{ id: string; storage_path: string }>(
  `select v.id, v.storage_path
     from document_versions v
     left join document_files f on f.version_id = v.id
    where v.storage_path is not null and f.version_id is null`,
);

let copied = 0;
let missing = 0;
for (const row of rows.rows) {
  try {
    const bytes = await readFile(row.storage_path);
    await query("insert into document_files(version_id, bytes) values ($1, $2)", [row.id, bytes]);
    copied += 1;
  } catch {
    missing += 1;
    console.warn(`missing on disk: ${row.storage_path}`);
  }
}

console.log(`backfilled ${copied} file(s); ${missing} missing on disk`);
await closePool();
