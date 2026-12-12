import { env } from "./env.js";

const OPENROUTER = "https://openrouter.ai/api/v1";

async function post<T>(path: string, body: unknown, timeoutMs = 120_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(OPENROUTER + path, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.openrouterKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": env.webOrigin,
        "X-Title": "ViralLens",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`OpenRouter ${path} ${res.status}: ${text.slice(0, 300)}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

type EmbeddingResponse = { data: { embedding: number[]; index: number }[] };

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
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

export async function chatJson<T>(system: string, user: string, timeoutMs = 120_000): Promise<T> {
  const res = await post<ChatResponse>(
    "/chat/completions",
    {
      model: env.chatModel,
      temperature: 0,
      max_tokens: 1200,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    },
    timeoutMs,
  );
  const raw = res.choices[0]?.message?.content ?? "";
  try {
    return JSON.parse(raw) as T;
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(raw.slice(start, end + 1)) as T;
    throw new Error("Model returned no valid JSON");
  }
}
