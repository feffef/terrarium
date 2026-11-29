---
name: close-session
description: "Invoke when this Claude session is wrapping up — coming to a close, or the work has reached a coherent, honest state (a PR opened, changes committed, a question answered), whether or not anything has merged. The model-facing front door for Session closure: it records the session log via `log-session`. Judge Session closure yourself; invoke early and re-invoke if work continues — logging self-heals, so closing early costs nothing."
---

You've reached **Session closure**. Goal: the Journal holds an honest log of
this session, with its final status.

1. **Check this session against CLAUDE.md and the always-loaded rules** (already
   in your context; do not reopen the files). For every rule or step in them that
   this session broke or skipped, log a Friction that names the rule, even if you
   fixed it later. Say what impact breaking it had or could have had, and what
   would have made you read it at the time.
2. **Look back once more when this close sets `completed`.** From memory, with
   no transcript read, hunt what the whole session cost: knowledge you found
   too late that would have changed your route, and detours (repeated
   searches, re-reads, retries, an expensive tool call, a long way round to a
   fact). Log each one not yet logged as a Friction, as usual. When what you
   found late was inferred rather than read, also record it as a learning.
   When the session inspires a higher-level proposal, reaching well past any
   one Friction's fix, record it as an idea (`GLOSSARY.md` → Session, Idea).
3. **Invoke `/log-session`** with an honest `status` (`log-session` defines the
   five values). Never default a stalled or abandoned session to `completed`.
   If a PR-open step (`subscribe_pr_activity`, or this Skill) was rejected, log
   anyway, as `in-review`, and name the skipped step.

**Re-invoke** `/close-session` whenever more work follows, such as another PR or
the merge. Each log replaces the last.

**You are done logging only when** the scratch has the **final** status
(`completed` once the PR merged) and `git fetch origin main` then
`git log origin/main --grep=<this session's id>` shows the `Stop` hook's commit
(it fires at end of turn; check in a later turn). A scheduled run has no
human to notice a missing log, so authoring it yourself is the only way one
gets committed (issue #176).

**If a human had to prompt this closure** after a PR opened or merged, log a
`major` Friction (fixed grade) whose `description` contains
**`HUMAN-PROMPTED-CLOSURE`**.

**Dispatched worktree-isolated impl agents never invoke this Skill**; they would
clobber the orchestrator's log (`log-session.ts --author` refuses from a linked
worktree; `--allow-worktree` for `EnterWorktree`).
