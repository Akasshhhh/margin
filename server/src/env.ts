import "dotenv/config";

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export const env = {
  databaseUrl: process.env.DATABASE_URL ?? "postgres://viral:viral@localhost:55440/viral",
  port: num(process.env.PORT, 4001),
  openrouterKey: process.env.OPENROUTER_API_KEY ?? "",
  embeddingModel: process.env.EMBEDDING_MODEL ?? "openai/text-embedding-3-small",
  embeddingDimensions: num(process.env.EMBEDDING_DIMENSIONS, 1536),
  chatModel: process.env.CHAT_MODEL ?? "openai/gpt-4.1-mini",
  // Hard floor: below this, do not call the model at all.
  similarityFloor: num(process.env.RAG_SIMILARITY_FLOOR, 0.1),
  topK: num(process.env.RAG_TOP_K, 8),
  maxPerDocument: num(process.env.RAG_MAX_PER_DOCUMENT, 4),
  // How long a chat request waits for a document that is mid-reindex.
  readyWaitMs: num(process.env.RAG_READY_WAIT_MS, 8000),
  maxUploadMb: num(process.env.MAX_UPLOAD_MB, 15),
  maxPdfPages: num(process.env.MAX_PDF_PAGES, 100),
  sessionTtlDays: num(process.env.SESSION_TTL_DAYS, 7),
  webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:3001",
  uploadDir: process.env.UPLOAD_DIR ?? new URL("../uploads", import.meta.url).pathname,
};

if (!env.openrouterKey) {
  console.error("[server] OPENROUTER_API_KEY is missing. Copy server/.env.example to server/.env.");
  process.exit(1);
}
