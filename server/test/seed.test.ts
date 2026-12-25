import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

process.env.AI_PROVIDER = "fake";

const { seedDemo } = await import("../src/seed.js");
const { query, closePool } = await import("../src/db.js");

test.after(async () => {
  await closePool();
});

test("demo seed is idempotent and creates a grounded example plus a refusal", async () => {
  const email = `seed-${randomUUID()}@example.com`;
  const password = "seed-test-password";
  try {
    const first = await seedDemo({ email, password });
    assert.equal(first.createdUser, true);
    assert.equal(first.documents.length, 2);
    assert.ok(first.documents.every((doc) => doc.status === "ready"));
    assert.ok(first.conversationId);

    const users = await query<{ id: string }>("select id from users where email = $1", [email]);
    assert.equal(users.rowCount, 1);
    const userId = users.rows[0].id;

    const counts = async () => {
      const docs = await query<{ n: string }>(
        "select count(*)::text as n from documents where user_id = $1",
        [userId],
      );
      const chunks = await query<{ n: string }>(
        `select count(*)::text as n from chunks c
           join documents d on d.id = c.document_id where d.user_id = $1`,
        [userId],
      );
      const conversations = await query<{ n: string }>(
        "select count(*)::text as n from conversations where user_id = $1",
        [userId],
      );
      const messages = await query<{ n: string }>(
        `select count(*)::text as n from messages m
           join conversations c on c.id = m.conversation_id where c.user_id = $1`,
        [userId],
      );
      const citations = await query<{ n: string }>(
        `select count(*)::text as n from citations ct
           join messages m on m.id = ct.message_id
           join conversations c on c.id = m.conversation_id
          where c.user_id = $1`,
        [userId],
      );
      return {
        docs: Number(docs.rows[0].n),
        chunks: Number(chunks.rows[0].n),
        conversations: Number(conversations.rows[0].n),
        messages: Number(messages.rows[0].n),
        citations: Number(citations.rows[0].n),
      };
    };

    const before = await counts();
    assert.equal(before.docs, 2);
    assert.ok(before.chunks > 0, "fixture documents were indexed");
    assert.equal(before.conversations, 1);
    assert.equal(before.messages, 4);
    assert.ok(before.citations > 0, "example answer has a stored citation");

    const content = await query<{ role: string; content: string }>(
      `select m.role, m.content from messages m
         join conversations c on c.id = m.conversation_id
        where c.id = $1 order by m.created_at asc, m.role desc`,
      [first.conversationId],
    );
    const replies = content.rows.filter((row) => row.role === "assistant");
    assert.equal(replies.length, 2);
    assert.ok(replies.some((row) => row.content.includes("499")));
    assert.ok(replies.some((row) => /I couldn.t find this in your documents/.test(row.content)));

    const second = await seedDemo({ email, password });
    assert.equal(second.createdUser, false);
    assert.deepEqual(
      second.documents.map((doc) => doc.id),
      first.documents.map((doc) => doc.id),
    );
    assert.equal(second.conversationId, first.conversationId);
    assert.equal(second.createdConversation, false);
    assert.deepEqual(await counts(), before);
  } finally {
    await query("delete from users where email = $1", [email]);
  }
});
