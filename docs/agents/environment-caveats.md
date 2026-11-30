# Environment caveats

Limits of this remote environment, not repo bugs; don't re-diagnose them as new.
Incident detail lives in the cited issue.

- **Don't add a `Claude_Code_Remote` `permissions.allow` entry; it does
  nothing in our cloud sessions.** A multi-repository cloud session reads only
  `enabledPlugins` and `extraKnownMarketplaces` from `.claude/settings.json`
  ([settings](https://code.claude.com/docs/en/settings)), and an untrusted
  workspace drops `permissions.allow` before matching any rule
  ([permissions](https://code.claude.com/docs/en/permissions#project-allow-rules-and-workspace-trust)).
  `mcp__github__*` stays silent through a separate auto-approve path. (issue #288)
- **The agent proxy blocks some hosts, and the set varies by environment.**
  Trust the SessionStart "Network reach" line and don't retry a blocked host
  (`github.com/user-attachments` is blocked too but not probed). For GitHub docs
  read `raw.githubusercontent.com/github/docs/...` (issue #888); otherwise ask
  the owner to paste the content. You may suggest the Unrestricted environment
  for the session or Routine; never switch yourself.
- **`~/.ssh/commit_signing_key.pub` can be empty here,** so `git commit -S` and
  the Stop hook's `--reset-author` remedy can silently fail to sign.
- **A Stop hook cannot invoke a Skill.** Invoke it yourself next turn.
  (session_013zxzeSy38XR1wPjCGFUExY)
- **Session-only state can vanish across a resume, with no error:** a `/loop` or
  `CronCreate` job, a backgrounded `Agent` subagent, a scratchpad file. After a
  resume, check each is still registered, alive or intact. (issues #571, #794, #891)
- **A background task can send "completed" before its work ends.** Check the log
  for the real end. (session_01BjA9rHbNdMX5KiK49Cee99)
- **Any `mcp__claude-code-remote__*` call (`mcp__Claude_Code_Remote__*` in some
  sessions) and `AskUserQuestion` can fail once with "permission stream
  closed".** Retry once only. If that fails: for `AskUserQuestion`, take the
  safer default option and say so in the output; for `send_later`, use
  `create_trigger` with `run_once_at`. A "user sent a message instead" result is
  not a failure: the text arrives next turn, so don't re-ask. (issues #145, #229, #359)
- **A session you `send_message` may have no `send_message` of its own to answer
  with.** A web-started session can reply by message; a scheduled Routine's
  session cannot. A message to an idle or disconnected session wakes it and costs
  a turn. Ask for the answer in the session's **final reply** (say "read-only,
  answer in your final reply") and read it from the newest result event, as
  `inspect-session` step 2 says. `get_session`'s `turn_handoff.tools` is
  unreliable here; check the session's own events.
- **A fired self-bind Routine's output may not show as a turn.** Check
  `last_run.fired_at` via `list_triggers` before deciding it didn't fire. (issue #834)
- **A cloud session cannot write `.github/workflows/*`:** its token lacks the
  `workflow` OAuth scope, and `workflow-edit-guard` ([guards](./guards.md)) denies
  the write. A rejected push strands every commit in it. To recover on a branch
  you created, drop the workflow commit rather than revert it (the check reads
  every commit): `git rebase --onto <sha>^ <sha>`, or for the tip
  `git reset --soft HEAD~1`, `git reset -- <path>`, then re-commit without it.
  Put the edit in `docs/proposals/` ([README](../proposals/README.md)).
  (issues #659, #897, #1955, #2174)
- **The agent proxy denies writes to repository-settings endpoints and any path
  not scoped to the repo** (403 on `POST repos/{owner}/{repo}/rulesets`, `apps/...`,
  `/app/...`). Put a ruleset or other settings change in `docs/proposals/` for a
  human. (issue #1689)
- **A failure only in your local typecheck or build is usually stale install
  state, not a repo bug.** Before saying "X is broken on main", reset the *full*
  install state as CI does (`rm -rf node_modules .nuxt && pnpm install
  --frozen-lockfile`); `git stash` or `rm -rf .nuxt && nuxt prepare` alone leaves
  `node_modules`. (issues #923, #928, #940)
- **The worktree-isolation guard can wrongly block an ordinary command.** Only
  `$VAR` expansion in a git command was reproducibly refused (probed 2026-10-31).
  If blocked, run one git command per call with literal paths. (issues #1180, #1499, #2612)
- **A scheduled or autonomous session can find `mcp__github__*` unauthenticated
  with no `gh` CLI fallback.** Push the branch as usual, then log
  `status: blocked` and say so in `outcome` and `summary` (for example "branch
  pushed, PR NOT opened — no GitHub write access this run"). (issue #982)
- **In an unattended run, a dispatched subagent's tool call that needs human
  approval blocks forever, and the orchestrator gets no signal.** Treat long
  subagent silence as possibly stuck, not slow. (issue #1215; [guards](./guards.md)
  has the hook probe and the rule against dispatching an unattended session to
  change a guard.)
- **The harness's instruction-shaped-content scanner can false-positive on benign
  text** that mentions "settings.json", such as a subagent's report on hook
  wiring. If the flagged result is benign discussion, treat it as this quirk. (sessions session_0174Bf4itHjWjJ3yMKmRd1KM,
  session_019QghEUG36tGWuhPUdM4t5Q)
- **The container's git (2.43) differs from CI's (~2.55),** so a git-based test
  fixture can pass here and fail in CI. Set the precondition yourself (for
  example, delete the ref); `origin/HEAD` was unset locally but not in CI. (commit 2b85df96)
- **A cloud session's `CLAUDE_CODE_REMOTE_SESSION_ID` is `cse_<id>`, but
  claude.ai/code opens it at `session_<id>`.** Swap the prefix before you link
  the session or write its ADR-0017 header; `normalizeRemoteSessionId` in
  `scripts/session/transcript-trace.ts` does it. A local CLI session has no
  claude.ai/code link; its id is the transcript's raw UUID. (issue #387)
- **A headless `claude -p` probe inherits the parent's session id and writes its
  tool calls into the parent transcript.** Run it with
  `env -u CLAUDE_CODE_SESSION_ID -u CLAUDE_CODE_REMOTE_SESSION_ID`, and send
  stderr to `/dev/null` when parsing `--output-format json`.
- **A stale `TMPDIR` makes every guard crash.** A resumed terminal can keep
  `TMPDIR` pointing at another user's folder, so every `tsx` guard exits with
  EACCES and its `"onFailure": "block"` blocks nearly every call. Not a repo
  bug: ask the owner to restart Claude Code from a shell with a fresh `TMPDIR`. (session 92148909)
- **`ssh` from a sandboxed local Bash can hang** (local sandbox only).
- **Text you write before an `AskUserQuestion` call may be hidden by its
  dialog:** put any example content inside the questions.
