# GitHub integration: the `mcp__github__*` tool surface

Goal: drive GitHub without losing a write, flooding your context or tripping a
guard. [`issue-tracker.md`](./issue-tracker.md) (issues, specs, triage) and
[`pr-workflow.md`](./pr-workflow.md) (landing a gated PR) own their recipes.

## Bare angle brackets vanish from a rendered title or body

Fence bare `<...>` text in a code block; a single backtick is not enough. A
guard denies it.

## Transient failures

A 503 ("no server currently available") or a 5xx ("credential service
temporarily unavailable") from a tool, a push or `merge-pr.ts` is usually
transient: retry with a short wait, a few times, before calling it a failure.

- If `issue_read` keeps flaking, `search_issues` scoped to the issue number works.
- After a failed push, compare `git ls-remote origin <branch>` with HEAD: a retry
  can print "Everything up-to-date" with a non-zero exit while the remote is
  behind.
- `subscribe_pr_activity` "Unable to verify repository access" is transient:
  poll as in "Polling" below, not with a long `send_later` check-in.
- `merge-pr.ts` "refused: no Human-only paths read from origin/main" after a 5xx
  usually means its `git fetch origin main` failed: retry, and if it persists
  check the rule file exists on origin/main.

## Local CLI vs cloud session: which tool works

Check your tool list (or `ToolSearch`) for `mcp__github__*` before your first
GitHub call. If they are absent, write through `gh api` (REST) with the body
inline (`-f body=...`) or `-F body=@/absolute/path` to a file written in an
earlier Bash call; the body starts with the ADR-0017 header. The provenance
guard refuses anything else: `-f body=@path` (read literally), a file written in
the same command, a `$VAR` path, `--input -`.

| | Local CLI | Cloud session |
|---|---|---|
| GraphQL-backed `gh` subcommands (`gh issue view`, `gh pr list`, …) | yes | no: 403, GraphQL is blocked |
| `gh api` and REST-backed subcommands (`gh run list`) | yes | yes, though `gh auth status` reports a bad token |
| `mcp__github__*` tools | only if configured | if present |
| **Default** | `gh`; MCP for writes if configured | the MCP tools; `gh api` otherwise |

`gh api` also suits bulk reads in scripts, where the MCP list tools overflow. A
`-f` or `-F` field turns `gh api` into a POST: on a read, put the parameters in
the URL's query string. Some cloud sessions lack `gh`; check with `which gh`.
With the MCP tools, map the workflow docs' `gh` recipes like this:

- **Create / edit / label / close an issue** → `issue_write`.
  - Labeling a *PR* also goes through `issue_write` (issues and PRs share one
    number space). Closing or reopening a PR does not (`issue_write` rejects
    `state` / `state_reason` on a PR number): use `update_pull_request`. A PR
    that needs both takes two calls.
  - A label update **replaces** the whole set: pass every label the issue should
    end with.
- **Comment on an issue or PR** → `add_issue_comment`. Never use `issue_write`
  with `method: update` and a `body` for this: it *overwrites the description*
  with no confirmation and no diff (issue #723).
- **Delete an issue comment** → no MCP tool; `gh api -X DELETE
  repos/{owner}/{repo}/issues/comments/{id}`.
- **Read an issue, its comments or sub-issues** → `issue_read`.
- **Read a PR or its diff** → `pull_request_read`.
- **List / search PRs** → `list_pull_requests` / `search_pull_requests`.
- **Link sub-issues** → `sub_issue_write`.

## Write traps

**On a "you already have a pending review" error, stop and ask the user; don't
`delete_pending` and retry.** It can come from `pull_request_review_write` (or
the raw review API) mid-triage. Agent calls run under the human owner's connection
(ADR-0017), so you can't tell your leftover from the maintainer's own
unsubmitted draft, and deleting the wrong one erases the draft for good.

## Overflow and precision traps

Large results overflow your context. Keep them small and read every hit.

- **Prefer a repo-scoped listing to `search_*`.** Search 403s after a few calls
  and the proxy blocks it for scripts. Use `list_issues`, `list_pull_requests` or
  `pnpm exec tsx scripts/github/list-open-issues.ts` and filter locally. If you
  must search, scope it (a quoted identifier), run it alone, retry a 403 once
  after a minute, and give `search_pull_requests` an explicit `owner` and `repo`.
- **Keep list and search results small.** None has `minimal_output`: pass `fields` that omit `body` (a guard
  demands `fields` on search; on `list_issues` also omit `field_values` and
  `labels`), use `perPage` 5-10, and page through open and closed/merged.
- **A search result is not proof.** Matching is fuzzy even for a quoted phrase,
  so read every hit. `total_count: 0` can miss a real hit: before you assert
  "nothing exists," cross-check with a narrow `list_*` scan.
- **`issue_read` / `pull_request_read` bodies are HTML-entity-encoded**
  (`&amp;`, `&#34;`, `&lt;`). Decode before you quote or parse them.
- **Some calls return huge output.** Save it to a file and slice it, or fetch a
  small tail. `actions_list` returns full run objects (~300KB): query by SHA.
  `get_job_logs` can return one enormous line, which `Read`'s offset/limit
  can't slice. `issue_read`'s `get_sub_issues` returns full bodies: for linkage
  or a count, use `list_issues` with `fields` that omit `body`, or read
  `sub_issues_summary.total_count`. `get_comments` on a long thread can return
  ~250KB: use `gh api --paginate repos/{owner}/{repo}/issues/N/comments --jq
  '.[] | .body[:300]'`.

## Script escapes — cheaper than the API

- **Recently merged PRs:** `pnpm exec tsx scripts/git/list-recent-prs.ts [N]`
  (`--diff` adds touched files and first diff lines).
- **Open (or closed) issues:** `pnpm exec tsx scripts/github/list-open-issues.ts [N] [--closed]`
  (default N=50, newest-updated first). It falls back to `curl` with `GH_TOKEN` /
  `GITHUB_TOKEN` when `gh` is missing.
- **An AI comment may claim a triage-label change the issue never got**
  (issue #325): `pnpm exec tsx scripts/github/check-triage-drift.ts [N]` prints
  such mismatches as JSON.

## Polling: gate status is not webhook-delivered

- **Check a PR's gate with `pull_request_read` method `get_check_runs`, not
  `get_status`.** The combined-status API reports `total_count: 0` / pending for
  Actions-based gates, which wrongly suggests the gate has not run.
- **Read a red check's annotations before its log:**
  `gh api repos/{owner}/{repo}/check-runs/{id}/annotations`, filtered to
  `annotation_level: failure`. The REST job-log download 403s in the cloud (its blob redirect is
  blocked); for `get_job_logs`, see "Some calls return huge output" above.
- **CI success is not delivered natively.** A green gate wakes a subscribed
  session only through the comment the gate action posts on green (its
  "doorbell", `.github/actions/gate/action.yml`; none on a fork PR). A new PR
  shows no checks for minutes, so wait for the doorbell. Otherwise poll
  `get_check_runs` at agent-completion checkpoints, or with `send_later` when no
  agent is running. Babysit cadence: recipe step 3 of
  [`pr-workflow.md`](./pr-workflow.md).
- **A conflicted PR gets no check runs.** If none appear, check the merge first
  (`git merge-tree`), not the gate.
- **Re-running an old workflow run does not recompute the merge ref;** it can
  stay red after the fix merged: it re-checks-out that run's original
  `refs/pull/N/merge` snapshot. Only a fresh push or branch update re-checks.
- **This polling advice covers state webhooks don't deliver, like CI, not a
  dispatched Agent-tool subagent.**
- **Polling relies on remote-session MCP and `AskUserQuestion` calls, which can
  fail transiently:** see the "permission stream closed"
  caveat in [`environment-caveats.md`](./environment-caveats.md).

## Resolving deferred tool names

Deferred MCP tools resolve only by **fully-qualified name**
(`mcp__github__list_issues`, not `list_issues`); this is host behaviour.

- `select:` plus a fully-qualified name resolves, comma-separated lists too.
- `select:` plus a bare or misspelled name fails with `No matching deferred
  tools found`.
- ⚠️ Mixing a valid and a bare name in one `select:` **silently partial-succeeds**:
  you get only the valid tool, with no error about the dropped one.
- A bare name as a plain keyword query (no `select:`) resolves by semantic match.
  That is the recovery when a `select:` guess fails; if it comes back empty,
  broaden it into a phrase.
- Calling a tool directly by an unknown name gives `Error: No such tool
  available: <name>`, with no hint to try `ToolSearch`. Don't write off a
  plausible bare name as unsupported: retry it as a keyword query.

**No MCP tool for issue dependencies** (wayfinding *Blocking*): use the `curl`
recipe in [`issue-tracker.md`](./issue-tracker.md)'s **Blocking** bullet (the
proxy answers 415 without its `Content-Type` header). A summary read right after
a write can be stale (issue #1373).

**Known gap:** no GitHub API (REST or GraphQL) attaches a file or image to an issue or comment.
Options: (a) the web UI (needs a human), (b) commit the image and hotlink it,
(c) attach it as a release asset (issue #872).
