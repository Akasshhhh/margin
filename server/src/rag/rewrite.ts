import { chatJson, chatJsonSchema } from "../ai.js";

type Turn = { role: "user" | "assistant"; content: string };

const SYSTEM = [
  "Rewrite the user's latest message into a standalone search query for a document retrieval system.",
  "Use the conversation to resolve pronouns and follow-ups (for example 'there should be' or 'be more detailed about the table').",
  "Keep the user's intent, the document or topic they refer to, and any specific term they want compared.",
  "Do not answer the question. Do not add topics the user did not raise.",
  'Return JSON only: {"query": string}.',
].join(" ");

const REWRITE_SCHEMA = {
  name: "standalone_query",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["query"],
    properties: { query: { type: "string" } },
  },
};

export async function rewriteQuestion(history: Turn[], question: string): Promise<string> {
  if (history.length === 0) return question;
  const transcript = history
    .slice(-6)
    .map((turn) => `${turn.role === "user" ? "User" : "Assistant"}: ${turn.content.slice(0, 600)}`)
    .join("\n");
  try {
    const user = `Conversation:\n${transcript}\n\nLatest message: ${question}`;
    const out = await chatJsonSchema<{ query?: string }>(SYSTEM, user, REWRITE_SCHEMA, 20_000).catch(() =>
      chatJson<{ query?: string }>(SYSTEM, user, 20_000),
    );
    const rewritten = typeof out.query === "string" ? out.query.trim() : "";
    return rewritten.length >= 3 && rewritten.length <= 500 ? rewritten : question;
  } catch {
    return question;
  }
}
