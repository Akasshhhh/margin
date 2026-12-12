import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { query, withTransaction, closePool } from "../src/db.js";
import { activateIfLatest } from "../src/ingest/pipeline.js";

test.after(async () => {
  await closePool();
});

async function seed() {
  const userId = randomUUID();
  const docId = randomUUID();
  await query(
    "insert into users(id, email, password_hash) values ($1, $2, 'x')",
    [userId, `versioning-${userId}@example.com`],
  );
  await query("insert into documents(id, user_id, name) values ($1, $2, 'doc')", [docId, userId]);
  const v1 = randomUUID();
  const v2 = randomUUID();
  for (const [id, version, status] of [
    [v1, 1, "ready"],
    [v2, 2, "processing"],
  ] as const) {
    await query(
      `insert into document_versions(id, document_id, version, status, storage_path, original_filename)
       values ($1, $2, $3, $4, '/tmp/does-not-matter.pdf', 'doc.pdf')`,
      [id, docId, version, status],
    );
  }
  return { userId, docId, v1, v2 };
}

test("a superseded version cannot become active (D-005 race guard)", async () => {
  const { userId, docId, v1, v2 } = await seed();
  try {
    const activatedV1 = await withTransaction((client) => activateIfLatest(client, docId, v1, 1));
    assert.equal(activatedV1, false, "v1 must not activate while v2 exists");
    const state = await query<{ active_version_id: string | null }>(
      "select active_version_id from documents where id = $1",
      [docId],
    );
    assert.equal(state.rows[0].active_version_id, null);

    const activatedV2 = await withTransaction((client) => activateIfLatest(client, docId, v2, 2));
    assert.equal(activatedV2, true, "the latest version activates");
    const after = await query<{ active_version_id: string | null }>(
      "select active_version_id from documents where id = $1",
      [docId],
    );
    assert.equal(after.rows[0].active_version_id, v2);
  } finally {
    await query("delete from users where id = $1", [userId]);
  }
});
