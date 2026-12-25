import { env } from "./env.js";
import { fakeChatJson, fakeEmbedTexts } from "./ai-fake.js";

const OPENROUTER = "https://openrouter.ai/api/v1";
const RETRYABLE = new Set([408, 409, 425, 429, 500, 502, 503, 504, 529]);

async function once<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(OPENROUTER + path, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.openrouterKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": env.webOrigin,
        "X-Title": "Margin",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text();
      const error = new Error(`OpenRouter ${path} ${res.status}: ${text.slice(0, 300)}`);
      (error as Error & { status?: number }).status = res.status;
      throw error;
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

// Transient upstream failures are retried with a short backoff; a single
// 429 should not kill a whole document ingest.
async function post<T>(path: string, body: unknown, timeoutMs = 120_000): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await once<T>(path, body, timeoutMs);
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number }).status;
      const retryable = status === undefined ? String(err).includes("aborted") : RETRYABLE.has(status);
      if (!retryable || attempt === 2) break;
      await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
    }
  }
  throw lastError;
}

type EmbeddingResponse = { data: { embedding: number[]; index: number }[] };

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  if (env.aiProvider === "fake") return fakeEmbedTexts(texts);
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 64) {
    const batch = texts.slice(i, i + 64);
    const res = await post<EmbeddingResponse>("/embeddings", {
      model: env.embeddingModel,
      input: batch,
    });
    const sorted = [...res.data].sort((a, b) => a.index - b.index);
    for (const item of sorted) {
      if (item.embedding.length !== env.embeddingDimensions) {
        throw new Error(
          `Embedding dimension mismatch: expected ${env.embeddingDimensions}, got ${item.embedding.length}`,
        );
      }
      out.push(item.embedding);
    }
  }
  return out;
}

type ChatResponse = {
  choices: { message: { content: string | null } }[];
};

export type JsonSchemaSpec = { name: string; schema: Record<string, unknown> };

/**
 * Strict structured output. With `json_object` a model may return any object —
 * including a key named after the question instead of `answer`. A strict schema
 * makes that shape impossible.
 */
export async function chatJsonSchema<T>(
  system: string,
  user: string,
  spec: JsonSchemaSpec,
  timeoutMs = 120_000,
): Promise<T> {
  if (env.aiProvider === "fake") return fakeChatJson(system, user) as T;
  const res = await post<ChatResponse>(
    "/chat/completions",
    {
      model: env.chatModel,
      temperature: 0,
      max_tokens: 1200,
      response_format: {
        type: "json_schema",
        json_schema: { name: spec.name, strict: true, schema: spec.schema },
      },
      messages: [
        { role: "system", content: system },
        { role: "user", content: `${user}\n\nRespond with a single JSON object.` },
      ],
    },
    timeoutMs,
  );
  return parseJson<T>(res.choices[0]?.message?.content ?? "");
}

function parseJson<T>(raw: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(raw.slice(start, end + 1)) as T;
    throw new Error("Model returned no valid JSON");
  }
}

export async function chatJson<T>(system: string, user: string, timeoutMs = 120_000): Promise<T> {
  if (env.aiProvider === "fake") return fakeChatJson(system, user) as T;
  const res = await post<ChatResponse>(
    "/chat/completions",
    {
      model: env.chatModel,
      temperature: 0,
      max_tokens: 1200,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        // Some upstream providers behind OpenRouter only accept structured
        // output when the input itself mentions JSON.
        { role: "user", content: `${user}\n\nRespond with a single JSON object.` },
      ],
    },
    timeoutMs,
  );
  return parseJson<T>(res.choices[0]?.message?.content ?? "");
}
