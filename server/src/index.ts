import { app } from "./app.js";
import { env } from "./env.js";
import { sweepInterruptedVersions } from "./sweep.js";
import { closePool } from "./db.js";

const swept = await sweepInterruptedVersions();
if (swept > 0) {
  console.log(`[boot] marked ${swept} interrupted version(s) as failed`);
}

const server = app.listen(env.port, () => {
  console.log(`[api] listening on http://localhost:${env.port}`);
});

function shutdown() {
  server.close(() => {
    void closePool().finally(() => process.exit(0));
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
