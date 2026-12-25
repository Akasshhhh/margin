# Margin

A private workspace for your documents. Upload PDFs, ask questions in plain language, and get answers that point to the page they came from — with the exact stored excerpt, not a paraphrase.

[![CI](https://github.com/Akasshhhh/margin/actions/workflows/ci.yml/badge.svg)](https://github.com/Akasshhhh/margin/actions/workflows/ci.yml)

**Live demo:** <https://margin-dnio.onrender.com> — choose **Use demo account** on the sign-in page, or sign in with `demo@margin.app` / `margin-demo`. The free host sleeps when idle, so the first request can take about a minute; see [Cold starts](#cold-starts).

---

![Margin workspace](docs/screenshots/02-grounded-answer.png)

*A grounded answer with its source on page 2, and the evidence rail on the right.*

| | |
|---|---|
| ![Empty workspace](docs/screenshots/01-empty-workspace.png) **First run** — one dropzone, three example questions. | ![Citation panel](docs/screenshots/03-citation-panel.png) **The evidence** — the stored excerpt, not a paraphrase. |
| ![Refusal](docs/screenshots/04-refusal.png) **A miss is explicit** — no invented answer, no citation. | ![Mobile](docs/screenshots/05-mobile.png) **Phone layout** — chips, thread and composer. |

## What it is

Contracts, policies, manuals and reports hold the information people actually need, and finding one answer means reading through all of them. Generic chat assistants answer from general knowledge; that is the wrong tool when the answer has to be traceable.

Margin answers only from the documents you uploaded, refuses when the evidence isn't there, and shows its work: document, page, and the sentence it relied on.

- **Live demo:** <https://margin-dnio.onrender.com> (seeded demo account below)
- **Status:** working end to end — 63 server tests, a 22-check smoke suite, and CI on every push and pull request
- **Stack:** TypeScript throughout — Next.js 16 (App Router, Tailwind CSS), Express 5, PostgreSQL 16 + pgvector, OpenRouter for embeddings and chat

### Demo account

The live demo is seeded with two fixture PDFs (`table` and `prose`) and one example conversation containing a grounded answer and a refusal.

- Email: `demo@margin.app`
- Password: `margin-demo`

The demo account is shared and public: anyone with the link can use it, upload to it, or change its documents. Those credentials are not secrets. Re-run the seed to restore the fixture documents (see [Demo account and seed](#demo-account-and-seed)).

## What it does

- **Accounts and private libraries** — scrypt password hashing, opaque session tokens stored hashed, httpOnly cookies, server-side revocation.
- **PDF ingestion with layout awareness** — per-page extraction with coordinates, prose and table blocks, page numbers and offsets on every chunk.
- **Hybrid retrieval** — dense vectors fused with Postgres full-text search, so an exact figure, email or phone number is found as reliably as a conceptual question.
- **Server-validated citations** — the model returns only chunk IDs; the server resolves page and quote from the database and drops anything it didn't retrieve.
- **Versioned documents** — a replacement never answers from the superseded content, and a failed update is visible and retryable.
- **Deletion that deletes** — database rows, derived messages, citations, embeddings and stored PDF bytes disappear together.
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

Open <http://localhost:3001>. One command starts Postgres, waits for its healthcheck, applies migrations, then runs the API on `:4001` and the web app on `:3001`. `web/.env.example` lists the optional web overrides; the defaults work locally.

A five-minute tour:

1. Sign up, then drag `fixtures/table.pdf` onto the dropzone. It selects itself and focuses the composer when indexing finishes.
2. Ask *"What does Enterprise Plus cost per month?"* — `499 USD`, cited to page 2.
3. Ask something the document doesn't contain — the refusal is explicit, with no invented citation.
4. Upload a revised version of the same file; the answer changes and the old content is unreachable.
5. Delete the document; asking again returns nothing.
6. Sign up as a second user — the first user's documents and IDs are invisible.

### Demo account and seed

With `server/.env` configured and migrations applied, seed the demo account:

```bash
npm --prefix server run seed:demo
```

The seed creates or resets `demo@margin.app` / `margin-demo`, ingests `fixtures/table.pdf` and `fixtures/prose.pdf` through the real extraction and embedding pipeline, and creates one example conversation with a grounded answer (499 USD, page 2) and a refusal. It is idempotent: running it again updates the password, skips ready fixture documents and reuses the existing example conversation without creating duplicates. Missing fixture documents are recreated.

## CI and tests

`npm run verify` runs server typecheck, the server test suite, web typecheck and web lint. The server tests need Postgres running and migrated (`npm run dev` starts both, or use the SQL migrations directly).

GitHub Actions (`.github/workflows/ci.yml`) runs on every push and pull request against a `pgvector/pgvector:pg16` service container: migrations, server typecheck, server tests, web typecheck, web lint, production build and the smoke suite.

CI sets `AI_PROVIDER=fake` so it needs no OpenRouter key. The fake provider (`server/src/ai-fake.ts`) hash-embeds tokens deterministically and extracts grounded answers from returned excerpts, exercising the real ingestion, retrieval, citation, refusal, versioning, deletion and injection paths without network model calls. The real `openrouter` provider remains the default.

To run the smoke suite locally against the real provider, start the app with `server/.env` (including `OPENROUTER_API_KEY`) and run `node scripts/smoke.mjs`. For the deterministic mode used by CI:

```bash
AI_PROVIDER=fake npm --prefix server run start &
node scripts/smoke.mjs
```

## Deploy

One container, one free database. The API and the web app run in the same image, because the API needs a long-lived process (PDF parse → embeddings → one transaction) that serverless functions cannot give, and the PDFs live in Postgres so no persistent disk is required.

| Piece | Host | Free tier |
|---|---|---|
| App (Next + Express) | **Render**, Docker | Web service; sleeps after 15 min idle |
| Database | **Neon** Postgres | 0.5 GB, `pgvector` included |

### Fresh deployment

1. **Create the database.** Create a Neon project and copy the pooled connection string (with `sslmode=require`).
2. **Migrate and seed.** From a local checkout, with the Neon URL and an OpenRouter key:

   ```bash
   cd server
   export DATABASE_URL='postgresql://…?sslmode=require'
   export OPENROUTER_API_KEY='sk-or-…'
   npm run migrate
   npm run seed:demo
   ```

   `001_init.sql` enables the `vector` extension; nothing else is manual. The seed calls OpenRouter once to embed the two fixture PDFs.
3. **Create the Render service.** In Render: **New → Blueprint** → select this repo → apply. `render.yaml` creates a free Docker web service with health check `/api/health` and adds `MAX_UPLOAD_MB=15`. Set these environment variables in the Render dashboard:

   | Variable | Required | Value |
   |---|---|---|
   | `DATABASE_URL` | Yes | Neon pooled connection string |
   | `OPENROUTER_API_KEY` | Yes | OpenRouter API key |
   | `WEB_ORIGIN` | Yes | Your public Render URL, e.g. `https://margin.onrender.com` |
   | `MAX_UPLOAD_MB` | No | Set by `render.yaml` to `15`; keep `NEXT_PUBLIC_MAX_UPLOAD_MB` in sync if changed |

   Render sets `PORT`. The API listens internally on `4001`, the web app on `PORT`. Migrations run at container start (`scripts/serve.mjs`), then Next and Express start together.
4. **Verify.** Open `https://<your-service>.onrender.com/api/health` (after a cold start it should return `{"ok":true,...}`), then open the app and use **Use demo account** or the credentials above.

`server/.env.example` documents every server setting, including optional embedding, retrieval, upload and session tuning.

### Cold starts

The Render free instance sleeps after 15 minutes of inactivity, and the first request afterwards can take 30–60 seconds. The web client handles this explicitly:

- If an API request is still pending after a couple of seconds, the client probes `/api/health`; if health is unreachable it shows **"Waking the demo server… This can take up to ~60 seconds on the free host. Your request will continue automatically."**
- `ensureAwake()` polls `/api/health` with 5-second probes and bounded backoff (1s growing to 5s, 90-second budget).
- Network errors, timeouts and `502`/`503`/`504` gateway responses pause the action, wait for health, then replay the same request once. Form values and pending submissions are preserved, so there is no spurious error toast while the host wakes.
- Client request timeouts are 60 seconds for normal API calls, 90 seconds for uploads and 130 seconds for chat so a waking proxy can hold an action to completion. The Next.js `/api` rewrite proxies to the local Express process.

No keep-alive cron is configured. If instant responses matter, run the service on a paid always-on instance instead; the free plan is intentional here.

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
| Deletion is complete | One transaction removes derived assistant messages, citations, conversations tied to the document, chunks, versions and stored PDF bytes (`document_files` cascades); the document is unreachable immediately and repeat deletes return 404 |
| No wedged documents | A version left `processing` by a crash is marked failed at startup, and `POST /api/documents/:id/retry` re-runs ingestion |
| Update in progress is honest | A scoped question during reindex returns `status: "indexing"` and is answered once the document is ready — never from the old version |
| Abuse limits | Fixed-window per-IP auth limits (20/min) and per-user chat (30/min) and upload (20/min) limits, returning 429 with `Retry-After` |
| Sleeping host is handled | Slow or failed API calls probe `/api/health`, show a wake banner and replay the action after bounded backoff; form state stays intact |

## Engineering decisions

- **Postgres + pgvector in one store.** Relational isolation and vector search without a second service. Sequential scan over a few thousand chunks is milliseconds; an ANN index is deferred until the library size justifies it.
- **Section-aware chunking, chosen by measurement.** A comparison harness (`server/scripts/eval-chunking.mts`) scored top-1 retrieval at 13/15 with fixed 2,800-character chunks and 14/15 at ~1,200 with heading splits, with no regression on documents that have no headings.
- **Immediate invalidation on replacement.** The document stops answering while a new version indexes. That is the price of never answering from stale content — and the window is now explicit in the UI instead of looking like "no answer found".
- **Custom sessions over an auth framework.** About thirty lines, fully revocable, no dependency.
- **PDF.js over a hosted parser.** Table values need coordinates; a hosted parser would improve tables but adds cost, latency and another data processor.
- **Hybrid retrieval rather than a bigger model.** Short lexical lookups (a phone number, an exact figure) score poorly against long chunks; a full-text arm fixes that at the retrieval layer.
- **No streaming.** The response shape leaves room for SSE; the first version favours a smaller failure surface.

## Deliberate omissions

OCR for scanned PDFs (detected and reported, never faked) · DOCX/TXT · organisations and sharing · password reset and email verification · streaming · reranking · ANN indexes · a background job queue (ingestion runs in-process) · a keep-alive cron for the free demo host (it sleeps when idle).

## Known limits

- The hosted demo sleeps when idle; the first request after a pause can take 30–60 seconds, and the UI shows the wake state while it waits.
- The demo account is shared and public; its contents can be changed by other visitors until the seed is re-run.
- Table reconstruction is heuristic: clean ruled tables work, merged cells and nested tables can degrade.
- Scanned pages are flagged, not read.
- Ingestion is in-process; a crash mid-index leaves `failed`, which is visible and retryable.
- Password-only auth has no reset or verification flow.
- Rate limits are per process and do not coordinate across replicas.

## Risks

1. Retrieval quality on hostile multi-column PDFs is the main failure mode; table handling is where a new document type will break first.
2. Document text leaves the machine to OpenRouter and its upstream provider. OpenRouter does not store prompts by default; zero-data-retention can be enabled.
3. Per-instance rate limits reset on restart and do not coordinate across replicas.
4. The live demo account is shared and public: visitors can upload, replace and delete its documents and consume OpenRouter credit. Usage is bounded by the existing per-user limits (30 chats/min, 20 uploads/min), the 15 MB / 100-page upload caps and Neon's 0.5 GB free storage; re-run the seed to restore the fixture documents. Use a private account for anything you would not share.

## Roadmap

- **Golden-set retrieval eval in CI** using precomputed embeddings, so ranking regressions are caught without a live model call.
- **Streaming answers** over SSE, with citations arriving as they resolve.
- **RLS defense-in-depth** on documents and chunks, behind `SET LOCAL app.user_id`.
- **Table fidelity**: merged cells, spanning headers, and an optional layout-model fallback.
- **Conversation management**: rename, delete, export.
- **Auth**: password reset, email verification, OAuth.
- **Observability**: OpenTelemetry traces and a "why this answer" panel built from the existing retrieval trace.
- **Playwright end-to-end tests** and an accessibility audit in CI.

## How it was built

Margin was built with AI coding agents (OpenCode) against the rules in `AGENTS.md`, with progress and evidence tracked in `STATE.md` and the model/agent setup documented in `docs/AI_WORKFLOW.md`. `docs/` also holds the architecture notes, decision log and quality checklist; `.opencode/agents/` holds implementation agents plus read-only reviewers for requirements, security, retrieval, document lifecycle and integration.

**One concrete mistake, and how it was caught.** A repository-audit agent claimed the OpenCode config key `providers` should be singular and that the configured provider had no endpoint or auth. Both were false. Checking the published schema was not enough to settle it, so a real request was run through a local logging proxy: the captured body carried `"reasoning":{"effort":"max"}` and the model answered. The finding was discarded. The rule that came out of it: a subagent claim is a hypothesis until a command or a captured request confirms it.

## Repo map

```
web/        Next.js UI
server/     Express API, extraction, retrieval, seed script, tests
shared/     API types (the contract between web and server)
fixtures/   deterministic prose, table, revised and adversarial PDFs
scripts/    one-command dev startup, production startup and the API smoke suite
docs/       architecture notes, decision log, quality checklist, AI workflow
.github/    CI workflow
```
