import { query } from "./db.js";

/** Versions left in 'processing' by a crash would otherwise wedge forever. */
export async function sweepInterruptedVersions(): Promise<number> {
  const result = await query<{ id: string }>(
    `update document_versions
        set status = 'failed', error = 'Interrupted by a server restart. Use retry.'
      where status = 'processing'
      returning id`,
  );
  return result.rowCount ?? 0;
}
