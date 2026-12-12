import { app } from "./app.js";
import { env } from "./env.js";
import { ensureUploadDir } from "./storage.js";
import { processCleanupQueue } from "./cleanup.js";
import { closePool } from "./db.js";

await ensureUploadDir();
void processCleanupQueue().catch((err) => console.error("[cleanup] failed", err));
const cleanupTimer = setInterval(() => {
  void processCleanupQueue().catch((err) => console.error("[cleanup] failed", err));
}, 60_000);

const server = app.listen(env.port, () => {
  console.log(`[api] listening on http://localhost:${env.port}`);
});

function shutdown() {
  clearInterval(cleanupTimer);
  server.close(() => {
    void closePool().finally(() => process.exit(0));
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
