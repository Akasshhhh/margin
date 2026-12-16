# Margin

A private workspace for your documents. Upload PDFs, ask questions in plain language, and get answers that point to the page they came from — with the exact stored excerpt, not a paraphrase.

Built and tested end to end: **62 tests**, a 19-check smoke suite against the real API, and a browser pass at four viewport widths.

---

![Margin workspace](docs/screenshots/02-grounded-answer.png)

*A grounded answer with its source on page 2, and the evidence rail on the right.*

| | |
|---|---|
| ![Empty workspace](docs/screenshots/01-empty-workspace.png) **First run** — one dropzone, three example questions. | ![Citation panel](docs/screenshots/03-citation-panel.png) **The evidence** — the stored excerpt, not a paraphrase. |
| ![Refusal](docs/screenshots/04-refusal.png) **A miss is explicit** — no invented answer, no citation. | ![Mobile](docs/screenshots/05-mobile.png) **Phone layout** — chips, thread and composer. |

## Submission deliverables

This repository was built for a take-home brief. The table maps each requested deliverable to where it lives.

| Requested | Status | Where |
|---|---|---|
| Repo with commit history | Done | This repository — incremental, Conventional Commits by milestone |
| A deployed URL, or one command that starts everything | Done | **Live:** <https://margin-dnio.onrender.com> · **Local:** `npm run dev` (see [Try it](#try-it)) |
| README covering run, how it works, decisions and trade-offs, what was left out and why, and the biggest risks | Done | [Try it](#try-it) · [Architecture](#architecture) · [Engineering decisions](#engineering-decisions) · [Deliberate omissions](#deliberate-omissions) · [Risks](#risks) |
| AI setup, plus one place the AI was wrong and how it was caught | Done | [Built with AI](#built-with-ai), with the working context in `AGENTS.md`, `STATE.md` and `docs/` |
| Demo video: a short demo, then the one decision defended hardest | Done | [docs/margin-demo.mp4](docs/margin-demo.mp4) — 1:19 |

The deployed instance runs on a free tier: it sleeps when idle, so the first request after a pause takes about thirty seconds.

## Why

Contracts, policies, manuals and reports hold the information people actually need, and finding one answer means reading through all of them. Generic chat assistants answer from general knowledge; that is the wrong tool when the answer has to be traceable.

Margin answers only from the documents you uploaded, refuses when the evidence isn't there, and shows its work: document, page, and the sentence it relied on.

## What it does

- **Accounts and private libraries** — scrypt password hashing, opaque session tokens stored hashed, httpOnly cookies, server-side revocation.
- **PDF ingestion with layout awareness** — per-page extraction with coordinates, prose and table blocks, page numbers and offsets on every chunk.
- **Hybrid retrieval** — dense vectors fused with Postgres full-text search, so an exact figure, email or phone number is found as reliably as a conceptual question.
- **Server-validated citations** — the model returns only chunk IDs; the server resolves page and quote from the database and drops anything it didn't retrieve.
- **Versioned documents** — a replacement never answers from the superseded content, and a failed update is visible and retryable.
- **Deletion that deletes** — database rows, derived messages, embeddings and files, with a durable cleanup queue.
- **Addressable conversations** — every chat has a URL; refresh, back/forward and sharing work.
- **Source control per conversation** — ask across the whole library or check any subset of documents; changing the selection keeps the thread, and a question never runs against a partial set while a source reindexes.
- **A three-column workspace** — chats, conversation, and documents plus evidence, built to be used all day rather than demoed once.

## Demo video

**[▶ Watch the demo (1:19)](docs/margin-demo.mp4)** — recorded end to end against the real app.

1. Sign up, upload a pricing PDF, and ask *"What does Enterprise Plus cost per month?"* — 499 USD, cited to page 2, with the stored excerpt in the source drawer.
2. Ask for the CEO's home address — the refusal is explicit, with no citation.
3. Upload a contract, ask for the notice period (30 days), then replace it with a revised version: the same question now answers 60 days, and the superseded content never answers again.
4. Confirm the deletion — pages, chunks and derived answers are gone, and asking again returns nothing.

The decision defended hardest is the replacement rule: the old version is retired the moment a new one indexes, so stale content can never answer (~0:49–0:56). The capture is scripted browser automation against the real app; the narration is an AI voice.

## Try it

Prerequisites: Node 20+, Docker.

```bash
cp server/.env.example server/.env      # add OPENROUTER_API_KEY
npm --prefix server install
npm --prefix web install
npm run dev
```

Open <http://localhost:3001>. One command starts Postgres, waits for its healthcheck, applies migrations, then runs the API on `:4001` and the web app on `:3001`.

A five-minute tour:

1. Sign up, then drag `fixtures/table.pdf` onto the dropzone. It selects itself and focuses the composer when indexing finishes.
2. Ask *"What does Enterprise Plus cost per month?"* — `499 USD`, cited to page 2.
3. Ask something the document doesn't contain — the refusal is explicit, with no invented citation.
4. Upload a revised version of the same file; the answer changes and the old content is unreachable.
5. Delete the document; asking again returns nothing.
6. Sign up as a second user — the first user's documents and IDs are invisible.

## Deploy

One container, one free database. The API and the web app run in the same image, because the API needs a long-lived process (PDF parse → embeddings → one transaction) that serverless functions cannot give, and the PDFs live in Postgres so no persistent disk is required.

| Piece | Host | Free tier |
|---|---|---|
| App (Next + Express) | **Render**, Docker | Web service; sleeps after 15 min idle |
| Database | **Neon** Postgres | 0.5 GB, `pgvector` included |

### 1. Database

Create a Neon project, copy the pooled connection string, and run the migrations once:

```bash
cd server
DATABASE_URL='postgresql://…?sslmode=require' npm run migrate
```

`001_init.sql` enables the `vector` extension; nothing else is manual.

### 2. App on Render

The repo ships a `render.yaml` blueprint using the `Dockerfile`:

- Blueprint → this repo → apply
- Env: `DATABASE_URL`, `OPENROUTER_API_KEY`, `WEB_ORIGIN` (your Render URL, e.g. `https://margin.onrender.com`)
- `PORT` is set by Render; the API listens internally on `4001`, the web app on `PORT`

Migrations run at container start (`scripts/serve.mjs`), then Next and Express start together.

Free instances sleep when idle: the first request afterwards takes about thirty seconds to wake.

## Architecture

```
Browser ── Next.js 16 (App Router, Tailwind) ──► Express 5 (TypeScript)
                                                     │
                                    ┌────────────────┼─────────────────┐
                                    ▼                ▼                 ▼
                              PostgreSQL 16      document_files    OpenRouter
                              + pgvector         (PDF blobs)       embeddings + chat
```

- The Next app rewrites `/api/*` to Express, so the session cookie stays same-origin.
- `web/` UI, `server/` API and ingestion, `shared/` the API contract.
- Models: `openai/text-embedding-3-small` (1536-d) and `openai/gpt-4.1-mini`, both configurable by env so either can change independently.

**Ingestion** — PDF.js reads text items page by page with coordinates. Lines are rebuilt by y-position and table rows by column gaps; bullets and wrapped prose are kept out of the table path. Prose splits at headings into ~1,200-character chunks; table chunks repeat their header and never split a row. Every chunk keeps its page, offsets and type.

**Answering** — follow-ups are rewritten into standalone queries from the conversation, then two retrieval arms run: vector similarity and full-text search, fused by reciprocal rank and capped per document. The model sees numbered excerpts plus the authoritative document list, and may only return chunk IDs.

## Design guarantees

| Guarantee | How it holds |
|---|---|
| Tenant isolation | `user_id` in every document, chunk, conversation and citation query; an ownership miss is a 404, never a 403 |
| No stale versions | `documents.active_version_id` is the only retrieval gate; replacement clears it and re-activates only after successful indexing, behind a generation guard |
| Grounded answers | A similarity floor plus "no lexical match" refuses before the model is called; an answer without a resolved citation is refused |
| Citations are real | The model returns IDs only; the server checks each was retrieved, owned, and on the active version, then reads page and quote from the database |
| Quotes match the claim | The excerpt shown is the sentence that overlaps the answer, not the first 280 characters of the chunk |
| Prompt injection | Retrieved text is delimited and labelled untrusted; the answer path has no tools; citations are validated server-side |
| Deletion is complete | Queue rows and the database cascade share one transaction; the worker refuses to unlink a path a live version references; derived assistant messages are removed |
| No wedged documents | A version left `processing` by a crash is marked failed at startup, and `POST /api/documents/:id/retry` re-runs ingestion |
| Update in progress is honest | A scoped question during reindex returns `status: "indexing"` and is answered once the document is ready — never from the old version |
| Abuse limits | Fixed-window per-IP auth limits (20/min) and per-user chat (30/min) and upload (20/min) limits, returning 429 with `Retry-After` |

## Engineering decisions

- **Postgres + pgvector in one store.** Relational isolation and vector search without a second service. Sequential scan over a few thousand chunks is milliseconds; an ANN index is deferred until the library size justifies it.
- **Section-aware chunking, chosen by measurement.** A comparison harness (`server/scripts/eval-chunking.mts`) scored top-1 retrieval at 13/15 with fixed 2,800-character chunks and 14/15 at ~1,200 with heading splits, with no regression on documents that have no headings.
- **Immediate invalidation on replacement.** The document stops answering while a new version indexes. That is the price of never answering from stale content — and the window is now explicit in the UI instead of looking like "no answer found".
- **Custom sessions over an auth framework.** About thirty lines, fully revocable, no dependency.
- **PDF.js over a hosted parser.** Table values need coordinates; a hosted parser would improve tables but adds cost, latency and another data processor.
- **Hybrid retrieval rather than a bigger model.** Short lexical lookups (a phone number, an exact figure) score poorly against long chunks; a full-text arm fixes that at the retrieval layer.
- **No streaming.** The response shape leaves room for SSE; the first version favours a smaller failure surface.

## Deliberate omissions

OCR for scanned PDFs (detected and reported, never faked) · DOCX/TXT · organisations and sharing · password reset and email verification · streaming · reranking · ANN indexes · a background job queue (ingestion runs in-process).

## Known limits

- Table reconstruction is heuristic: clean ruled tables work, merged cells and nested tables can degrade.
- Scanned pages are flagged, not read.
- Ingestion is in-process; a crash mid-index leaves `failed`, which is visible and retryable.
- Password-only auth has no reset or verification flow.

## Risks

1. Retrieval quality on hostile multi-column PDFs is the main failure mode; table handling is where a new document type will break first.
2. Document text leaves the machine to OpenRouter and its upstream provider. OpenRouter does not store prompts by default; zero-data-retention can be enabled.
3. Per-instance rate limits reset on restart and do not coordinate across replicas.

## Roadmap

- **Deploy a public demo** (Fly.io or Render plus managed Postgres) with a seeded read-only account.
- **CI**: GitHub Actions with a Postgres service container running typecheck, tests and the smoke suite on every push.
- **Golden-set retrieval eval in CI** using precomputed embeddings, so ranking regressions are caught without a live model call.
- **Streaming answers** over SSE, with citations arriving as they resolve.
- **RLS defense-in-depth** on documents and chunks, behind `SET LOCAL app.user_id`.
- **Table fidelity**: merged cells, spanning headers, and an optional layout-model fallback.
- **Conversation management**: rename, delete, export.
- **Auth**: password reset, email verification, OAuth.
- **Observability**: OpenTelemetry traces and a "why this answer" panel built from the existing retrieval trace.
- **Playwright end-to-end tests** and an accessibility audit in CI.

## Built with AI

The repository keeps its working context rather than a prompt dump: `AGENTS.md` (how agents work, security invariants, status protocol), `STATE.md` (task ledger with evidence), and `docs/` (architecture notes, decision log, quality checklist). `.opencode/agents/` holds implementation agents plus read-only reviewers for requirements, security, retrieval, document lifecycle and integration.

**Where the AI was wrong, and how it was caught.** A repository-audit agent claimed the OpenCode config key `providers` should be singular and that the configured provider had no endpoint or auth. Both were false. Checking the published schema was not enough to settle it, so I ran a real request through a local logging proxy: the captured body carried `"reasoning":{"effort":"max"}` and the model answered. The finding was discarded. The rule that came out of it: a subagent claim is a hypothesis until a command or a captured request confirms it.

## Repo map

```
web/        Next.js UI
server/     Express API, extraction, retrieval, tests
shared/     API types (the contract between web and server)
fixtures/   deterministic prose, table, revised and adversarial PDFs
scripts/    one-command dev startup and the API smoke suite
docs/       architecture notes, decision log, quality checklist, AI workflow
```
