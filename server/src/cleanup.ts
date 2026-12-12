import { query } from "./db.js";
import { removeUpload } from "./storage.js";

export async function processCleanupQueue(limit = 20): Promise<{ done: number; failed: number }> {
  const rows = await query<{ id: string; storage_path: string }>(
    "select id, storage_path from cleanup_queue where done_at is null order by created_at limit $1",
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
