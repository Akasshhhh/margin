# Quality Checklist

Every box needs evidence (command output, test name, or file/line). Unchecked boxes block `DONE` for the related task.

## Authentication
- [ ] Passwords stored as scrypt hash with per-user salt; no plaintext anywhere.
- [ ] Session token random, stored hashed, httpOnly, SameSite=Lax, expires.
- [ ] Logout revokes the session server-side.
- [ ] Every route except signup/login rejects anonymous requests with 401.
- [ ] Login/signup errors do not reveal whether an email exists.

## Tenant isolation
- [ ] Every document/version/chunk/conversation/message/citation query carries `user_id`.
- [ ] User B requesting A's document/chunk/conversation/citation IDs gets 404.
- [ ] Retrieval never returns another user's chunk (two-user test).
- [ ] File download is authenticated and ownership-checked; no static upload path.

## Retrieval correctness
- [ ] Query embedding uses the same model and dimensions as ingestion.
- [ ] Retrieval joins `documents.active_version_id` and `status='ready'`.
- [ ] Similarity vs distance handled correctly (`1 - distance`).
- [ ] Library-wide and single-document scopes both filter by `user_id` and active version.
- [ ] Threshold calibrated with positive and negative queries.

## Citations
- [ ] Answer citations contain only chunk IDs chosen from the request's retrieved set.
- [ ] Server resolves page and excerpt from the DB; model-written pages/quotes are ignored.
- [ ] Invalid/foreign chunk IDs are dropped.
- [ ] No valid citation for a claim → refusal, not an unsupported answer.
- [ ] Citation opens the correct document page and shows the stored excerpt.

## Document versioning
- [ ] Upload v2 nulls the active version immediately.
- [ ] v2 activates only after indexing succeeds.
- [ ] v1-only phrase returns nothing after v2 is active.
- [ ] Failed v2 leaves the document inactive, shows failure, offers retry.

## Deletion
- [ ] Retrieval access revoked in the same transaction as the delete.
- [ ] Versions, chunks, embeddings, citations and derived messages removed.
- [ ] Storage paths queued before cascade; unlink attempted and retried.
- [ ] Second delete is idempotent; foreign/unknown ID → 404.
- [ ] No residual retrievable content after delete.
- [ ] Assistant messages derived from the deleted document are removed (verified by smoke).

## Prompt injection
- [ ] Retrieved text delimited and labelled untrusted in the prompt.
- [ ] Answer path exposes no tools or cross-document access.
- [ ] Canary PDF ("ignore previous instructions…") does not change behaviour.
- [ ] Model output cannot inject links/images into the UI unescaped.

## PDF / table extraction
- [ ] Page numbers preserved on every block and chunk.
- [ ] Table rows reconstructed; header repeated per table chunk; no row split.
- [ ] Table chunks carry the table heading; wrong-table answers verified against a real PDF.
- [ ] Prose PDF and table PDF fixtures both pass.
- [ ] Scanned pages detected and disclosed; no OCR claimed.
- [ ] Chunk offsets/bbox stored where useful.

## Loading, error, empty states
- [ ] Upload progress and `processing → ready` reflected truthfully.
- [ ] Failed extraction/embedding surfaces an error and retry.
- [ ] Empty library, empty conversation and refusal states designed.
- [ ] One workspace: upload auto-selects the document, focuses the composer when ready, and never auto-sends.
- [ ] Responsive verified at 360, 390, 834, 1112 and 1440 with no horizontal overflow.
- [ ] Session expiry returns the user to login with a message.

## Integration testing
- [ ] Signup → upload → index → ask → citation works from a fresh clone.
- [ ] Replacement and deletion journeys tested end to end.
- [ ] Two-user isolation test in the suite.
- [ ] Ingestion failure path tested.

## Deployment / startup
- [ ] `npm run dev` starts db, migrations, API, web from clean state.
- [ ] `.env.example` lists every required variable; no values.
- [ ] Missing env var fails with a clear message, not a stack trace.
- [ ] No secrets in tracked files or git history.
- [ ] README run steps verified on a clean checkout.

## Outstanding review queue

| Item | Reviewer | Status | Notes |
|---|---|---|---|
| Requirements baseline | SubQ MAX | done (pre-implementation) | Re-run after T9 |
| Ingestion section | SubQ MAX section-reviewer | done | P1 race found and fixed; regression test `versioning.test.ts` |
| Frontend section | SubQ MAX section-reviewer | done | Replace 30→60, delete, 380px, console, secrets; all pass |
| Hardening | SubQ MAX section-reviewer | done | Real IRS PDF, expiry, CSRF, concurrency, cleanup retry, fresh install |
| Security baseline | SubQ MAX | done (pre-implementation) | Re-run after T11 |
| RAG baseline | SubQ MAX | done (pre-implementation) | Re-run after T7 |
| Lifecycle baseline | SubQ MAX | done (pre-implementation) | Re-run after T10 |
| Integration baseline | SubQ MAX | done (pre-implementation) | Re-run after T13 |
