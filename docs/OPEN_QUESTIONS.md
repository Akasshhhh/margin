# Open Questions

Prioritized. `BLOCKING` must be answered before the dependent task starts. Recommended defaults are proposed, not approved.

## Q1 · Chat scope — RESOLVED (D-011)

Both modes with a toggle. All documents retrieves across the user's ready documents; This document scopes to one. Optional `documentId` on `/api/chat`.

## Q2 · Deployment URL

**Why:** The brief accepts a deployed URL **or** one command.
**Options:** local one command (D-008) · Fly/Render container · Vercel + separate API host.
**Recommendation:** local only; attempt deployment only if ≥45 minutes remain.
**Blocking:** no.

## Q3 · RLS depth

**Why:** Defense-in-depth vs time.
**Options:** app-level predicates only · RLS on `documents`/`chunks` with `SET LOCAL app.user_id`.
**Recommendation:** app-level now; RLS as T15 if time.
**Blocking:** no.

## Q4 · Upload limits

**Why:** Abuse and cost control vs reviewer convenience.
**Options:** 15 MB / 100 pages (env-configurable) · 50 MB / 500 pages · unlimited.
**Recommendation:** 15 MB / 100 pages, rejected with a clear message.
**Blocking:** no (T4 default).

## Q5 · Version history retention

**Why:** Storage vs auditability.
**Options:** keep all versions, filter by active (D-005) · keep latest 2 · purge previous on activation.
**Recommendation:** keep all; retrieval is gated by the active pointer.
**Blocking:** no.

## Q6 · Demo dataset

**Why:** R15 needs a demo that proves tables, replacement, deletion and injection resistance.
**Options:** user-provided PDFs · synthetic fixtures committed under `fixtures/` (no secrets) · both.
**Recommendation:** both; commit one prose PDF, one table PDF and one adversarial canary.
**Blocking:** no.

## Q7 · Similarity threshold value

**Why:** D-010 requires calibration, not a magic constant.
**Options:** start 0.35 and calibrate · tune per embedding model.
**Recommendation:** `RAG_SIMILARITY_THRESHOLD=0.35` default, calibrated in T7 against 5 positive and 5 negative queries; value recorded in `STATE.md`.
**Blocking:** no (T7).

## Q8 · Answer model configuration

**Why:** `openai/gpt-4.1-mini` is the default; a different model may follow citations more strictly.
**Options:** gpt-4.1-mini · claude-haiku-4.5 · gemini-2.5-flash (not currently listed on OpenRouter).
**Recommendation:** gpt-4.1-mini; switch only if citation adherence fails in T7.
**Blocking:** no.
