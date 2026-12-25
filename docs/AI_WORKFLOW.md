# AI Workflow

No secrets here. Keys live in OpenCode's credential store and in untracked env files.

## Working context and one caught AI error

The repository keeps its working context rather than a prompt dump: `AGENTS.md` (how agents work, security invariants, status protocol), `STATE.md` (task ledger with evidence), and `docs/` (architecture notes, decision log, quality checklist). `.opencode/agents/` holds implementation agents plus read-only reviewers for requirements, security, retrieval, document lifecycle and integration.

A repository-audit agent claimed the OpenCode config key `providers` should be singular and that the configured provider had no endpoint or auth. Both were false. Checking the published schema was not enough to settle it, so a real request was run through a local logging proxy: the captured body carried `"reasoning":{"effort":"max"}` and the model answered. The finding was discarded. The rule that came out of it: a subagent claim is a hypothesis until a command or a captured request confirms it.

## Models

| Role | Model | Why |
|---|---|---|
| Coordinator / integrator | `opencode-go/deepseek-v4.1-flash` | Default for build, plan, debugging, tests, refactors |
| Implementation (backend, frontend) | `opencode-go/deepseek-v4.1-flash` | Same model; separate agents only to scope context |
| Independent review | `subq/subq-savant-1.4#max` | MAX reasoning, read-only, 4M context |
| Titles, summaries, quick exploration | `subq/savant-low#low` | Low effort, 3000-token output cap |
| Emergency escalation | `opencode-go/deepseek-v4-pro` | Manual only; never a default |
| Manual fallback | OpenRouter | Only when the user asks; no automatic switching |

## Agents

| Agent | Mode | Use |
|---|---|---|
| `build` | primary | Integration owner and default worker |
| `plan` | primary | Architecture and task breakdown |
| `backend` | all | Express routes, storage, ingestion |
| `frontend` | all | Next.js pages and components |
| `requirements-reviewer` | subagent | Brief traceability, grading risks |
| `security-reviewer` | subagent | Auth, isolation, deletion, leakage |
| `rag-reviewer` | subagent | Retrieval, citations, refusal, injection |
| `document-lifecycle-reviewer` | subagent | Extraction, tables, versioning, deletion |
| `integration-reviewer` | subagent | End-to-end journeys, startup, acceptance |
| `quick-worker` | subagent | Cheap file discovery and doc summaries |
| `section-reviewer` | subagent | Per-milestone SubQ MAX review: runs the section end to end, records findings, delegates fixes |
| `bug-fixer` | subagent | Fixes only the reviewer's numbered findings, verifies, reports the diff |

Reviewers deny `edit`, `shell`, `subagent`, `webfetch`; they cannot modify the repo.

## Skills

| Skill | When | Notes |
|---|---|---|
| `frontend-design` | Before designing the visual direction | Palette, type, layout guidance; read-only |
| `impeccable` | `shape` before UI, `critique`/`audit`/`polish` after | Heavy: load only the reference for the invoked command. Needs a running dev server for browser checks |

Load a skill with `@skill-id` or the `skill` tool. Do not reload the whole impeccable reference set.

## MCP servers

| Server | Use | Constraint |
|---|---|---|
| `context7` | Current Next.js/Tailwind/pgvector/OpenRouter APIs before writing code | Read-only, external docs |
| `shadcn` | Real registry components after `shadcn init` | Writes files; requires Tailwind project |
| `browse` | Verify UI in a real browser, console errors, screenshots | Needs a running URL; read + external actions |

Do not use `shadcn` before T1/T8 scaffold; it has nothing to read.

## Parallel ownership

| Lane | Owns | Must not touch |
|---|---|---|
| Integrator (`build`) | migrations, `server/src/app.ts`, `server/src/index.ts`, `shared/types.ts`, root scripts | feature internals |
| Backend A | `server/src/routes/auth*`, `server/src/routes/documents*`, `server/src/auth.ts`, `server/src/storage.ts` | ingest, rag, schema |
| Backend B | `server/src/ingest/*`, `server/src/rag/*`, `server/src/db.ts` query helpers | routes, schema, entry point |
| Frontend A | `web/src/app/(auth)/*`, `web/src/components/ui/*` | app pages, API |
| Frontend B | `web/src/app/(app)/*`, `web/src/lib/api.ts` | auth pages, API |

Freeze before fan-out: schema (T2), `shared/types.ts`, route table. Only the integrator edits those.

## Parallel procedure

1. Integrator writes the contract and a failing smoke test.
2. Assign non-overlapping task IDs from `STATE.md`.
3. Each lane returns: files changed, commands run, results, risks, next step.
4. Integrator inspects diffs, resolves overlaps, runs typecheck + tests + smoke.
5. Reviewers audit at milestones: after T7 (RAG), T11 (security/lifecycle), T13 (integration/requirements).
6. Update `STATE.md`; any new choice goes to `OPEN_QUESTIONS.md` until approved.

## Review procedure

- When a section finishes, launch `section-reviewer` with the target files, requirement IDs and the exact end-to-end command.
- The reviewer runs tests and checks stored state; it reports findings with evidence and fix targets.
- If there are actionable findings, the reviewer invokes `bug-fixer` with the numbered list. The fixer edits only those targets and re-runs the named verification.
- The integrator inspects the fixer's diff, re-runs the full suite and smoke test, and records the outcome in `STATE.md`.
- Reviewers never edit code; the fixer never refactors outside the findings.
- Do not run the same reviewer twice on the same milestone.

## Cross-cutting review

- Launch the wider reviewers (requirements, security, RAG, lifecycle, integration) with a narrow target and the requirement IDs to check.
- Findings must carry severity, evidence (file:line or path), and a fix.

## Model switching and handoff

- Switching models is safe: all state lives in `AGENTS.md`, `STATE.md` and `docs/`.
- Run `/handoff` before switching. It updates `STATE.md` with grounded facts (git status/diff, commands, tests), not a narrative.
- A new model must be able to continue from `AGENTS.md` + `STATE.md` alone.

## Cost notes

- SubQ Savant is free on the current account; MAX reviews do not consume the $15 balance.
- OpenCode Go covers DeepSeek Flash; OpenRouter usage is metered (~$0.003 per 100-page PDF ingested, ~$0.001 per answered turn).
