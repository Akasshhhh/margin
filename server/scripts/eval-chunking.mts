/**
 * Compare chunking strategies on real documents before switching the default.
 * Usage: cd server && npx tsx scripts/eval-chunking.mts
 * Measures top-1 / top-3 retrieval hit rate for a golden question set.
 */
import { readFile } from "node:fs/promises";
import { query } from "../src/db.js";
import { embedTexts } from "../src/ai.js";
import { extractPages } from "../src/ingest/extract.js";
import { chunkPages, type ChunkStrategy } from "../src/ingest/chunk.js";

type Case = { doc: string; q: string; expect: string };

const CASES: Case[] = [
  { doc: "resume", q: "How can I contact him?", expect: "98962" },
  { doc: "resume", q: "What is his email?", expect: "akashmishra9896@gmail.com" },
  { doc: "resume", q: "What CGPA did he get?", expect: "8.95" },
  { doc: "resume", q: "Which university did he attend?", expect: "Chitkara" },
  { doc: "resume", q: "Which employer came after Redbelly?", expect: "CloudJune" },
  { doc: "resume", q: "What is his tech stack?", expect: "Solidity" },
  { doc: "resume", q: "How long was the internship?", expect: "Dec 2023" },
  { doc: "resume", q: "What did he build with ERC-721?", expect: "NFT" },
  { doc: "brief", q: "What stack is required?", expect: "Next.js" },
  { doc: "brief", q: "What is the deadline?", expect: "48 hours" },
  { doc: "brief", q: "What must we submit?", expect: "demo video" },
  { doc: "brief", q: "What did users say about privacy?", expect: "private" },
  { doc: "brief", q: "What are the AI tools expected?", expect: "Claude Code" },
  { doc: "prose", q: "What is the termination notice period?", expect: "30 days" },
  { doc: "prose", q: "What is the liability cap?", expect: "12 months" },
];

const DOCS: Record<string, string> = {
  resume: process.env.RESUME_PATH ?? "",
  brief: "../ViralLens_Take-Home__Chat_With_Your_Documents.pdf",
  prose: "../fixtures/prose.pdf",
};

const STRATEGIES: ChunkStrategy[] = ["fixed", "sectioned"];

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

async function main() {
  const resumePath = await query<{ storage_path: string }>(
    `select v.storage_path from document_versions v join documents d on d.id = v.document_id
      where d.name like 'Akash_Mishra%' and v.status = 'ready' order by v.version desc limit 1`,
  );
  const paths: Record<string, string> = {
    ...DOCS,
    resume: resumePath.rows[0]?.storage_path ?? "",
  };

  const extracted: Record<string, Awaited<ReturnType<typeof extractPages>>> = {};
  for (const [name, path] of Object.entries(paths)) {
    if (!path) continue;
    extracted[name] = await extractPages(await readFile(path));
  }

  const questions = [...new Set(CASES.map((c) => c.q))];
  const questionVectors = Object.fromEntries(
    await Promise.all(
      questions.map(async (q) => [q, (await embedTexts([q]))[0]] as const),
    ),
  );

  for (const strategy of STRATEGIES) {
    let top1 = 0;
    let top3 = 0;
    let total = 0;
    const chunkCounts: Record<string, number> = {};
    const misses: string[] = [];

    for (const [name, result] of Object.entries(extracted)) {
      const chunks = chunkPages(result.pages, strategy);
      chunkCounts[name] = chunks.length;
      const vectors = await embedTexts(chunks.map((c) => c.content));
      for (const testCase of CASES.filter((c) => c.doc === name)) {
        total += 1;
        const ranked = chunks
          .map((chunk, i) => ({ chunk, score: cosine(questionVectors[testCase.q], vectors[i]) }))
          .sort((a, b) => b.score - a.score);
        const hit = (n: number) =>
          ranked.slice(0, n).some((r) => r.chunk.content.toLowerCase().includes(testCase.expect.toLowerCase()));
        if (hit(1)) top1 += 1;
        else if (hit(3)) top3 += 1;
        else misses.push(`${name}: ${testCase.q}`);
      }
    }

    console.log(`\nstrategy=${strategy}  chunks=${JSON.stringify(chunkCounts)}`);
    console.log(
      `  top1 ${top1}/${total} (${((top1 / total) * 100).toFixed(0)}%)  top3 ${top1 + top3}/${total} (${(((top1 + top3) / total) * 100).toFixed(0)}%)`,
    );
    if (misses.length) console.log(`  missed: ${misses.join(" | ")}`);
  }
}

await main();
