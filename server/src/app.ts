import express from "express";
import cookieParser from "cookie-parser";
import multer from "multer";
import { env } from "./env.js";
import { authRouter } from "./routes/auth.js";
import { documentsRouter } from "./routes/documents.js";
import { chatRouter, conversationsRouter } from "./routes/chat.js";
import { HttpError } from "./http.js";

export const app = express();

app.disable("x-powered-by");
// Behind a proxy (Vercel → Render) the socket address is the proxy, so rate
// limits would otherwise be shared by every client.
app.set("trust proxy", true);
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, model: env.chatModel, embeddings: env.embeddingModel });
});

app.use("/api/auth", authRouter);
app.use("/api/documents", documentsRouter);
app.use("/api/chat", chatRouter);
app.use("/api/conversations", conversationsRouter);

app.use((_req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof multer.MulterError) {
    const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    res.status(status).json({
      error: err.code === "LIMIT_FILE_SIZE" ? `PDF must be under ${env.maxUploadMb} MB` : err.message,
    });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error("[api] unhandled", err);
  res.status(500).json({ error: "Something went wrong" });
});
