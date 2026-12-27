# GitHub integration

Goal: drive GitHub without losing a write, flooding your context or tripping a
guard. [`issue-tracker.md`](./issue-tracker.md) (issues, specs, triage) and
[`pr-workflow.md`](./pr-workflow.md) (landing a gated PR) own their recipes.

## Which tool works

In a cloud session use `gh api` (REST): GraphQL-backed `gh` subcommands
(`gh issue view`, `gh pr list`, …) 403. REST-backed ones (`gh run list`) work,
though `gh auth status` reports a bad token. Some cloud sessions lack `gh`
(`which gh`): `curl` `api.github.com` there. A local CLI writes through its
GitHub MCP server's tools if it has one, else `gh api`: the provenance guard
can't see `gh issue` or `gh pr` (ADR-0017). It may read with `gh`.

Pass a body inline (`-f body=...`) or as `-F body=@/absolute/path` to a file
written in an earlier Bash call; it starts with the ADR-0017 header. The
provenance guard refuses anything else: `-f body=@path` (read literally), a file
written in the same command, a `$VAR` path, `--input -`. A `-f` or `-F` field
turns `gh api` into a POST: on a read, put the parameters in the URL's query
string.

## Bare angle brackets vanish from a rendered title or body

Fence bare `<...>` text in a code block; a single backtick is not enough.

## Transient failures

A 503 ("no server currently available") or other 5xx ("credential service
temporarily unavailable") from a tool, a push or `merge-pr.ts` is usually
transient: retry a few times with a short wait before calling it a failure.

- After a failed push, compare `git ls-remote origin <branch>` with HEAD: a retry
  can print "Everything up-to-date" with a non-zero exit while the remote is
  behind.
- `subscribe_pr_activity` "Unable to verify repository access" is transient:
  poll as in "Polling" below, not with a long `send_later` check-in.
- `merge-pr.ts` "refused: no Human-only paths read from origin/main" usually
  means its `git fetch origin main` failed: retry, and if it persists check the
  rule file exists on origin/main.

## Write traps

- **A `labels` field on an issue `PATCH` replaces the whole set:** pass every
  label the issue should end with.
- **A `body` on an issue `PATCH` overwrites the description** with no diff: to
  comment, `POST` to `.../issues/{n}/comments` (issue #723).
- **A dependency summary read right after a write can be stale** (issue #1373).
- **On a "you already have a pending review" error, stop and ask the user; don't
  delete the pending review and retry.** Agent calls run under the human owner's
  connection (ADR-0017), so you can't tell your leftover from the maintainer's
  own unsubmitted draft, and deleting the wrong one erases it for good.

**Known gap:** no GitHub API attaches a file or image to an issue or comment.
Options: (a) the web UI (needs a human), (b) commit the image and hotlink it,
(c) attach it as a release asset (issue #872).

## Overflow and precision traps

Large results overflow your context. Keep them small and read every hit.

- **Prefer a repo-scoped listing to search.** Search 403s after a few calls. List
  and filter locally. If you must search, scope it (a quoted identifier), run it
  alone and retry a 403 once after a minute.
- **Select fields with `--jq`,** leaving out `body` in lists.
- **A search result is not proof.** Matching is fuzzy even for a quoted phrase,
  and `total_count: 0` can miss a real hit. Before you assert "nothing exists,"
  cross-check with a narrow listing.
- **Cut long text.** For a long thread use `gh api --paginate
  repos/{owner}/{repo}/issues/N/comments --jq '.[] | .body[:300]'`; for a
  sub-issue count read `sub_issues_summary.total_count`.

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

- **Check a PR's gate with `.../commits/{sha}/check-runs`, not
  `.../status`:** the combined-status API reports pending for Actions-based
  gates.
- **Read a red check's annotations before its log:**
  `gh api repos/{owner}/{repo}/check-runs/{id}/annotations`, filtered to
  `annotation_level: failure`. The REST job-log download 403s in the cloud.
- **CI success is not delivered natively.** A green gate wakes a subscribed
  session only through the comment the gate action posts on green (its
  "doorbell", `.github/actions/gate/action.yml`; none on a fork PR). A new PR
  shows no checks for minutes, so wait for the doorbell. Otherwise poll the
  check runs at agent-completion checkpoints, or with `send_later` when no
  agent is running. Babysit cadence: recipe step 3 of
  [`pr-workflow.md`](./pr-workflow.md).
- **A conflicted PR gets no check runs.** If none appear, check the merge first
  (`git merge-tree`), not the gate.
- **Re-running an old workflow run does not recompute the merge ref;** it can
  stay red after the fix merged. Only a fresh push or branch update re-checks.
- **This polling advice covers state webhooks don't deliver, like CI, not a
  dispatched Agent-tool subagent.**
- **Polling relies on remote-session MCP and `AskUserQuestion` calls, which can
  fail transiently:** see the "permission stream closed"
  caveat in [`environment-caveats.md`](./environment-caveats.md).
