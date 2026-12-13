/**
 * PDF text layers occasionally contain NUL and other C0 control characters
 * from broken glyph maps. Postgres `text` cannot store U+0000 at all, so a
 * single bad byte aborts the whole ingest transaction. Strip them at the
 * boundary and keep tabs/newlines.
 */
export function sanitizeText(value: string): string {
  return value
    .replace(/\u0000/g, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}
