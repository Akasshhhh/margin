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
  similarityThreshold: num(process.env.RAG_SIMILARITY_THRESHOLD, 0.35),
  similarityFloor: num(process.env.RAG_SIMILARITY_FLOOR, 0.2),
  topK: num(process.env.RAG_TOP_K, 8),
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
