# ViralLens — Project State

**Updated:** 2026-12-12
**Gate:** implementation NOT authorized yet. Context system is complete; T1 waits for the user's explicit go.
**Overall progress:** 0/14 tasks done (0%). Planning and architecture: complete.

## Current focus

Parallel implementation of T5/T6/T8/T9 by delegated agents; integrator completing T1–T4/T7/T11 wiring and then running end-to-end verification. Commits authorized by the user (Conventional Commits, no push).

## Task ledger

| ID | Priority | Status | Owner | Task | Depends on | Acceptance | Evidence |
|---|---|---|---|---|---|---|---|
| T1 | P0 | IN_PROGRESS | integrator | Scaffold repo: `web/`, `server/`, `shared/`, root scripts, `.env.example`, `git init` + commits | — | `npm run dev` starts db, migrations, API, web; empty page loads; no secrets tracked | docker db healthy, scripts written, dev not yet run end-to-end |
| T2 | P0 | DONE | integrator | SQL migrations: users, sessions, documents, document_versions, chunks, conversations, messages, citations, cleanup_queue; pgvector `vector(1536)` | T1 | `npm run migrate` is idempotent; schema matches ARCHITECTURE_NOTES | `applied 001_init.sql`; migrate skips applied; db healthy |
| T3 | P0 | IN_PROGRESS | integrator | Auth: scrypt hash, opaque session token (hash stored), httpOnly cookie, signup/login/logout/me, auth middleware | T2 | Anonymous API call → 401; login persists across refresh; logout revokes | hash tests pass (6/6); HTTP test written, not run |
| T4 | P0 | IN_PROGRESS | integrator | Upload + private storage: multipart PDF, size/type checks, generated storage key, version row `processing` | T3 | PDF stored outside `public/`; only owner can download; bad type rejected | routes written; blocked on ingest module |
| T5 | P0 | NOT_STARTED | ingest-agent | pdfjs-dist extraction: per-page blocks, offsets/bbox, prose vs table, table rows with repeated headers, scanned-page flag | T4 | One prose PDF and one table PDF produce page-accurate blocks; scanned page flagged | — |
| T6 | P0 | NOT_STARTED | unassigned | Chunking + OpenRouter embeddings → `chunks` rows; status machine to `ready`; active-version flip | T5 | Ingestion ends `ready`; same model/dims for ingest and query; failure → `failed` | — |
| T7 | P0 | IN_PROGRESS | integrator | Retrieval + grounded answer + validated citations + refusal gate; library-wide and per-document scope (D-011) | T6 | Answer cites real chunk/page; scope toggle changes retrieval set; unanswerable question refuses; unknown chunk IDs dropped | retrieval/answer code written; citation unit tests pass; HTTP not yet run |
| T8 | P0 | NOT_STARTED | unassigned | UI: signup/login, document list, upload with status, delete | T3,T4 | Journey works in browser; empty/loading/error states visible | — |
| T9 | P0 | NOT_STARTED | unassigned | UI: chat with scope toggle (all documents / this document), answer, citation panel, "not found" state | T7,T8 | Toggle changes scope; citation opens correct document/page/snippet; refusal renders clearly | — |
| T10 | P0 | NOT_STARTED | unassigned | Version replacement: invalidate active on upload, index independently, activate on success, visible failure + retry | T6,T9 | v2 answer replaces v1; v1-only phrase returns nothing; failure surfaced | — |
| T11 | P0 | NOT_STARTED | unassigned | Deletion + cleanup queue: storage keys captured, cascade delete, unlink retry, idempotent, non-enumerating | T10 | Deleted doc unreachable immediately; second delete 204; cleanup row retried | — |
| T12 | P0 | NOT_STARTED | unassigned | Security tests: cross-user isolation, prompt-injection PDF, stale-version, deletion, auth on write routes | T7,T10,T11 | Tests fail if any invariant breaks; canary document does not change behaviour | — |
| T13 | P0 | NOT_STARTED | unassigned | README + AI disclosure + incremental commit history | all P0 | README has run/how/decisions/omissions/risks/AI-setup/mistake; history shows stages | — |
| T14 | P0 | NOT_STARTED | unassigned | Demo video (2–3 min) + full acceptance pass | T13 | Signup→upload→ask→cite→replace→delete recorded and reproducible | — |
| T15 | P1 | DEFERRED | unassigned | RLS defense-in-depth on documents/chunks; rate limits; per-user quotas | T11 | RLS policies deny cross-user reads under a test role | — |

## Blocked

None. T1 is `READY` but gated on explicit user authorization.

## Needs review

None yet.

## Known bugs and limitations

- Scanned/image-only PDFs are detected and refused, not OCR'd. Disclosed in README.
- Table reconstruction is heuristic; limitations must be stated, not hidden.
- ANN index deferred; pgvector sequential scan is acceptable at MVP scale.

## Decisions made

D-001 Postgres+pgvector · D-002 OpenRouter embeddings+chat · D-003 opaque sessions · D-004 pdfjs layout extraction · D-005 immediate version invalidation · D-006 hard delete + cleanup queue · D-007 no streaming · D-008 one-command startup · D-009 structured chunk-ID citations · D-010 calibrated similarity refusal · D-011 chat scope toggle. Full text: `docs/DECISIONS.md`.

## Next verification command

`npm run dev` — does not exist until T1 completes.

## Files recently changed

- `AGENTS.md`, `STATE.md`
- `docs/REQUIREMENTS.md`, `docs/ARCHITECTURE_NOTES.md`, `docs/DECISIONS.md`, `docs/OPEN_QUESTIONS.md`, `docs/QUALITY_CHECKLIST.md`, `docs/AI_WORKFLOW.md`
- `.opencode/commands/handoff.md`
- `opencode.json` (added `instructions: ["STATE.md"]`)
