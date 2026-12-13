import { query } from "./db.js";

export async function saveFile(versionId: string, buffer: Buffer, mime = "application/pdf"): Promise<void> {
  await query("insert into document_files(version_id, bytes, mime) values ($1, $2, $3)", [
    versionId,
    buffer,
    mime,
  ]);
}

export async function readFile(versionId: string): Promise<Buffer> {
  const result = await query<{ bytes: Buffer }>(
    "select bytes from document_files where version_id = $1",
    [versionId],
  );
  const row = result.rows[0];
  if (!row) throw new Error(`No stored file for version ${versionId}`);
  return row.bytes;
}

export async function deleteFile(versionId: string): Promise<void> {
  await query("delete from document_files where version_id = $1", [versionId]);
}

export async function hasFile(versionId: string): Promise<boolean> {
  const result = await query("select 1 from document_files where version_id = $1", [versionId]);
  return (result.rowCount ?? 0) > 0;
}
