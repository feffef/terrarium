---
name: close-session
description: "Invoke when this Claude session is wrapping up — coming to a close, or the work has reached a coherent, honest state (a PR opened, changes committed, a question answered), whether or not anything has merged. The model-facing front door for Session closure: it records the session log via `log-session`. Judge Session closure yourself; invoke early and re-invoke if work continues — logging self-heals, so closing early costs nothing."
---

You've reached **Session closure**. Goal: the Journal holds an honest log of
this session, with its final status.

1. **Check this session against CLAUDE.md and the always-loaded rules** (already
   in context). For each rule or step this session broke or skipped, even if
   you fixed it later, log a Friction naming the rule, its actual or possible
   impact, and what would have made you read it at the time.
2. **When this close sets `completed`, look back once more,** from memory.
   Log as Frictions what the whole session cost: knowledge found too late that
   would have changed your route, and detours (repeated searches, re-reads,
   retries, an expensive tool call, a long way round to a fact). If what you found late was inferred
   rather than read, also record a learning. A proposal reaching well past one
   Friction's fix is an idea (`GLOSSARY.md` → Session, Idea).
3. **Invoke `/log-session`** with an honest `status` (`log-session` defines the
   five values). Never default a stalled or abandoned session to `completed`.
   If a PR-open step (`subscribe_pr_activity`, or this Skill) was rejected, log
   anyway, as `in-review`, and name the skipped step.

**Re-invoke** `/close-session` whenever more work follows (another PR, the
merge). Each log replaces the last.

**You are done only when** the scratch has the **final** status (`completed`
once the PR merged) and, in a later turn, `git fetch origin main` then
`git log origin/main --grep=<this session's id>` shows the `Stop` hook's commit.
A scheduled run has no human to notice a missing log (issue #176).

**If a human had to prompt this closure** after a PR opened or merged, log a
`major` Friction (fixed grade) whose `description` contains
**`HUMAN-PROMPTED-CLOSURE`**.

**Dispatched worktree-isolated impl agents never invoke this Skill**; they would
clobber the orchestrator's log (`log-session.ts --author` refuses from a linked
worktree; `--allow-worktree` for `EnterWorktree`).
