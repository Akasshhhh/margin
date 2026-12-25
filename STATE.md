# Margin — Project State

**Updated:** 2026-12-25
**Gate:** implementation authorized; master push authorized 2026-12-16. Live demo code is deployed and CI is green; live demo seed/chat verification is blocked on an expired OpenRouter API key in Render/local env.
**Overall progress:** T1–T28 and T30–T36 done; T29 blocked on upstream key; T15 deferred by choice.

## Current focus

Recruiter-ready open-source pass is complete in code: README product framing, GitHub Actions CI with deterministic fake provider, idempotent demo seed + login button, cold-start wake UX, dependency/env hygiene. CI green on `master` (`5a3da95`). Live demo needs a valid `OPENROUTER_API_KEY` in Render and a `seed:demo` run against Neon.

## Task ledger

| ID | Priority | Status | Owner | Task | Depends on | Acceptance | Evidence |
|---|---|---|---|---|---|---|---|
| T1 | P0 | DONE | integrator | Scaffold repo: `web/`, `server/`, `shared/`, root scripts, `.env.example`, `git init` + commits | — | `npm run dev` starts db, migrations, API, web; empty page loads; no secrets tracked | `npm run dev` → api 200 + web 200; browser signup, upload, indexing, chat and citation verified |
| T2 | P0 | DONE | integrator | SQL migrations: users, sessions, documents, document_versions, chunks, conversations, messages, citations, cleanup_queue; pgvector `vector(1536)` | T1 | `npm run migrate` is idempotent; schema matches ARCHITECTURE_NOTES | `applied 001_init.sql`; migrate skips applied; db healthy |
| T3 | P0 | DONE | integrator | Auth: scrypt hash, opaque session token (hash stored), httpOnly cookie, signup/login/logout/me, auth middleware | T2 | Anonymous API call → 401; login persists across refresh; logout revokes | HTTP tests: signup/login/logout/me, anonymous 401, duplicate email 409, wrong password 401 (4 API tests pass) |
| T4 | P0 | DONE | integrator | Upload + private storage: multipart PDF, size/type checks, generated storage key, version row `processing` | T3 | PDF stored outside `public/`; only owner can download; bad type rejected | smoke: upload table.pdf stored privately, owner-only status/download, version row processing→ready |
| T5 | P0 | DONE | ingest-agent | pdfjs-dist extraction: per-page blocks, offsets/bbox, prose vs table, table rows with repeated headers, scanned-page flag | T4 | One prose PDF and one table PDF produce page-accurate blocks; scanned page flagged | 7 ingest/chunk tests pass; brief, synthetic and a real 28-page IRS table PDF extract page-accurate blocks; table chunks carry their heading; scanned pages flagged |
| T6 | P0 | DONE | ingest-agent | Chunking + OpenRouter embeddings → `chunks` rows; status machine to `ready`; active-version flip | T5 | Ingestion ends `ready`; same model/dims for ingest and query; failure → `failed` | smoke: 2 pages, active version 1, embeddings 1536-d, failed version leaves active null |
| T7 | P0 | DONE | integrator | Retrieval + grounded answer + validated citations + refusal gate; library-wide and per-document scope (D-011) | T6 | Answer cites real chunk/page; scope toggle changes retrieval set; unanswerable question refuses; unknown chunk IDs dropped | smoke: grounded answer cites page 2; absent question refuses; per-document scope works |
| T8 | P0 | DONE | frontend-agent | UI: signup/login, document list, upload with status, delete | T3,T4 | Journey works in browser; empty/loading/error states visible | web build + lint + browser pass: signup, upload→Ready, delete, replace control |
| T9 | P0 | DONE | frontend-agent | UI: chat with scope toggle (all documents / this document), answer, citation panel, "not found" state | T7,T8 | Toggle changes scope; citation opens correct document/page/snippet; refusal renders clearly | browser: 499 USD answer, citation drawer page 2; frontend agent verified refusal and toggle |
| T10 | P0 | DONE | integrator | Version replacement: invalidate active on upload, index independently, activate on success, visible failure + retry | T6,T9 | v2 answer replaces v1; v1-only phrase returns nothing; failure surfaced | smoke: v1 30 days → v2 60 days, no stale 30; failed path leaves doc inactive; retry endpoint + boot sweep added in T16 |
| T11 | P0 | DONE | integrator | Deletion + cleanup queue: storage keys captured, cascade delete, unlink retry, idempotent, non-enumerating | T10 | Deleted doc unreachable immediately; second delete 204; cleanup row retried | smoke: 204 delete, repeat delete safe, deleted content not retrievable; assistant messages derived from the document are removed; cleanup_queue rows written |
| T12 | P0 | DONE | integrator | Security tests: cross-user isolation, prompt-injection PDF, stale-version, deletion, auth on write routes | T7,T10,T11 | Tests fail if any invariant breaks; canary document does not change behaviour | smoke: injection PDF does not change behaviour or leak; cross-tenant 404 and zero retrieval |
| T13 | P0 | DONE | integrator | README + AI disclosure + incremental commit history | all P0 | README has run/how/decisions/omissions/risks/AI-setup/mistake; history shows stages | README complete; Conventional Commits by milestone; no secrets tracked; `docs/REQUIREMENTS.md` statuses synced |
| T14 | P0 | DONE | agent | Demo video (2–3 min) + full acceptance pass | T13 | Signup→upload→ask→cite→replace→delete recorded and reproducible | `docs/margin-demo.mp4` (1:19, ElevenLabs v4 turbo narration); beats: signup→upload→grounded answer + page-2 citation→refusal→30→60-day replacement→delete→post-delete refusal; committed on master |
| T15 | P1 | DEFERRED | unassigned | RLS defense-in-depth on documents/chunks; rate limits; per-user quotas | T11 | RLS policies deny cross-user reads under a test role | — |
| T16 | P0 | DONE | integrator | Review findings: transactional cleanup queue + referenced-path guard, boot sweep, retry endpoint, `for update` on replacement, scoped retrieval uncapped, single refusal gate, atomic chat writes, citation active-version predicate, indexes, `embedding_model`, retry/backoff, `release(err)` | T11 | All findings closed with tests; 30/30 tests + smoke pass | — |
| T17 | P0 | DONE | integrator | Indexing-aware chat (D-012): wait ≤8s, `status:"indexing"` without persisting, `excludedDocuments`, `failed` + retry | T16 | Scoped question during reindex returns indexing then answers once ready | — |
| T18 | P0 | DONE | frontend-agent | Visual redesign (anti-slop) + indexing-state UI | T17 | Detector clean, build/lint/tsc pass, browser pass | detector 0 findings; chat verified live |
| T19 | P0 | DONE | integrator | Strict answer schema + tolerant citation normalisation + refusal-reason logging (conversation 59a0e02f root cause) | T17 | Resume questions answer with citations; refused answers log a reason | 4/5 probe questions now answer |
| T20 | P0 | DONE | integrator | Oversize rejected before parsing, generation guard on version activation, table-shape heuristic, citations FK | T16 | 400-page PDF fails immediately; stale ingest cannot activate; resume extracts as prose | migration 003 applied |
| T21 | P0 | DONE | integrator | Hybrid retrieval (vector + FTS, RRF), floor 0.1 with lexical waiver, answer-matched quotes, larger pool | T19 | Contact/email/CGPA questions answer with the matching sentence; unanswerable still refused | 38/38 tests, smoke 19/19 |
| T22 | P0 | DONE | integrator | Superseded versions retired on activation, section-aware prose chunking (measured), clarification gate, ingest stage timings | T20 | Old chunks/files removed; top-1 retrieval 13/15 → 14/15; "yurr" clarifies | D-015/016/017 |
| T23 | P0 | DONE | frontend-agent | Single-pane workspace: one route, document rail, upload→auto-chat, upload from chat, wider reading column | T18 | No tabs; upload auto-selects and focuses the composer when ready; dropzone on first run | verified at 390/360/834/1112/1440; 634px column; detector 0 |
| T24 | P0 | DONE | integrator | Three-column layout: chats / conversation / documents+evidence; composer fills the column | T23 | No unused right margin; alignment measured | 316→1080 at 1440; overlay at 1112 |
| T25 | P0 | DONE | integrator | Addressable conversation URLs (`/c/<id>`), refresh/back/forward/share | T24 | Direct visit restores thread and scope | verified direct, reload, Back |
| T26 | P0 | DONE | integrator | Rate limits: 20 auth/min per IP, 30 chat/min, 20 uploads/min per user | T25 | 429 with Retry-After | live 429 after 22 attempts |
| T27 | P1 | DONE | integrator | Branding applied across UI, docs, package and container names | T24 | One product name everywhere in the UI | internal database identifiers unchanged |
| T28 | P0 | DONE | integrator | Deployment shape: PDFs stored in Postgres (`document_files`), storage_path and cleanup_queue removed, one Docker image running API + web, Render blueprint, Neon database | T27 | Production image passes the full smoke suite; local `npm run dev` unchanged | verified: docker build + smoke against the container |
| T29 | P0 | BLOCKED | integrator | Create the Neon project and Render service, set `DATABASE_URL`, `OPENROUTER_API_KEY`, `WEB_ORIGIN`, then verify the live URL | T28 | Live URL runs the six-step tour | Render service/Neon live: deployments `8844878742`/`8844900449` succeeded, `https://margin-dnio.onrender.com/api/health` 200; demo login verified after creating `demo@margin.app`; uploads accepted but indexing failed and chat returned 502 because `OPENROUTER_API_KEY` is expired (local `server/.env` reports OpenRouter 401 "API key expired"). Failed fixture uploads cleaned; needs valid key in Render env + `seed:demo` against Neon. |
| T30 | P0 | DONE | integrator | Multi-source scope: `conversations.document_ids`, chat accepts `documentIds`, retrieval filters by set, empty set rejected, source change keeps the thread | T29 | Picking one source answers from it; changing mid-thread keeps messages | 62/62 tests, smoke pass |
| T31 | P0 | DONE | integrator | Source picker UI, remembered selection, one New chat, no full-screen loader on chat switch, louder rail headings | T30 | Rail rows toggle sources; reload restores them | verified in the browser |
| T32 | P0 | DONE | integrator | README product framing: remove take-home language, add product/status/capabilities/stack, live demo + credentials top, CI badge, fresh deployment steps, condense AI facts | T31 | Every README claim matches code; no submission/rubric language; setup/deploy env vars accurate | README rewritten and checked; `docs/AI_WORKFLOW.md` holds condensed AI facts; `docs/OPEN_QUESTIONS.md` Q2 resolved; badge added after green run |
| T33 | P0 | DONE | integrator | GitHub Actions CI + deterministic fake AI provider for smoke/tests | T31 | Push/PR runs migrations, server typecheck/tests, web typecheck/lint/build, 22-check smoke with pgvector service | CI run `51799719712` success (1m7s) on `5a3da95`; `.github/workflows/ci.yml`; `server/src/ai-fake.ts`; real provider remains default |
| T34 | P0 | DONE | integrator | Idempotent `npm --prefix server run seed:demo`, seed tests, "Use demo account" login affordance | T33 | Seed creates demo user, fixture docs via real pipeline, example grounded answer + refusal; rerun has no duplicates; login button works | `seed.test.ts` passes (63/63 total); local browser demo login opened example chat: 499 answer with table page-2 citation + refusal; live seed blocked by T29 key |
| T35 | P0 | DONE | integrator | Cold-start wake UX: slow/failed API detection, wake banner, bounded health backoff, replay action, client timeouts | T31 | Slow/failed `/api/health` or API calls show "Waking the demo server…", retry bounded, preserve form state and replay action without spurious error | `web/src/lib/wake.ts`, `wake-banner.tsx`, `api.ts`; browser simulation with forced 502 on login + health showed banner, auto-replayed login to workspace, no alerts; web build/lint/typecheck pass |
| T36 | P1 | DONE | integrator | Hygiene: root verify includes web typecheck/lint, web typecheck script, env examples, audit, secret scan, Docker verification | T31 | `npm run verify` passes; `npm audit` clean; env examples match code; no secrets tracked; Docker image smoke passes | `npm run verify` 63/63 + web tsc/lint; `npm audit` server/web 0 vulns; `docker build` success + container smoke 22/22 with fake provider; secret regex scan clean |

## Blocked

- **T29 live demo**: Render/Neon are deployed and `/api/health` returns 200, but `OPENROUTER_API_KEY` in Render (and the local `server/.env`) is expired. Live uploads fail indexing with "The indexing service was unavailable" and `/api/chat` returns 502; the local real-provider `seed:demo` attempt hit OpenRouter 401 `API key expired`. Fix: set a valid key in Render → Environment, then run `npm --prefix server run seed:demo` with Neon `DATABASE_URL` + valid `OPENROUTER_API_KEY` (or upload fixtures and ask the two example questions through the live API).

## Recruiter-ready pass (2026-12-25)

- README: removed take-home/submission framing, added product/status/stack, live demo URL + public demo credentials at top, demo seed, CI/testing, fresh Neon+Render deployment steps, cold-start note, accurate deletion/demo-account risk, CI badge. AI facts condensed and preserved in README + `docs/AI_WORKFLOW.md`.
- CI: `.github/workflows/ci.yml` on push/PR with `pgvector/pgvector:pg16`, Node 22 npm cache, migrations, server typecheck/63 tests, web typecheck (`next typegen && tsc --noEmit`)/lint/build, deterministic smoke (22 checks). Run: <https://github.com/Akasshhhh/margin/actions/runs/51799719712> success. First run `51799532917` failed because Next route types were not generated before web tsc; fixed in `5a3da95`.
- Demo seed: `npm --prefix server run seed:demo` idempotent, creates `demo@margin.app` / `margin-demo`, ingests `fixtures/table.pdf` + `fixtures/prose.pdf`, example conversation with 499/page-2 answer + CEO-address refusal; test covers rerun no duplicates.
- Cold start: browser test injected 502s on `/api/auth/login` + `/api/health`; banner "Waking the demo server…" appeared, login replayed automatically to workspace, no alert, fields preserved. Local production container smoke passed 22/22.
- Live verification observed: deployments success; `/api/health` 200 `{"ok":true,"model":"openai/gpt-4.1-mini","embeddings":"openai/text-embedding-3-small"}`; demo signup created account, login 200; upload `table.pdf`/`prose.pdf` 201 then both failed indexing; chat 502; DELETE 204; docs list empty. Demo seed/example chat on live not verified due to expired key.
- Local verification commands: `npm run verify` (63/63 tests + web typecheck/lint), `node scripts/smoke.mjs` against fake API (22/22 PASS), `docker build -t margin:verify .` + container smoke (22/22 PASS), `npm audit` server/web (0 vulnerabilities). Real-provider local smoke/seed could not pass because local key is expired.

## Needs review

- Ingestion (T5/T6): reviewed. 1 P1 found (stale ingestion could reactivate a superseded version) → fixed in `pipeline.ts` via `activateIfLatest`, regression test added, 15/15 tests + smoke pass.
- Frontend (T8/T9): reviewed. Cross-scope conversation reuse fixed by resetting on scope/document change. Focused re-check passed: UI version replace (30→60 days, page-1 citation), delete, 380px no overflow, no console errors, no secrets in bundle.

## Known bugs and limitations

- Scanned/image-only PDFs are detected and refused, not OCR'd. Disclosed in README.
- Table reconstruction is heuristic. Real-world PDF with 121 table chunks verified (IRS 1040TT); table chunks now carry the table heading to avoid wrong-table answers. Merged cells/nested tables remain unverified.
- ANN index deferred; pgvector sequential scan is acceptable at MVP scale.
- Follow-up questions are rewritten into standalone queries; a rewrite failure falls back to the raw question.
- Comparison answers can still favour one document when its chunks rank higher; the per-document cap mitigates but does not guarantee balance.

## Decisions made

D-001 Postgres+pgvector · D-002 OpenRouter embeddings+chat · D-003 opaque sessions · D-004 pdfjs layout extraction · D-005 immediate version invalidation · D-006 hard delete + cleanup queue · D-007 no streaming · D-008 one-command startup · D-009 structured chunk-ID citations · D-010 calibrated similarity refusal · D-011 chat scope toggle. Full text: `docs/DECISIONS.md`.

## Conversation diagnostic (2026-12-12)

User conversation `351cc925-…`: 8 of 10 turns refused. Root cause measured: every refused query scored 0.22–0.32 cosine against its best chunk, below the 0.35 gate, so no LLM call happened. Follow-ups ("there should be", "still look into it") were embedded without conversation context. Fixed by query rewriting from history, a 0.2 hard floor (answer-level refusal still applies), per-document retrieval cap, an authoritative document list in the prompt and an explicit cross-document synthesis rule. Replay: 9/10 answered (was 3/10).

## Hardening results (2026-12-12)

- Real 28-page IRS table PDF: 137 chunks, 121 table chunks, answer verified; wrong-table EIC answer found and fixed by heading-scoped chunks + prompt rule.
- Session expiry → 401 + cookie cleared. Cookie flags HttpOnly/SameSite=Lax. Cross-origin request gets no ACAO.
- 8 parallel chats + 2 uploads: all 200/201, 3.2s, no cross-document leakage.
- Cleanup retry: forced failure recorded attempts=1, done_at NULL, error stored.
- Fresh-copy `npm ci` + server typecheck + web build pass.

## Deployment (2026-12-13)

Single container (Next + Express) on Render free, Neon free Postgres. PDFs moved from disk into `document_files` because the free host has no persistent disk; `storage_path` and `cleanup_queue` were removed. The production image was built, run against Postgres, and passed the full smoke suite. Local development is unchanged: `npm run dev` still starts Docker Postgres, migrations, API and web.

## Final review (2026-12-13)

Independent review scored the submission **8.2/10**: citations, versioning and deletion 9/10 each; submission completeness 5/10 because the demo video is missing. Findings fixed since: rate limits (T26), deep links (T25). Still open: demo video (P0), deployed URL, RLS, and merged-cell table handling.

## Demo video (2026-12-16)

`docs/margin-demo.mp4` (1:19) records the real local app end to end: signup → upload → grounded answer with a page-2 citation → refusal → 30→60-day replacement → delete → post-delete refusal. The capture is scripted browser automation sped up 1.45×; narration is ElevenLabs v4 turbo via OpenRouter. The working folder `demo/` (cue sheet, generator, caches, intermediate cuts) stays gitignored; only the finished video is tracked.

## Three-column layout (2026-12-13)

Chats rail (15rem) | conversation (1fr) | Documents + Evidence (21rem) at ≥1180px. The right rail collapses to a "Documents" overlay at 980–1180 and to chips below 980. The 74ch cap is gone: at 1440 the middle column is 864px and the header, question, answer, sources and composer all span 264→1080 with 0px unused on the right. Rail sizing, scroll-to-bottom on conversation load and greeting handling were fixed during verification.

## UI polish and chat history (2026-12-13)

- Composer, message text and sources now share one column: measured 316/881 at 1440, 28/593 at 834, 20/374 at 390. The column is left-aligned to the pane instead of centred.
- Rail rows keep a stable two-line layout; delete confirmation is a separate full-width bar (row 64px → 117px, meta unchanged).
- Chat history: `GET /api/conversations` (tenant-scoped, tested) plus a Chats section in the rail and a mobile disclosure. Five rows then "All chats · N"; clicking restores messages, conversation id and document scope.
- Softened: 4px radii, round status dots, no shadows or pills.
- Ingest failures are translated into plain language (`server/src/errors.ts`, 5 tests).

## Fixed: NUL bytes in PDF text (2026-12-13)

`AI_Engineering_Roadmap_Customized.pdf` failed with `invalid byte sequence for encoding "UTF8": 0x00`. Its text layer contains 34 NUL glyph mappings; Postgres `text` cannot store U+0000, so the chunk insert aborted the whole transaction. Fixed by stripping NUL and other C0 control bytes at extraction (`server/src/text.ts`, applied in `extract.ts`, `pipeline.ts`, and chat questions), with 4 unit tests. All three copies re-index: 41 pages, 178 chunks each, and answer questions.

## Open items from the 2026-12-13 deep review

- ANN index (trigger: >50k chunks) and CI: deferred by request.
- Superseded versions are retired on activation (D-015); metadata kept, chunks and files removed.
- Section-aware prose chunking shipped (D-016) after a measured comparison; resume now 7 topic chunks.
- Unclear input gets a clarification instead of an answer (D-017).
- Note: 5 documents (`table`, `prose`, `big`, `dense`, `huge`) were deleted from the user account during the redesign agent's browser pass; files are unrecoverable. The resume survived.

## Review follow-up (2026-12-13)

Senior-engineer and tech-lead reviews are in `reviews/architecture-review-2026-12-12.md` (gitignored). All P1/P2 findings are closed except D-005, which the user re-decided as D-012 rather than reversing.

## Next verification command

`npm run verify` (server typecheck + 63/63 tests + web typecheck + web lint). CI runs the same plus web build and the 22-check deterministic smoke. After replacing the expired OpenRouter key: `OPENROUTER_API_KEY=... DATABASE_URL=<Neon> npm --prefix server run seed:demo`, then verify live demo login → ask 499 → refusal → replacement → deletion. T15 hardening remains deferred.

## Files recently changed

- `README.md`, `STATE.md`, `docs/AI_WORKFLOW.md`, `docs/OPEN_QUESTIONS.md`
- `.github/workflows/ci.yml`
- `server/src/ai-fake.ts`, `server/src/ai.ts`, `server/src/env.ts`, `server/src/seed.ts`, `server/scripts/seed-demo.ts`, `server/test/seed.test.ts`, `server/package.json`, `server/.env.example`
- `web/src/lib/wake.ts`, `web/src/components/wake-banner.tsx`, `web/src/components/auth-view.tsx`, `web/src/lib/api.ts`, `web/src/app/layout.tsx`, `web/package.json`, `web/.env.example`, `web/.gitignore`, `web/next.config.ts`
- `package.json`
