import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "./auth.js";
import { query, withTransaction } from "./db.js";
import { ingestVersion } from "./ingest/pipeline.js";
import { answerQuestion, REFUSAL } from "./rag/answer.js";

export const DEMO_EMAIL = "demo@margin.app";
export const DEMO_PASSWORD = "margin-demo";

const EXAMPLE_QUESTIONS = [
  "What is the monthly price for Enterprise Plus?",
  "What is the CEO's home address?",
];
const FIXTURES = ["table.pdf", "prose.pdf"];
const DEFAULT_FIXTURES_DIR = fileURLToPath(new URL("../../fixtures", import.meta.url));

export type SeedDocument = {
  id: string;
  name: string;
  created: boolean;
  status: "ready";
};

export type SeedResult = {
  email: string;
  createdUser: boolean;
  documents: SeedDocument[];
  conversationId: string;
  createdConversation: boolean;
};

async function ensureDemoUser(email: string, password: string) {
  const passwordHash = await hashPassword(password);
  const existing = await query<{ id: string }>("select id from users where email = $1", [email]);
  if (existing.rows[0]) {
    await query("update users set password_hash = $2 where id = $1", [existing.rows[0].id, passwordHash]);
    return { id: existing.rows[0].id, created: false };
  }
  const created = await query<{ id: string }>(
    "insert into users(email, password_hash) values ($1, $2) returning id",
    [email, passwordHash],
  );
  return { id: created.rows[0].id, created: true };
}

async function ensureFixtureDocument(
  userId: string,
  file: string,
  fixturesDir: string,
): Promise<SeedDocument> {
  const name = path.parse(file).name;
  const bytes = await readFile(path.join(fixturesDir, file));
  const existing = await query<{
    id: string;
    active_ready: boolean;
    latest_version: number | null;
    latest_status: string | null;
  }>(
    `select d.id,
            exists (
              select 1 from document_versions v
               where v.id = d.active_version_id and v.status = 'ready'
            ) as active_ready,
            l.version as latest_version,
            l.status as latest_status
       from documents d
       left join lateral (
         select version, status from document_versions v
          where v.document_id = d.id order by version desc limit 1
       ) l on true
      where d.user_id = $1 and d.name = $2
      order by d.created_at
      limit 1`,
    [userId, name],
  );
  const row = existing.rows[0];

  if (row?.active_ready) {
    return { id: row.id, name, created: false, status: "ready" };
  }

  if (row && row.latest_status === "processing") {
    throw new Error(`Document "${name}" is already indexing; wait for it to finish and rerun the seed`);
  }

  const version = (row?.latest_version ?? 0) + 1;
  const ids = await withTransaction(async (client) => {
    let documentId = row?.id;
    if (!documentId) {
      const doc = await client.query<{ id: string }>(
        "insert into documents(user_id, name) values ($1, $2) returning id",
        [userId, name],
      );
      documentId = doc.rows[0].id;
    } else {
      await client.query(
        "update documents set active_version_id = null, updated_at = now() where id = $1",
        [documentId],
      );
    }
    const ver = await client.query<{ id: string }>(
      `insert into document_versions(document_id, version, status, original_filename)
       values ($1, $2, 'processing', $3) returning id`,
      [documentId, version, file],
    );
    await client.query("insert into document_files(version_id, bytes) values ($1, $2)", [
      ver.rows[0].id,
      bytes,
    ]);
    return { documentId, versionId: ver.rows[0].id };
  });

  await ingestVersion(ids.versionId);
  return { id: ids.documentId, name, created: !row, status: "ready" };
}

async function findExampleConversation(userId: string): Promise<string | null> {
  const found = await query<{ id: string }>(
    `select c.id
       from conversations c
      where c.user_id = $1
        and exists (
          select 1 from messages m
           where m.conversation_id = c.id and m.role = 'user' and m.content = $2
        )
      order by c.created_at
      limit 1`,
    [userId, EXAMPLE_QUESTIONS[0]],
  );
  return found.rows[0]?.id ?? null;
}

async function addExchange(conversationId: string, userId: string, question: string): Promise<void> {
  await query("insert into messages(conversation_id, role, content) values ($1, 'user', $2)", [
    conversationId,
    question,
  ]);
  const result = await answerQuestion({ userId, documentIds: null, question });
  await withTransaction(async (client) => {
    const assistant = await client.query<{ id: string }>(
      "insert into messages(conversation_id, role, content) values ($1, 'assistant', $2) returning id",
      [conversationId, result.refused ? REFUSAL : result.answer],
    );
    if (result.refused) return;
    for (const citation of result.citations) {
      const inserted = await client.query(
        `insert into citations(message_id, chunk_id, document_id, version_id, page, quote)
         select $1, c.id, c.document_id, c.version_id, c.page, $2
           from chunks c
           join documents d on d.id = c.document_id and d.active_version_id = c.version_id
          where c.id = $3`,
        [assistant.rows[0].id, citation.quote, citation.chunkId],
      );
      if (!inserted.rowCount) {
        throw new Error("Seed citation did not resolve against the active document version");
      }
    }
  });
}

async function ensureExampleConversation(userId: string): Promise<{ id: string; created: boolean }> {
  const existing = await findExampleConversation(userId);
  if (existing) return { id: existing, created: false };

  const created = await query<{ id: string }>(
    "insert into conversations(user_id, scope) values ($1, 'all') returning id",
    [userId],
  );
  const conversationId = created.rows[0].id;
  for (const question of EXAMPLE_QUESTIONS) {
    await addExchange(conversationId, userId, question);
  }
  return { id: conversationId, created: true };
}

/**
 * Idempotent demo seed: creates or resets the demo account, ingests the
 * fixture PDFs through the real pipeline, and adds one example conversation
 * with a grounded answer and a refusal. Safe to run repeatedly.
 */
export async function seedDemo(options: {
  email?: string;
  password?: string;
  fixturesDir?: string;
} = {}): Promise<SeedResult> {
  const email = (options.email ?? DEMO_EMAIL).trim().toLowerCase();
  const password = options.password ?? DEMO_PASSWORD;
  const fixturesDir = options.fixturesDir ?? DEFAULT_FIXTURES_DIR;

  const user = await ensureDemoUser(email, password);
  const documents: SeedDocument[] = [];
  for (const file of FIXTURES) {
    documents.push(await ensureFixtureDocument(user.id, file, fixturesDir));
  }
  const conversation = await ensureExampleConversation(user.id);

  return {
    email,
    createdUser: user.created,
    documents,
    conversationId: conversation.id,
    createdConversation: conversation.created,
  };
}
