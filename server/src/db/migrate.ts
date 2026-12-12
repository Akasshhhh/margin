import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import "dotenv/config";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../migrations");
const url = process.env.DATABASE_URL ?? "postgres://viral:viral@localhost:55440/viral";

const client = new Client({ connectionString: url });
await client.connect();
await client.query(
  "create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())",
);

const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
for (const file of files) {
  const seen = await client.query("select 1 from schema_migrations where version = $1", [file]);
  if (seen.rowCount) {
    console.log(`skip ${file}`);
    continue;
  }
  const sql = await readFile(path.join(dir, file), "utf8");
  await client.query("begin");
  try {
    await client.query(sql);
    await client.query("insert into schema_migrations(version) values ($1)", [file]);
    await client.query("commit");
    console.log(`applied ${file}`);
  } catch (err) {
    await client.query("rollback");
    console.error(`failed ${file}`, err);
    process.exit(1);
  }
}
await client.end();
