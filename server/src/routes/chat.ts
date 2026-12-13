import { Router } from "express";
import { query, withTransaction } from "../db.js";
import { env } from "../env.js";
import { requireAuth, userOf } from "../auth.js";
import { sanitizeText } from "../text.js";
import { rateLimit } from "../ratelimit.js";
import { answerQuestion, REFUSAL } from "../rag/answer.js";
import { rewriteQuestion } from "../rag/rewrite.js";
import type { Citation, PendingDocument } from "../../../shared/types.js";

const FILLER =
  /^(ok|okay|hmm+|hm+|yur+|lol|lmao|ha+|yes|yep|yeah|no|nope|thanks|thank you|cool|nice|sure|huh+|ah+|oh+|uh+|um+|wtf|\.+|\?+|!+)$/i;

// A greeting is not a document question. Answering "hello" with four citations
// attaches evidence to a sentence the documents never supported.
const GREETING =
  /^(hi+|hey+|hello+|yo+|sup|howdy|greetings|(hi+|hey+|hello+)\s+(there|all|everyone)|good (morning|afternoon|evening|day)(\s+(there|all|everyone))?|how are you|how's it going|what'?s up|wassup|watcha doing)[\s!.?]*$/i;

/** "yurr" is not a question; answering it confidently reads as a hallucination. */
export function isUnclear(message: string): boolean {
  const trimmed = message.trim().replace(/[.!?,;:\s]+$/, "");
  if (!/[a-z0-9]/i.test(trimmed)) return true;
  return FILLER.test(trimmed) || GREETING.test(trimmed);
}

type IndexingResponse = {
  status: "indexing";
  pendingDocuments: PendingDocument[];
  retryAfterMs: number;
  failed?: boolean;
};

export const chatRouter = Router();
chatRouter.use(requireAuth);

type Readiness =
  | { kind: "ready"; excluded: PendingDocument[] }
  | { kind: "indexing"; pending: PendingDocument[]; failed: boolean };

async function pendingDocuments(userId: string, sources: string[] | null): Promise<PendingDocument[]> {
  const result = await query<{ id: string; name: string }>(
    sources
      ? `select d.id, d.name
           from documents d
          where d.user_id = $1 and d.id = any($2::uuid[])
            and not exists (
              select 1 from document_versions v
               where v.id = d.active_version_id and v.status = 'ready'
            )
          order by d.created_at`
      : `select d.id, d.name
           from documents d
          where d.user_id = $1
            and not exists (
              select 1 from document_versions v
               where v.id = d.active_version_id and v.status = 'ready'
            )
          order by d.created_at`,
    sources ? [userId, sources] : [userId],
  );
  return result.rows;
}

async function anyFailed(userId: string, sources: string[] | null): Promise<boolean> {
  const result = await query<{ n: string }>(
    `select count(*)::text as n
       from documents d
      where d.user_id = $1
        and ($2::uuid[] is null or d.id = any($2::uuid[]))
        and (
          select v.status from document_versions v
           where v.document_id = d.id order by v.version desc limit 1
        ) = 'failed'`,
    [userId, sources],
  );
  return Number(result.rows[0]?.n ?? 0) > 0;
}

async function readiness(userId: string, sources: string[] | null): Promise<Readiness> {
  const pending = await pendingDocuments(userId, sources);
  if (pending.length === 0) return { kind: "ready", excluded: [] };
  if (!sources) {
    // An indexing document must not block a library-wide question.
    const readyCount = await query<{ n: string }>(
      `select count(*)::text as n
         from documents d join document_versions v on v.id = d.active_version_id
        where d.user_id = $1 and v.status = 'ready'`,
      [userId],
    );
    if (Number(readyCount.rows[0].n) > 0) return { kind: "ready", excluded: pending };
  }
  return { kind: "indexing", pending, failed: await anyFailed(userId, sources) };
}

async function waitForReady(userId: string, sources: string[], budgetMs: number): Promise<boolean> {
  const deadline = Date.now() + budgetMs;
  while (Date.now() < deadline) {
    const pending = await pendingDocuments(userId, sources);
    if (pending.length === 0) return true;
    if (await anyFailed(userId, sources)) return false;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return false;
}

const CHAT_LIMIT = 30;
const CHAT_WINDOW_MS = 60_000;

chatRouter.post("/", async (req, res) => {
  const user = userOf(req);

  const limit = rateLimit(`chat:${user.id}`, CHAT_LIMIT, CHAT_WINDOW_MS);
  if (!limit.allowed) {
    res.setHeader("Retry-After", String(Math.ceil(limit.retryAfterMs / 1000)));
    res.status(429).json({ error: "That's a lot of questions. Wait a minute and try again." });
    return;
  }
  const question = sanitizeText(String(req.body?.question ?? "")).trim();
  // null = all documents; an array = exactly those sources.
  const sourcesInput = Array.isArray(req.body?.documentIds)
    ? (req.body.documentIds as unknown[]).map(String)
    : req.body?.documentId
      ? [String(req.body.documentId)]
      : null;
  const sources = sourcesInput ? [...new Set(sourcesInput)] : null;
  const conversationIdInput = req.body?.conversationId ? String(req.body.conversationId) : null;

  const startedAt = Date.now();

  if (!question || question.length > 2000) {
    res.status(400).json({ error: "Ask a question between 1 and 2000 characters" });
    return;
  }

  if (sources && sources.length === 0) {
    res.status(400).json({ error: "Select at least one document" });
    return;
  }
  if (sources) {
    const owned = await query<{ n: string }>(
      "select count(*)::text as n from documents where user_id = $1 and id = any($2::uuid[])",
      [user.id, sources],
    );
    if (Number(owned.rows[0]?.n ?? 0) !== sources.length) {
      res.status(404).json({ error: "Document not found" });
      return;
    }
  }

  if (conversationIdInput) {
    const owned = await query("select 1 from conversations where id = $1 and user_id = $2", [
      conversationIdInput,
      user.id,
    ]);
    if (!owned.rowCount) {
      res.status(404).json({ error: "Conversation not found" });
      return;
    }
  }

  // If the scope is mid-reindex, give a small document a moment to finish so
  // most questions never see a pending state at all.
  let blocked = await readiness(user.id, sources);
  if (blocked.kind === "indexing" && sources && !blocked.failed) {
    if (await waitForReady(user.id, sources, env.readyWaitMs)) {
      blocked = { kind: "ready", excluded: [] };
    }
  }
  if (blocked.kind === "indexing") {
    // Nothing is persisted: the client resends the same question once ready.
    const body: IndexingResponse = {
      status: "indexing",
      pendingDocuments: blocked.pending,
      retryAfterMs: blocked.failed ? 0 : 2000,
      failed: blocked.failed,
    };
    res.json(body);
    return;
  }
  const excluded = blocked.excluded;

  let conversationId: string;
  if (conversationIdInput) {
    conversationId = conversationIdInput;
    // The filter is part of the conversation: changing it mid-thread updates
    // what a reload restores, without touching earlier answers.
    await query(
      "update conversations set document_ids = $2, document_id = null, scope = $3 where id = $1",
      [conversationId, sources, sources ? "document" : "all"],
    );
  } else {
    const created = await query<{ id: string }>(
      "insert into conversations(user_id, document_ids, scope) values ($1, $2, $3) returning id",
      [user.id, sources, sources ? "document" : "all"],
    );
    conversationId = created.rows[0].id;
  }

  if (isUnclear(question)) {
    const greeting = GREETING.test(question.trim().replace(/[.!?\s]+$/, ""));
    const scopedName =
      sources && sources.length === 1
        ? await query<{ name: string }>("select name from documents where id = $1 and user_id = $2", [
            sources[0],
            user.id,
          ]).then((r) => r.rows[0]?.name)
        : null;
    const documentTotal = await query<{ n: string }>(
      `select count(*)::text as n from documents d
        join document_versions v on v.id = d.active_version_id and v.status = 'ready'
       where d.user_id = $1`,
      [user.id],
    ).then((r) => Number(r.rows[0]?.n ?? 0));
    const target = scopedName
      ? scopedName
      : sources && sources.length > 1
        ? `the ${sources.length} documents you have selected`
        : documentTotal > 0
        ? `the ${documentTotal} ${documentTotal === 1 ? "document" : "documents"} you have selected`
        : "your documents";
    const clarification = greeting
      ? `Hi — ask me anything about ${target}. Every answer points to the page it came from.`
      : 'I didn\'t catch a question there. Ask something about the document — for example, "which companies did he work at?"';
    await query("insert into messages(conversation_id, role, content) values ($1, 'user', $2)", [
      conversationId,
      question,
    ]);
    await query("insert into messages(conversation_id, role, content) values ($1, 'assistant', $2)", [
      conversationId,
      clarification,
    ]);
    console.log(
      JSON.stringify({ event: "chat.clarified", conversationId, ms: Date.now() - startedAt }),
    );
    res.json({
      status: "answered",
      kind: "clarify",
      conversationId,
      answer: clarification,
      citations: [],
      refused: false,
    });
    return;
  }

  await query("insert into messages(conversation_id, role, content) values ($1, 'user', $2)", [
    conversationId,
    question,
  ]);

  const history = (
    await query<{ role: "user" | "assistant"; content: string }>(
      "select role, content from messages where conversation_id = $1 order by created_at desc limit 7",
      [conversationId],
    )
  ).rows
    .slice(1)
    .reverse();
  const searchQuery = await rewriteQuestion(history, question);

  let result;
  try {
    result = await answerQuestion({ userId: user.id, documentIds: sources, question, searchQuery });
  } catch (err) {
    console.error("[chat] answer failed", err);
    res.status(502).json({ error: "The answering model is unavailable right now. Try again." });
    return;
  }

  // Assistant message and citations are written together, and a citation only
  // lands if its chunk still belongs to the document's active version.
  const persisted = await withTransaction(async (client) => {
    const assistant = await client.query<{ id: string }>(
      "insert into messages(conversation_id, role, content) values ($1, 'assistant', $2) returning id",
      [conversationId, result.answer],
    );
    const kept: Citation[] = [];
    for (const citation of result.citations) {
      const inserted = await client.query(
        `insert into citations(message_id, chunk_id, document_id, version_id, page, quote)
         select $1, c.id, c.document_id, c.version_id, c.page, $2
           from chunks c
           join documents d on d.id = c.document_id and d.active_version_id = c.version_id
          where c.id = $3`,
        [assistant.rows[0].id, citation.quote, citation.chunkId],
      );
      if (inserted.rowCount) kept.push(citation);
    }
    return kept;
  });

  const refused = result.refused || persisted.length === 0;
  const answer = refused ? REFUSAL : result.answer;

  // One structured line per answer: enough to explain any refusal later
  // without reconstructing the request by hand.
  console.log(
    JSON.stringify({
      event: refused ? "chat.refused" : "chat.answered",
      reason: result.reason ?? (refused ? "no_citation" : undefined),
      repaired: result.trace?.repaired,
      topSimilarity: Number((result.trace?.topSimilarity ?? 0).toFixed(3)),
      chunkCount: result.trace?.chunkCount,
      modelKeys: result.trace?.modelKeys,
      persisted: persisted.length,
      scoped: Boolean(sources),
      searchQuery: searchQuery !== question ? searchQuery : undefined,
      ms: Date.now() - startedAt,
      conversationId,
    }),
  );

  res.json({
    status: "answered",
    kind: refused ? "refusal" : "answer",
    conversationId,
    answer,
    citations: refused ? [] : persisted,
    refused,
    ...(excluded.length > 0 ? { excludedDocuments: excluded } : {}),
  });
});

export const conversationsRouter = Router();
conversationsRouter.use(requireAuth);

conversationsRouter.get("/", async (req, res) => {
  const user = userOf(req);
  const rows = await query<{
    id: string;
    document_ids: string[] | null;
    scope: string;
    created_at: Date;
    updated_at: Date;
    title: string | null;
    message_count: string;
    document_names: string[] | null;
  }>(
    `select c.id, c.document_ids, c.scope, c.created_at,
            coalesce(last.created_at, c.created_at) as updated_at,
            first_q.content as title,
            coalesce(msg.cnt, 0)::text as message_count,
            names.names as document_names
       from conversations c
       left join lateral (
         select content from messages m
          where m.conversation_id = c.id and m.role = 'user'
          order by m.created_at asc limit 1
       ) first_q on true
       left join lateral (
         select created_at from messages m
          where m.conversation_id = c.id
          order by m.created_at desc limit 1
       ) last on true
       left join lateral (
         select count(*) as cnt from messages m
          where m.conversation_id = c.id and m.role = 'user'
       ) msg on true
       left join lateral (
         select array_agg(d.name order by d.created_at) as names
           from documents d
          where c.document_ids is not null and d.id = any(c.document_ids)
       ) names on true
      where c.user_id = $1
      order by coalesce(last.created_at, c.created_at) desc
      limit 40`,
    [user.id],
  );
  res.json({
    conversations: rows.rows.map((row) => ({
      id: row.id,
      title: (row.title ?? "Untitled chat").slice(0, 120),
      documentIds: row.document_ids,
      documentNames: row.document_names ?? [],
      scope: row.document_ids ? "document" : "all",
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      messageCount: Number(row.message_count),
    })),
  });
});

conversationsRouter.get("/:id", async (req, res) => {
  const user = userOf(req);
  const owned = await query<{ id: string }>(
    "select id from conversations where id = $1 and user_id = $2",
    [req.params.id, user.id],
  );
  if (!owned.rowCount) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  const messages = await query<{ id: string; role: string; content: string }>(
    "select id, role, content from messages where conversation_id = $1 order by created_at asc",
    [req.params.id],
  );
  const citations = await query<{
    message_id: string;
    chunk_id: string | null;
    document_id: string | null;
    page: number | null;
    quote: string | null;
    name: string | null;
  }>(
    `select ct.message_id, ct.chunk_id, ct.document_id, ct.page, ct.quote, d.name
       from citations ct
       join messages m on m.id = ct.message_id
       left join documents d on d.id = ct.document_id
      where m.conversation_id = $1`,
    [req.params.id],
  );
  const meta = await query<{
    document_ids: string[] | null;
    created_at: Date;
  }>(
    "select document_ids, created_at from conversations where id = $1",
    [req.params.id],
  );
  const ids = meta.rows[0]?.document_ids ?? null;
  const names = ids
    ? (
        await query<{ name: string }>(
          "select name from documents where user_id = $1 and id = any($2::uuid[]) order by created_at",
          [user.id, ids],
        )
      ).rows.map((r) => r.name)
    : [];
  res.json({
    conversation: {
      id: req.params.id,
      documentIds: ids,
      documentNames: names,
      scope: ids ? "document" : "all",
      createdAt: (meta.rows[0]?.created_at ?? new Date()).toISOString(),
    },
    messages: messages.rows.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      citations: citations.rows
        .filter((c) => c.message_id === m.id)
        .map((c) => ({
          chunkId: c.chunk_id ?? "",
          documentId: c.document_id ?? "",
          documentName: c.name ?? "Deleted document",
          page: c.page ?? 0,
          quote: c.quote ?? "",
        })),
    })),
  });
});
