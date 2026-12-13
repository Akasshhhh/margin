# Approved Decisions

Only user-approved decisions. Do not add entries without explicit approval.

## D-001 · PostgreSQL + pgvector (local Docker)

**Date:** 2026-12-12
**Decision:** PostgreSQL 16 with pgvector, local Docker, persistent volume. Plain-SQL migrations. Users, documents, versions, chunks, embeddings, conversations all in Postgres. Tenant isolation in every backend query, RLS where practical. Transaction-safe active-version switching. Deletion covers DB records and external file storage. Straightforward pgvector similarity search; no ANN tuning in the MVP.
**Reason:** Real relational isolation and vector search in one store, reproducible locally and inspectable by a reviewer.
**Alternatives considered:** SQLite + in-process cosine; Neon Postgres; in-memory index.
**Consequences:** One container in the startup path; migrations must precede the API; no Redis/Kafka/extra services.

## D-002 · OpenRouter for embeddings and chat

**Date:** 2026-12-12
**Decision:** Single credential `OPENROUTER_API_KEY`. Embeddings through `/api/v1/embeddings` with `openai/text-embedding-3-small`, dimension 1536, stored in `chunks.embedding vector(1536)`. Chat through `/api/v1/chat/completions`, default `openai/gpt-4.1-mini`. `EMBEDDING_MODEL` and `CHAT_MODEL` are separate env vars. Ingestion and query embeddings use identical model and dimensions.
**Verified:** live embedding returned 1536 dims (cost $4.0e-8); live chat returned 200 with `gpt-4.1-mini`. OpenRouter balance $10 total, $6.76 remaining on the key limit.
**Reason:** Avoids a separate OpenAI balance/account; one provider for both paths.
**Alternatives considered:** OpenAI direct; OpenAI embeddings + SubQ chat; local embeddings.
**Consequences:** No `OPENAI_API_KEY` in the app. Document text leaves the machine to OpenRouter and the upstream provider; README discloses this and suggests ZDR. Model IDs can change independently via env.

## D-003 · Custom opaque sessions

**Date:** 2026-12-12
**Decision:** `crypto.scrypt` password hashing with per-user salt; random 32-byte session token stored **hashed** in `sessions`; httpOnly, SameSite=Lax cookie; expiry and logout revocation; signup/login/logout/me endpoints. Next rewrites `/api` to Express so cookies stay same-origin.
**Reason:** No auth dependency, fully revocable, ~30 minutes, keeps users in our Postgres.
**Alternatives considered:** NextAuth credentials; hosted provider.
**Consequences:** We own CSRF/origin checks and session cleanup. No OAuth, email verification or password reset (out of scope).

## D-004 · pdfjs-dist layout-aware extraction

**Date:** 2026-12-12
**Decision:** PDF.js text items with coordinates, page by page. Reconstruct reading order, lines and basic table rows spatially; preserve page numbers, normalized page-level character offsets and bboxes where useful. Classify prose vs table. Table chunks preserve row/column relationships and repeat relevant headers; never split a row or separate a value from its column context. Every chunk carries document and version provenance. Detect scanned pages with little/no text and report honestly. Citations reference real chunk content and page. Test with one prose PDF and one table PDF. No LlamaParse, Unstructured, OCR or other extraction dependency in the MVP.
**Reason:** Table and page fidelity is the most likely grading failure; coordinates are required to keep values attached to columns.
**Alternatives considered:** `pdf-parse` plain text; LlamaParse/Unstructured.
**Consequences:** Heuristic reconstruction; scanned PDFs refused rather than OCR'd. `pdf-parse` v2 `getTable()` may be evaluated as a time-boxed spike only if it demonstrably improves tables; not added as unverified fallback.

## D-005 · Immediate version invalidation

**Date:** 2026-12-12
**Decision:** On replacement upload, a transaction inserts the new version as `processing` and sets `documents.active_version_id = NULL`. Indexing runs independently. On success, set `ready` and `active_version_id = new` atomically. On failure, leave NULL, status `failed`, expose the failure and offer retry. Older versions are retained but unreachable.
**Reason:** Superseded content can never answer; failure is visible instead of silently falling back.
**Alternatives considered:** Keep old active until new ready; delete-then-ingest.
**Consequences:** Short no-answer window during indexing; a failed update leaves the document unusable until retry. Documented in the UI. Amended by D-015: the superseded version keeps its metadata row but loses its chunks and file once the new version is active.

## D-006 · Hard deletion with durable cleanup queue

**Date:** 2026-12-12
**Decision:** Revoke retrieval immediately. Delete document records, versions, extracted text, chunks, embeddings and associated citations, and account for persisted assistant messages/cached content derived from deleted documents. Capture storage keys and insert durable `cleanup_queue` entries **before** cascading DB deletes. Attempt physical file deletion; retry failures. Idempotent: repeated deletion never reveals whether another user's document exists.
**Reason:** "When I delete something, I expect it to be gone" and non-enumerating privacy.
**Alternatives considered:** Soft delete + purge worker.
**Consequences:** A repeated delete returns 404, the same as an unknown document, so it cannot be used to probe for another user's documents. *Amended by D-021: files now live in Postgres, so the cleanup queue and the unlink retry are gone; deletion is one transaction.*

## D-007 · Defer streaming

**Date:** 2026-12-12
**Decision:** No SSE in the MVP. Use explicit loading/processing states. Keep the API response shape extensible for later streaming.
**Reason:** Saves ~40 minutes and one failure mode.
**Alternatives considered:** SSE from Express.
**Consequences:** Longer perceived latency on answers; acceptable for the demo.

## D-008 · One-command startup

**Date:** 2026-12-12
**Decision:** `npm run dev` starts Postgres via Docker Compose, waits for its healthcheck, runs migrations, then starts Express and Next with `concurrently`. Clean startup failure messages and shutdown. README documents first-time setup.
**Reason:** Meets "one command that starts everything".
**Alternatives considered:** Deployed URL; manual multi-terminal setup.
**Consequences:** Docker is a prerequisite; the brief permits one-command local run.

## D-009 · Structured, server-validated citations

**Date:** 2026-12-12
**Decision:** The LLM returns an answer plus structured citation references containing only chunk IDs. The server validates every ID against the actual retrieved set for that request, verifies ownership and active version, and resolves page numbers and excerpts from the database. LLM-written page numbers and quotes are never trusted. Invalid references are dropped; if adequate valid evidence is unavailable, the answer is refused. Use structured JSON output where supported, with schema validation and a limited repair attempt otherwise.
**Reason:** Prevents invented pages/quotes by construction.
**Alternatives considered:** Free-text citations parsed from the answer.
**Consequences:** Prompt and schema must enforce the contract; one bounded repair attempt on malformed JSON.

## D-010 · Calibrated similarity refusal

**Date:** 2026-12-12
**Decision:** Abstain when no chunk clears a configurable relevance threshold. Distinguish cosine similarity (`1 - distance`) from pgvector cosine distance. Calibrate the threshold with representative positive and negative queries. Refuse when the answer cannot be supported by valid citations, in addition to the threshold gate.
**Reason:** "A wrong answer is worse than no answer."
**Alternatives considered:** Always answer with whatever was retrieved.
**Consequences:** Threshold is env-configurable and must be validated in T7; too high causes false refusals, too low admits noise.

## D-011 · Chat scope: library-wide with full per-document toggle

**Date:** 2026-12-12
**Decision:** Chat supports both modes through a toggle. **All documents** retrieves across every `ready` document owned by the user and cites document + page. **This document** restricts retrieval to one selected document. The API takes an optional `documentId`; omitted/null means library-wide.
**Reason:** The brief's problem is an answer buried across many documents, but single-document focus is useful for demos and narrow questions.
**Alternatives considered:** per-document only; library-wide only.
**Consequences:** The retrieval predicate is conditional (`documentId ? AND d.id=$x : ''`), never a separate unscoped query. Citation rows always store `document_id`. UI needs a scope switch and an empty-scope state. Estimated +30 minutes across T7/T9.

## D-012 · Indexing-aware chat (immediate invalidation, made visible)

**Date:** 2026-12-13
**Decision:** Keep D-005's immediate invalidation, but make the state explicit instead of returning a false "not found". For a scoped document that is mid-reindex, the chat first waits up to `RAG_READY_WAIT_MS` (8s) for small documents; if it is still indexing it returns `{status:"indexing", pendingDocuments, retryAfterMs}` **without persisting anything**, and the client resends the same question once the document is ready. In all-documents scope, ready documents still answer and the pending ones are returned as `excludedDocuments`. A failed version returns `retryAfterMs: 0` with `failed: true`, and the UI offers `POST /api/documents/:id/retry`.
**Reason:** The previous behaviour reported "I couldn't find this in your documents" for a document that was merely mid-update — false, and indistinguishable from a genuine miss. Waiting briefly makes most demo questions never see a pending state at all.
**Alternatives considered:** Reviewer B's proposal to keep the previous version answering behind a banner (rejected: it can answer from superseded content, which the brief forbids and which the user explicitly declined); blocking the whole library while one document indexes (rejected as worse UX).
**Consequences:** Chat has three terminal states instead of two. Nothing is persisted while pending, so a resend cannot duplicate a question. Long indexing (>120s) requires the user to ask again.

## D-013 · One refusal gate

**Date:** 2026-12-13
**Decision:** Remove `RAG_SIMILARITY_THRESHOLD`; keep `RAG_SIMILARITY_FLOOR` (0.2) as the pre-LLM gate and keep server-side citation validation as the post-LLM gate. `RAG_MAX_PER_DOCUMENT` (4) and `RAG_READY_WAIT_MS` become explicit settings.
**Reason:** The 0.35 threshold was read but never used while the README claimed it gated answers. A knob that lies is worse than no knob; two thresholds plus a citation check was three overlapping refusal paths.
**Consequences:** Retrieval-side abstention is a single calibrated floor. Answers without valid evidence still fail closed after the model call. The floor was lowered from 0.2 to 0.1 after measuring that a true answer ("how can I contact him", 0.192) sat below it while an unanswerable question scored higher.

## D-014 · Hybrid retrieval (vector + full-text, RRF)

**Date:** 2026-12-13
**Decision:** Keep the vector arm, add a Postgres full-text arm (`websearch_to_tsquery` + `ts_rank`), and fuse with reciprocal-rank fusion at k=60. Each chunk records how it matched (`vector` / `lexical` / `both`). The floor is waived when a lexical hit exists.
**Reason:** Short lexical lookups (phone, email, an exact figure, a name) score 0.14–0.19 against 700-character chunks, so dense-only retrieval refused answers that were verbatim in the document.
**Alternatives considered:** lowering the floor alone (admits noise without fixing the miss); a separate lexical store (unnecessary when Postgres already has FTS).
**Consequences:** Two queries per question instead of one; both are indexed scans at this scale. Ranking is no longer purely semantic, so a lexical hit can outrank a semantically closer chunk — acceptable, and the answer still needs a resolved citation.

## D-015 · Retire superseded versions on activation

**Date:** 2026-12-13
**Decision:** When a version becomes active, delete the chunks of every older version of that document, insert their files into `cleanup_queue`, clear their `storage_path` and mark them `status='superseded'`. The version row (number, status, filename, page count) is kept.
**Reason:** Retention grew without bound (`p` had 7 versions / 14 chunk rows for 2 active) and any future query that forgot the active-version predicate would silently return old content. The audit trail worth keeping is metadata, not embedded copies.
**Alternatives considered:** keep everything (unbounded disk, latent stale-retrieval risk); delete version rows too (loses the history the UI shows).
**Consequences:** An old version can no longer be re-activated without re-uploading. `GET /api/documents/:id/file` already served the active version, so nothing user-visible changed. *Amended by D-021: the retired file is a database row, deleted in the same transaction.*

## D-016 · Section-aware prose chunking

**Date:** 2026-12-13
**Decision:** Split prose at ALL-CAPS-ish headings, cap chunks at ~1,200 characters, and merge sections shorter than 300 characters forward. Documents without headings keep the previous fixed-size behaviour; table chunks remain row-based and unchanged.
**Reason:** Measured on real documents (`server/scripts/eval-chunking.mts`): top-1 retrieval 13/15 → 14/15, top-3 unchanged at 15/15, and an improved citation quote because a chunk now covers one topic instead of averaging ~15.
**Alternatives considered:** fixed 1,200 without sections (no measured gain); keeping 2,800 (diluted embeddings and imprecise quotes).
**Consequences:** More rows and embeddings per document (resume: 2 → 7 chunks). Re-indexing an existing document is required for the change to apply.

## D-017 · Clarify instead of answering unclear input

**Date:** 2026-12-13
**Decision:** A message that is filler or contains no alphanumeric word ("yurr", "hmm", "ok") returns a clarification instead of going through rewrite, retrieval and the model.
**Reason:** The follow-up rewriter resolved "yurr" into an employer query and produced a confident, grounded-looking answer — correct evidence, wrong conversational act.
**Consequences:** No model call and no retrieval for those messages; "CGPA?" and other short real questions are unaffected because they contain a content word.

## D-018 · Conversations are addressable by URL

**Date:** 2026-12-13
**Decision:** `/` is a new chat; `/c/<id>` is a stored conversation. Loading the route fetches the conversation and restores its document scope. Creating a conversation updates the URL with `history.replaceState` (no remount); opening one uses `pushState`; `popstate` reloads or resets. `/chat` redirects to `/`.
**Reason:** Every URL was `/`, so refresh lost the open thread, Back left the app, and a chat could not be shared or bookmarked. The API already persists conversations and enforces ownership.
**Alternatives considered:** hash routing (works, but not shareable through the server and hostile to SSR later); keeping state-only (simplest, worst usability).
**Consequences:** A direct visit to a foreign or deleted id shows "That conversation no longer exists" and returns to `/`; the API returns 404 without revealing whether it existed.

## D-019 · In-process rate limits

**Date:** 2026-12-13
**Decision:** Fixed-window limiter in the API process: 20 auth attempts per minute per IP, 30 chat requests per minute per user, 20 uploads per minute per user. Exceeding returns 429 with `Retry-After`.
**Reason:** Login brute force and runaway model cost were open on a public deployment.
**Alternatives considered:** `express-rate-limit` (a dependency for ~30 lines); a Redis-backed limiter (unnecessary for one instance).
**Consequences:** Limits are per-instance and reset on restart. A multi-instance deployment needs a shared store; noted as the upgrade path.

## D-020 · A clarification is not a refusal

**Date:** 2026-12-13
**Decision:** Chat responses carry `kind: "answer" | "clarify" | "refusal"`. Greetings and filler return `kind: "clarify"` — a scope-aware conversational line, no retrieval, no citations, `refused: false` — and the UI renders it as plain prose. Only `kind: "refusal"` gets the "Not found in your documents" treatment.
**Reason:** `refused` conflated "the documents don't cover this" with "that wasn't a question", so a greeting rendered inside the miss box, which reads as a failure.
**Alternatives considered:** keeping `refused` and detecting greeting text in the UI (fragile); answering greetings through the model with citations stripped (slower, still ungrounded).
**Consequences:** Stored turns have no `kind` column, so history infers it: citations present → answer, exact refusal text → refusal, otherwise clarify.

## D-021 · PDFs live in Postgres, not on disk

**Date:** 2026-12-13
**Decision:** Store each uploaded PDF in `document_files(bytes bytea)`, keyed by version and deleted by cascade. `document_versions.storage_path` and the `cleanup_queue` are removed; the file and its metadata are written in one transaction.
**Reason:** The free deployment target has no persistent disk. A file-on-disk design would lose every upload on restart while the database rows survived, leaving documents that could not be downloaded or re-indexed. A database write cannot half-succeed against its own row.
**Alternatives considered:** object storage (S3/R2) — correct at scale but adds a provider and credentials for a demo; a paid persistent disk — the only option that keeps the original design, but not free.
**Consequences:** Neon's 0.5 GB free tier bounds the library (roughly 100 four-megabyte PDFs). Moving to object storage later is a change inside `storage.ts`; the rest of the pipeline already reads bytes through that module.

## D-022 · A conversation is scoped to a set of documents

**Date:** 2026-12-14
**Decision:** `conversations.document_ids uuid[]` replaces the single `document_id`: NULL means the whole library, an array names the sources. `POST /api/chat` accepts `documentIds` and updates the conversation when it is provided. Retrieval filters with `d.id = any($n)`. The filter can be changed mid-conversation without starting a new thread; earlier answers keep the citations they were written with. If any selected source is reindexing, the question waits up to `RAG_READY_WAIT_MS` and then answers `status: "indexing"` — it never answers from a partial set.
**Reason:** Users need to ask one source at a time without leaving the conversation, and the previous model could only scope a whole conversation to one document.
**Alternatives considered:** per-question source sets stored on each message (more precise history, roughly twice the UI and schema); keeping single-document conversations (the current limitation).
**Consequences:** An empty array is rejected (400) rather than silently answering from everything. The last selection is remembered client-side for the next new chat.
