/** Turn a raw ingest failure into something a user can act on. */
export function friendlyIngestError(raw: string): string {
  const message = raw.toLowerCase();

  if (message.includes("invalid byte sequence") || message.includes("0x00")) {
    return "This PDF's text encoding couldn't be read. Re-export it (or print to PDF) and upload again.";
  }
  if (message.includes("password") || message.includes("encrypted")) {
    return "This PDF is password-protected. Remove the password and upload again.";
  }
  if (message.includes("invalid pdf structure") || message.includes("pdf structure")) {
    return "This file isn't a valid PDF. Check that it opens in a PDF reader.";
  }
  if (message.includes("no extractable text")) {
    return "No selectable text was found. This looks like a scanned document, and OCR isn't supported yet.";
  }
  if (message.includes("pages; the limit")) {
    return raw;
  }
  if (message.includes("openrouter") || message.includes("embedding")) {
    return "The indexing service was unavailable. Try again in a moment.";
  }
  if (message.includes("interrupted by a server restart")) {
    return "Indexing was interrupted. Retry to continue.";
  }
  return raw.length > 200 ? `${raw.slice(0, 200)}…` : raw;
}
