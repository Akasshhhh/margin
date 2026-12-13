import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { closePool, query, withTransaction } from "../src/db.js";
import { retireSuperseded } from "../src/ingest/pipeline.js";

test.after(async () => {
  await closePool();
});

async function seed() {
  const userId = randomUUID();
  const docId = randomUUID();
  await query("insert into users(id, email, password_hash) values ($1, $2, 'x')", [
    userId,
    `retire-${userId}@example.com`,
  ]);
  await query("insert into documents(id, user_id, name) values ($1, $2, 'doc')", [docId, userId]);

  const versions: { id: string; version: number }[] = [];
  for (const version of [1, 2, 3]) {
    const id = randomUUID();
    await query(
      `insert into document_versions(id, document_id, version, status, original_filename)
       values ($1, $2, $3, 'ready', 'doc.pdf')`,
      [id, docId, version],
    );
    await query("insert into document_files(version_id, bytes) values ($1, $2)", [
      id,
      Buffer.from(`pdf-${version}`),
    ]);
    await query(
      `insert into chunks(user_id, document_id, version_id, page, ord, content, embedding, embedding_model)
       values ($1, $2, $3, 1, 0, 'text', array_fill(0.1::real, array[1536])::vector, 'test-model')`,
      [userId, docId, id],
    );
    versions.push({ id, version });
  }
  return { userId, docId, versions };
}

test("retiring superseded versions removes their chunks and stored files", async () => {
  const { userId, docId, versions } = await seed();
  try {
    const retired = await withTransaction((client) => retireSuperseded(client, docId, 3));
    assert.equal(retired, 2, "two older versions retired");

    const chunks = await query<{ version_id: string }>(
      "select version_id from chunks where document_id = $1",
      [docId],
    );
    assert.deepEqual(
      chunks.rows.map((r) => r.version_id),
      [versions[2].id],
      "only the active version keeps chunks",
    );

    const rows = await query<{ version: number; status: string }>(
      "select version, status from document_versions where document_id = $1 order by version",
      [docId],
    );
    assert.deepEqual(
      rows.rows.map((r) => r.status),
      ["superseded", "superseded", "ready"],
    );

    const files = await query<{ version_id: string }>(
      "select version_id from document_files where version_id = any($1::uuid[])",
      [versions.map((v) => v.id)],
    );
    assert.deepEqual(
      files.rows.map((r) => r.version_id),
      [versions[2].id],
      "only the active version keeps its file",
    );
  } finally {
    await query("delete from users where id = $1", [userId]);
  }
});
