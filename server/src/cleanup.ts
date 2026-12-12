import { query } from "./db.js";
import { removeUpload } from "./storage.js";

export async function processCleanupQueue(limit = 20): Promise<{ done: number; failed: number }> {
  // Safety net: never unlink a path that a live version still references,
  // even if a queue row was left behind by an aborted delete.
  const rows = await query<{ id: string; storage_path: string }>(
    `select q.id, q.storage_path
       from cleanup_queue q
      where q.done_at is null
        and not exists (
          select 1 from document_versions v where v.storage_path = q.storage_path
        )
      order by q.created_at
      limit $1`,
    [limit],
  );
  let done = 0;
  let failed = 0;
  for (const row of rows.rows) {
    try {
      await removeUpload(row.storage_path);
      await query("update cleanup_queue set done_at = now() where id = $1", [row.id]);
      done += 1;
    } catch (err) {
      await query(
        "update cleanup_queue set attempts = attempts + 1, last_error = $2 where id = $1",
        [row.id, String((err as Error).message).slice(0, 300)],
      );
      failed += 1;
    }
  }
  return { done, failed };
}
