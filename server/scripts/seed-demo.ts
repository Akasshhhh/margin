import { closePool } from "../src/db.js";
import { DEMO_EMAIL, DEMO_PASSWORD, seedDemo } from "../src/seed.js";

try {
  const result = await seedDemo();
  console.log(JSON.stringify({ event: "seed.demo.ready", ...result }, null, 2));
  console.log(`Demo login: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
} catch (err) {
  console.error("[seed] failed", err);
  process.exitCode = 1;
} finally {
  await closePool();
}
