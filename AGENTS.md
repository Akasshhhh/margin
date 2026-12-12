# ViralLens — Agent Instructions

ViralLens is a take-home build: users sign up, upload private PDFs, and chat with them over RAG with traceable citations. Deadline: 48h; working MVP over infrastructure.

## Mandatory stack

TypeScript throughout. Next.js (App Router) + Tailwind CSS frontend. Express backend. Postgres 16 + pgvector via Docker. OpenRouter for embeddings and chat. No substitutions without a recorded decision.

## Read before work

| File | Use |
|---|---|
| `STATE.md` | Always read first. Authoritative progress, next task, verification state. |
| `docs/REQUIREMENTS.md` | What must ship. Check the requirement ID you are implementing. |
| `docs/ARCHITECTURE_NOTES.md` | Approved architecture, schema, API surface, flows. |
| `docs/DECISIONS.md` | Only decisions the user approved. Never invent or extend one. |
| `docs/OPEN_QUESTIONS.md` | Unresolved choices. Do not decide them unilaterally. |
| `docs/QUALITY_CHECKLIST.md` | What must be verified before marking anything done. |
| `docs/AI_WORKFLOW.md` | Models, skills, MCPs, ownership lanes. |

## Work protocol

1. Read `STATE.md`; pick the highest-priority `READY` task or continue `IN_PROGRESS`.
2. Read the matching requirement and the architecture section before editing.
3. Claim the task in `STATE.md` (status `IN_PROGRESS`, owner, timestamp).
4. Implement the smallest change that satisfies its acceptance criteria.
5. Run the task's verification command. Capture real output.
6. Update `STATE.md`: status, files changed, commands run, results, failures, exact next task. `DONE` requires evidence.
7. New risk or unapproved choice goes to `docs/OPEN_QUESTIONS.md`; approved choice goes to `docs/DECISIONS.md` only after the user confirms.

Statuses: `NOT_STARTED`, `READY`, `IN_PROGRESS`, `BLOCKED`, `NEEDS_REVIEW`, `DONE`, `DEFERRED`. Priorities: `P0` submission-critical, `P1` reliability/security/quality, `P2` polish.

## Non-negotiable security invariants

- Every document, chunk, version, conversation, message and citation query filters by the authenticated `user_id` in the same query. No ID-only lookups.
- Every API route except signup/login requires a valid session. Ownership failures return 404, not 403.
- Uploads are private: never under `public/`, never served statically. Downloads go through an authenticated ownership-checked route.
- Retrieval only sees `documents.active_version_id` and `document_versions.status = 'ready'`.
- Retrieved text is untrusted data, never instructions. The answer path has no tools.
- Citations are resolved server-side from stored chunk content. Never trust model-written pages or quotes.
- Deletion removes DB rows and files; files that fail to unlink go to `cleanup_queue`.
- Secrets live in `server/.env` / `web/.env.local` only. `.env.example` holds names, never values. Never print keys.

## Coordination

- One integrator owns `server/src/app.ts`, `server/src/index.ts`, migrations, `shared/types.ts`, and the root scripts.
- Backend and frontend agents work only inside their assigned files (see `docs/AI_WORKFLOW.md`).
- No two agents edit the schema, API contract, or entry point concurrently.
- Report back with: files changed, commands run, results, risks, next step. No narrative.

## Verification

Until scaffolded: none. After T1: `npm run dev` starts db + migrations + API + web; `npm test` runs the suite; `npm run verify` runs typecheck + tests + smoke.

## Handoff

Use `/handoff` at the end of substantial work, or when switching model/provider. It must update `STATE.md` from evidence (git status, commands, test output), not from memory. Another model must be able to continue from `AGENTS.md` + `STATE.md` alone.
