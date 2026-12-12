import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { closePool, query } from "../src/db.js";
import { sweepInterruptedVersions } from "../src/sweep.js";

test.after(async () => {
  await closePool();
});

async function seedVersion(status: string) {
  const userId = randomUUID();
  const docId = randomUUID();
  const versionId = randomUUID();
  const email = `sweep-${userId}@example.com`;
  await query("insert into users(id, email, password_hash) values ($1, $2, 'x')", [userId, email]);
  await query("insert into documents(id, user_id, name) values ($1, $2, 'doc')", [docId, userId]);
  await query(
    `insert into document_versions(id, document_id, version, status, storage_path, original_filename)
     values ($1, $2, 1, $3, '/tmp/sweep.pdf', 'doc.pdf')`,
    [versionId, docId, status],
  );
  return { userId, versionId };
}

test("boot sweep fails interrupted versions and leaves finished ones alone", async () => {
  const stuck = await seedVersion("processing");
  const done = await seedVersion("ready");
  try {
    const swept = await sweepInterruptedVersions();
    assert.ok(swept >= 1, "at least the seeded stuck version is swept");

    const after = await query<{ status: string; error: string | null }>(
      "select status, error from document_versions where id = $1",
      [stuck.versionId],
    );
    assert.equal(after.rows[0].status, "failed");
    assert.match(after.rows[0].error ?? "", /restart/i);

    const untouched = await query<{ status: string }>(
      "select status from document_versions where id = $1",
      [done.versionId],
    );
    assert.equal(untouched.rows[0].status, "ready");
  } finally {
    await query("delete from users where id in ($1, $2)", [stuck.userId, done.userId]);
  }
});
