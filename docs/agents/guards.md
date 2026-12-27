# The guards

Rules that prose stopped holding are held by hooks. Each guard's rationale,
detection contract and gaps live in **its own script header**; read it before
changing one. This page is the index and the shared conventions.
`scripts/hooks/hook-io.ts` holds the shared plumbing; a guard adds its check
and deny message, and some a registry.

**A guard's deny message is the instruction.** Follow it; don't rephrase the call
until it passes. If it is wrong, say so on the guard's issue (roster below).

## The roster

| Guard | Denies | Rule homed in | Issue |
| --- | --- | --- | --- |
| `deferred-tool-guard.ts` | a deferred tool called with another tool's argument shape, or `TaskCreate` called with a top-level array value. Wired only for `TaskCreate` and `Monitor`, so a wrongly-shaped call to any other tool is not intercepted | the harness (no repo home; the guard holds the rule) | #612, #724 |
| `loop-only-tool-guard.ts` | `ScheduleWakeup` outside a `/loop` session — `stop: true` is exempt in every mode, since a cancel can only remove a pending wakeup | the deny message | #814 |
| `skill-inline-guard.ts` | a `Skill` call naming a Skill this session's `<command-name>` block already delivered inline | the deny message | #999, #1018 |
| `review-call-sha-guard.ts` | a `code-review` `Skill` call whose args hold no 7-40 hex sha, or a 40-hex one that is no commit in the call's `cwd` (the `/code-review` command route is not checked) | the deny message | #3580, #4408 |
| `subagent-background-guard.ts` | a **dispatched subagent** backgrounding a Bash command (`run_in_background: true`, or a bare `&` anywhere in the command), or calling `Monitor` to wait on one. Orchestrators are untouched | `dispatch-subagents` | #694, #964, #995 |
| `workflow-edit-guard.ts` | in a **cloud session** only, a **write** into `.github/workflows/` — an `Edit`/`Write` path there, or a write-shaped `Bash` command. Reads pass, and `.github/actions/gate/action.yml` is untouched: agents may push that one (ADR-0026) | `environment-caveats.md` (the write-refusal rule); ADR-0026 (the `action.yml` carve-out) | #897, #2174 |
| `double-background-guard.ts` | a `Bash` call stacking `run_in_background: true` on a background `&` anywhere in its command, for **any** caller (unlike `subagent-background-guard.ts`, which gates on a subagent) | the deny message | #1208 |
| `gate-edit-guard.ts` | an `Edit`/`Write`/`NotebookEdit` to a non-ignored file in a checkout, or a Bash `git commit`, `add`, `stash`, `checkout` or `reset`, while a `pnpm gate:scoped` run holds that checkout's run lock (gate.ts `stepAbort` aborts on the change). Other Bash (read-only git, scripted file writes) passes | the deny message | #3046, #3233 |
| `github-provenance-guard.ts` | a GitHub body (MCP, or a Bash `gh api`/`curl` write), or an MCP-API commit, missing this session's provenance in the shape its surface prescribes; also an MCP title or body carrying a bare `<...>` span GitHub silently strips | ADR-0017 (provenance); `github-integration.md` (bare `<...>`); the deny message is the agent-facing home | #886, #1900 |
| `github-search-fields-guard.ts` | `search_issues` or `search_pull_requests` called with `fields` missing or empty | the deny message | #1860 |
| `create-session-repo-guard.ts` | a `create_session` call whose `source_url` is missing or blank: the new session has no repository checked out, so no repo Skills or files | the deny message | #3190 |
| `dispatch-read-guard.ts` | a **main-session** `Agent`, `Workflow` or `SendMessage` call before the transcript shows the `dispatch-subagents` Skill invoked or its `SKILL.md` read; also an `Agent` prompt or `SendMessage` message holding an unfilled `@@NAME@@`, `{UPPER_CASE}` or `NAME_PLACEHOLDER` placeholder (a `Workflow` script is not inspected) | CLAUDE.md (the `dispatch-subagents` trigger); its script header (the placeholder denial) | #2543, #2996, #3227 |
| `tenant-glossary-guard.ts` | an `Edit` or `Write` under `layers/<tenant>/` before the transcript shows that Tenant's `GLOSSARY.md` read in full (a `Read` without offset or limit, or a recognised shell read); the glossary itself is exempt, and it fails open on a missing transcript or glossary | `.claude/rules/tenant-glossary.md`; its script header | #3234 |
| `harness-tag-stop.ts` | blocks the stop once when this turn's main-agent text holds a `<task-notification>` or `<agent-message` tag, which only the harness delivers | its script header | #2499, #2503 |
| `merge-close-stop.ts` | blocks the stop once when this session merged a PR (one the owner merged counts) and `close-session` has not run since; also when `close-session` or `log-session.ts --author` ran but no `.session-logs/pending.scratch.json` exists | its script header | #2913, #3714, #3728 |
| `pr-subscribe-stop.ts` | blocks the stop once when this session opened a PR (`create_pull_request`, or a `gh api` POST to `pulls`; a call whose result errored doesn't count) and never called `subscribe_pr_activity` | its script header | #2961 |
| `stale-push-hint.ts` | nothing: a hint, not a guard. After a `git push` rejected as "stale info" it adds the fix to the result | its script header | #1610 |
| `skill-rules-hint.ts` | nothing: a hint, not a guard. When a Skill runs (Skill tool or slash command) it adds the rules whose `paths` name the Skill's directory | its script header | PR #1741 |
| `bash-rules-hint.ts` | nothing: a hint, not a guard. After a piped, chained or multi-file Bash read it adds the rules whose `paths` match the files read | its script header | #1764 |
| `read-first-hint.ts` | nothing: a hint, not a guard. At a session's first call of a kind CLAUDE.md or the UI rule binds to a doc (git, GitHub, issue write, screenshot) it points to that doc, once per doc. After a successful PR create in the main session (`mcp__github__create_pull_request`, or a `gh api` POST to `pulls`) it says to invoke `close-session`, unless that was invoked after the PR call; likewise after a successful `merge-pr.ts` run | its script header | #1754, #1859, #2209, #2772 |
| `adr-read-hint.ts` | nothing: a hint, not a guard. After an `Edit`, a `Write` or a Bash `git commit` it points to each ADR whose rule `paths` match a file written, or that the change names, unless this agent already read it in full | its script header | #2286, #2433 |
| `rule-load-ledger.ts` | nothing: an `InstructionsLoaded` recorder. Appends each path-scoped rule load, its trigger file and agent to `.session-logs/rule-loads/`, which the session log's `ruleUse` reads | its script header; `scripts/session/rule-use.ts` | #3009 |
| `network-start.ts` | nothing: a `SessionStart` hint. Probes the hosts in `PROBED_HOSTS` through the proxy and prints which are readable or blocked; prints nothing without `HTTPS_PROXY` | its script header; `environment-caveats.md` (what blocked means) | #2959 |
| `unshallow-on-start.ts` | nothing: a `SessionStart` hook, not a guard. Unshallows the clone and sets `origin/HEAD` when unset; a failure is swallowed | its script header; `git-conventions.md` | #772, #930 |
| the `exec </dev/null` `SessionStart` hook (inline in `.claude/settings.json`) | nothing: not a guard. It gives every Bash call `/dev/null` as stdin | `.claude/settings.json` | #4378 |

`.claude/settings.json` holds each guard's hook event and matcher.

## Conventions every guard follows

- **A crash** in a hint, recorder, SessionStart hook, `deferred-tool-guard`,
  `harness-tag-stop`, `merge-close-stop`, `pr-subscribe-stop` or
  `tenant-glossary-guard` lets the action go ahead (bare `|| true`). Any other
  guard that crashes, can't read its payload, can't start or times out blocks it
  (`"onFailure": "block"`, #2073; needs Claude Code v2.1.295+, older CLIs let the
  call go ahead).
- **Run tsx as `node_modules/.bin/tsx`,** never `pnpm exec tsx`, in hook commands
  and `.sh` pre-filters (`pnpm exec` adds about a second per call).
- **Matcher-scoped, never `"*"`:** each `tsx` start (~0.3s) would hit every call.
  The `Bash`, `Edit` and `Write` guards add an `sh` pre-filter (not
  `gate-edit-guard.ts`).
- **Pure core, `--dry-run`, and a unit test** in `tests/unit/<guard>.spec.ts`.
  Run the `--dry-run` in a script's `Usage:` header to exercise a branch by hand.
- **Human-only to merge** (ADR-0004): unit tests can't observe live interception.
- **No unattended or scheduled session changes a guard** or `.claude/settings.json`
  hook wiring: the edit raises a permission prompt nobody is present to grant. A
  routine that finds such a fix files a `needs-triage` issue and stops; an
  attended session builds it. An issue with a settled design is still
  `ready-for-agent`.
- **Tests assert the property, not hand-picked substrings:** cover multi-line and
  adversarial inputs (a negated-class regex can match across newlines), and
  live-probe the real deny path once.
- **A hint that splits a shell command uses `commandWords`**
  (`scripts/session/shell-reads.ts`).

## Extending one

Where a guard has a registry — an exported array at the top of its script
(e.g. `FOREIGN_SIGNATURES`, `LOOP_ONLY_TOOLS`, `GITHUB_PROVENANCE_TOOLS`,
`BASH_WRITE_SHAPES`) — add a row to it, and add the tool to that guard's
`PreToolUse` matcher in `.claude/settings.json`. There, a newly observed
confusion is a data row, never a logic change. Add the case to
`tests/unit/<guard>.spec.ts` too.

## Probed live, and still unknown

- Hooks fire in the cloud environment, including for a dispatched subagent's
  calls. Unlike `permissions.allow` (`environment-caveats.md`), an untrusted
  workspace doesn't drop them.
- A subagent's payload carries `agent_id`/`agent_type`; a main session's carries
  neither. Its env and `transcript_path` are the parent's, so that pair is the
  only signal separating the two.
- **Unknown:** whether `PreToolUse` fires before the harness rejects a
  schema-invalid deferred-tool call (`InputValidationError`). `Bash` interception
  (#946) says nothing about it.

## Known gaps

Each guard's header lists its own. One applies to all:

- A textual pre-filter lets the action go ahead if the harness renames or
  re-serializes a payload key.
