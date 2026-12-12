import { Router } from "express";
import { query } from "../db.js";
import { requireAuth, userOf } from "../auth.js";
import { answerQuestion } from "../rag/answer.js";
import { rewriteQuestion } from "../rag/rewrite.js";

export const chatRouter = Router();
chatRouter.use(requireAuth);

chatRouter.post("/", async (req, res) => {
  const user = userOf(req);
  const question = String(req.body?.question ?? "").trim();
  const documentId = req.body?.documentId ? String(req.body.documentId) : null;
  const conversationIdInput = req.body?.conversationId ? String(req.body.conversationId) : null;

  if (!question || question.length > 2000) {
    res.status(400).json({ error: "Ask a question between 1 and 2000 characters" });
    return;
  }

  if (documentId) {
    const owned = await query("select 1 from documents where id = $1 and user_id = $2", [
      documentId,
      user.id,
    ]);
    if (!owned.rowCount) {
      res.status(404).json({ error: "Document not found" });
      return;
    }
  }

  let conversationId: string;
  if (conversationIdInput) {
    const owned = await query<{ id: string }>(
      "select id from conversations where id = $1 and user_id = $2",
      [conversationIdInput, user.id],
    );
    if (!owned.rowCount) {
      res.status(404).json({ error: "Conversation not found" });
      return;
    }
    conversationId = owned.rows[0].id;
  } else {
    const created = await query<{ id: string }>(
      "insert into conversations(user_id, document_id, scope) values ($1, $2, $3) returning id",
      [user.id, documentId, documentId ? "document" : "all"],
    );
    conversationId = created.rows[0].id;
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

  const result = await answerQuestion({ userId: user.id, documentId, question, searchQuery });

  const assistant = await query<{ id: string }>(
    "insert into messages(conversation_id, role, content) values ($1, 'assistant', $2) returning id",
    [conversationId, result.answer],
  );
  for (const citation of result.citations) {
    await query(
      `insert into citations(message_id, chunk_id, document_id, version_id, page, quote)
       select $1, c.id, c.document_id, c.version_id, c.page, $2
         from chunks c where c.id = $3`,
      [assistant.rows[0].id, citation.quote, citation.chunkId],
    );
  }

  res.json({ conversationId, ...result });
});

export const conversationsRouter = Router();
conversationsRouter.use(requireAuth);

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
  res.json({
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
