---
description: Capture real engineering state into STATE.md before ending or switching models
agent: build
---

Update `STATE.md` from evidence, not memory. Do not change application code.

1. Run `git status --short` and `git diff --stat` (if git exists) and note the changed files.
2. Run the task's verification command if it is cheap (`npm run verify` or the narrowest test). Record the actual result.
3. For each task with new evidence: set status, owner, files changed, commands run, result, and blockers.
4. Record new decisions in `docs/DECISIONS.md` **only** if the user approved them in this conversation.
5. Record new unresolved choices in `docs/OPEN_QUESTIONS.md`.
6. Update: overall progress, current focus, exact next task, next verification command, recent files.
7. Append anything that changed about limitations, bugs or risks.

Keep the result factual and short. Finish by stating the exact next task and its verification command.

$ARGUMENTS
