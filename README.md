# Margin — Chat With Your Documents

Upload your own PDFs and ask questions in plain language. Every answer is grounded in retrieved passages and cites the document, page and exact stored excerpt. Documents are private per account, replacements never answer from the old version, and deletion really deletes.

## Run it

Prerequisites: Node 20+, Docker running.

```bash
cp server/.env.example server/.env   # add your OPENROUTER_API_KEY
npm --prefix server install
npm --prefix web install
npm run dev
```

Open http://localhost:3001. `npm run dev` starts Postgres (Docker), waits for its healthcheck, applies migrations, then starts the API (`:4001`) and the web app (`:3001`).

## Stack

- Next.js (App Router) + Tailwind CSS — `web/`
- Express + TypeScript — `server/`
- PostgreSQL 16 + pgvector — Docker, named volume
- OpenRouter: `openai/text-embedding-3-small` (1536-d) for embeddings, `openai/gpt-4.1-mini` for answers

The Next app rewrites `/api/*` to Express, so the session cookie stays same-origin.

## How it works

The UI is a three-column workspace: chats on the left, the conversation in the middle, documents and evidence on the right. Uploading a PDF from the documents rail or the first-run dropzone selects it automatically and focuses the composer as soon as indexing finishes.

**Every conversation has an address.** `/` is a new chat; `/c/<id>` is a stored one. Refreshing restores the thread and its document scope, Back/Forward move between chats, and a link can be shared with another signed-in user. `/chat` redirects to `/`.

1. **Signup/login** — email + password. Passwords use `scrypt` with a per-user salt. Sessions are random 32-byte tokens, stored **hashed**, sent as an httpOnly `SameSite=Lax` cookie.
2. **Upload** — the PDF is written to private disk under `server/uploads/` with a generated name. A version row is created as `processing`.
3. **Extract** — PDF.js reads text items page by page with coordinates. Lines are rebuilt by y-position; table rows by column gaps. Every table chunk carries its table heading, so a numeric question is matched to the right table (for example income tax vs the Earned Income Credit table). Every chunk keeps its page, offsets and a content type (`prose`/`table`).
4. **Chunk + embed** — ~700 tokens with 15% overlap, never crossing pages. Table chunks repeat their header row and never split a row. Embeddings are stored in `chunks.embedding vector(1536)`.
5. **Ask** — follow-ups are rewritten into standalone queries, then retrieval runs two arms: vector similarity (OpenRouter embeddings, same model as ingestion) and Postgres full-text search for exact tokens like figures, emails and phone numbers. The arms are fused by reciprocal rank, capped per document, and answered from the excerpts. The prompt always carries the authoritative document list.
6. **Citations** — the model may only return `chunk_id`s. The server checks each ID was in that request's retrieved set, belongs to you and to the active version, then resolves page and quote from the database. Model-written pages or quotes are ignored.

## Guarantees and how they are tested

| Guarantee | Mechanism |
|---|---|
| Tenant isolation | `user_id` in every document/chunk/conversation/citation query; ownership miss returns 404 |
| No stale versions | `documents.active_version_id` is the only retrieval gate; replacement nulls it and re-activates only after successful indexing |
| Visible failure | A failed replacement leaves the document inactive with `status=failed` and a retry path; it never answers from the superseded version |
| Conversational turns stay conversational | Greetings and filler return `kind: "clarify"` with no retrieval and no citations; only a genuine miss renders the "not found" state |
| Grounded answers | A low similarity floor plus "no lexical match" refuses before the model is called; an answer without a resolved citation is refused as well |
| Citations point at the right evidence | The quoted excerpt is the sentence in the chunk that matches the answer, not the chunk's first 280 characters |
| Prompt injection | Excerpts are delimited and labelled untrusted; the answer path has no tools; citations are validated server-side |
| Real deletion | Queue rows and the DB cascade share one transaction, the worker refuses to unlink a path a live version still references, derived assistant messages are removed, and a second delete is idempotent |
| No wedged documents | A version left `processing` by a crash is marked failed at startup, and `POST /api/documents/:id/retry` re-runs ingestion |
| Update in progress is visible | When a scoped document is mid-reindex, chat answers `status: "indexing"` (nothing persisted); the UI shows it and resends the question once the document is ready |
| Abuse limits | Fixed-window limits per IP on signup/login (20/min) and per user on chat (30/min) and uploads (20/min), returning 429 with `Retry-After` |
| Shareable conversations | `/c/<id>` is the source of truth on load; the URL updates when a conversation is created or opened |

## Decisions and trade-offs

- **Postgres + pgvector in one container.** Real relational isolation and vector search in one store, reproducible for a reviewer. No ANN index yet: sequential cosine search is fine at this scale and was deliberately deferred.
- **OpenRouter for both models.** One credential instead of two accounts. Exact model IDs live in env (`EMBEDDING_MODEL`, `CHAT_MODEL`) so either can change independently.
- **Section-aware prose chunks.** Prose splits at headings into ~1,200-character chunks (measured: better top-1 retrieval than fixed 2,800); tables stay row-based. Older versions are retired on activation — metadata kept, chunks and files removed.
- **Immediate invalidation on replacement.** The document stops answering while a new version indexes, which is the price of never answering from stale content. That window is now explicit in the UI (`status: "indexing"`) instead of looking like "no answer found", and a failed update is shown with a retry action rather than silently reverting.
- **Custom sessions over NextAuth.** Fewer dependencies, server-side revocation, ~30 lines of code.
- **pdfjs-dist over a hosted parser.** Table values need coordinates. A hosted parser would improve tables but adds cost, latency and another data processor.
- **No streaming.** The response shape is ready for SSE; the MVP favours a smaller failure surface.

## What I chose not to build

- OCR for scanned PDFs (detected and refused with a warning, never claimed as supported)
- DOCX/TXT, sharing/orgs, password reset, email verification
- Streaming answers, reranking, ANN indexes
- Background job queue: indexing runs in-process after upload

## Limitations

- Table reconstruction is heuristic. It handles clean ruled/aligned tables; merged cells and nested tables can degrade.
- Scanned pages are flagged, not read.
- One process handles ingestion; a crash mid-index leaves `failed`, which is visible and retryable.

## Biggest risks in this product

1. Retrieval quality on real-world PDFs with multi-column layouts is the main failure mode.
2. Document text leaves the machine to OpenRouter and its upstream provider. OpenRouter does not store prompts by default; ZDR can be enabled in its privacy settings.
3. Password-only auth has no reset or verification; fine for a take-home, not for production.

## AI setup

The repository contains the actual working context:

- `AGENTS.md` — how agents work, security invariants, status protocol
- `STATE.md` — task ledger, evidence, next task
- `docs/REQUIREMENTS.md`, `docs/ARCHITECTURE_NOTES.md`, `docs/DECISIONS.md`, `docs/OPEN_QUESTIONS.md`, `docs/QUALITY_CHECKLIST.md`, `docs/AI_WORKFLOW.md`
- `.opencode/agents/` — implementation agents plus read-only reviewers (requirements, security, RAG, lifecycle, integration)
- `.opencode/commands/handoff.md` — evidence-based state handoff

**Where the AI was wrong and how it was caught.** A repository-audit subagent reported that the OpenCode config key `providers` should be singular and that the SubQ provider had no endpoint or auth configured. Both were false. I verified the published JSON schema and, more importantly, ran a real request through the provider with a local logging proxy: the captured body contained `"reasoning":{"effort":"max"}` and the model answered. The config was correct; the recommendation was discarded. Lesson applied throughout: a subagent claim is a hypothesis until a command or a captured request confirms it.

## Demo script

1. Sign up as user A.
2. Upload `fixtures/table.pdf`; watch `processing → ready`.
3. Ask "What does Enterprise Plus cost per month?" — expect `499 USD` with a citation to page 2.
4. Ask something absent — expect the refusal, not a guess.
5. Upload a changed version of the same document; ask again and confirm the new value.
6. Delete the document; ask again and confirm it is gone.
7. Sign up as user B; confirm A's documents and IDs are invisible.

## Repo map

```
web/        Next.js UI
server/     Express API, extraction, retrieval
shared/     API types (contract)
fixtures/   deterministic prose + table PDFs
scripts/    one-command dev startup
docs/       requirements, architecture, decisions, quality checklist
```
