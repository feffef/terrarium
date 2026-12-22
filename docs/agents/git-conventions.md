# Git conventions

How to use git here without losing work or drawing a wrong conclusion from
history. Local git only; [`github-integration.md`](./github-integration.md)
covers the `mcp__github__*` tools.

## Fetch before you trust history

The pre-cloned `origin/main` is often stale and can inflate a diff to 100+
unrelated files. Before any since-last-merge diff or review, run
`git fetch origin main` and anchor on `git merge-base origin/main HEAD` or the
commit under review.

- Scope `git log -S<string>` to `origin/main`, never `--all`. Divergent branch
  histories can make an old file look newly created.
- Session logs land on `main` mid-session (ADR-0009), so `origin/main` moves
  under you. Diff with `origin/main...HEAD` (three dots), and squash with
  `git reset --soft "$(git merge-base origin/main HEAD)"`, never onto
  `origin/main` itself: that commit would delete the logs `main` gained. Check
  the merge-base is not empty first: empty means the checkout is an unrelated
  root, and the reset would destroy real history.
- In a long session, re-fetch and rebase periodically, especially before
  landing a PR on a doc or list other sessions edit. Before starting work a
  Trusted user just directed, fetch that branch and read its latest commits:
  another session may have pushed it already.
- Read a file from main with `git show origin/main:<path>`. Never
  `git checkout <ref> -- <path>` (stages it) or `git checkout origin/main`
  (detaches HEAD).
- `.claude/skills/<name>` is a symlink, so `git show <ref>:.claude/skills/<name>/SKILL.md`
  fails; use the `.agents/skills/<name>` path.

A clean merge is not proof of correctness. Git flags only overlapping lines, so
a rename on one side can leave a stale reference on the other. On any file both
branches restructured, read both sides in full.

## If a checkout is still shallow

`scripts/hooks/unshallow-on-start.ts` unshallows at session start (issue #772), so a
shallow checkout means its fetch failed. A shallow `merge-base` can under-report
a diff. Run `git fetch --unshallow` before trusting any history; if that fails,
refuse to answer from the truncated graph.

## File lists that feed a decision need `--no-renames`

`git diff --name-only` shows only a rename's new path, so a path classifier
misses the old one (#1443). `--no-renames` lists the delete and the add. The
GitHub PR-files API has the same gap: read `previous_filename` too.

- `git show <merge> -- <path>` prints nothing for a clean merge commit; use
  `git diff <merge>^1 <merge> -- <path>`.

## Commit hygiene

- A commit message containing backticks or `$(...)` goes through
  `git commit -F <file>` (or a quoted heredoc), never `-m`: the shell would run
  the span as a command.
- Check the ADR-0017 trailer landed: `.githooks/commit-msg` adds it but
  silently no-ops when the main checkout has no `node_modules` or `node` is off
  PATH.
- A commit titled as a session-log commit holds only the session log. Title any
  other commit for its work.
- Never patch a commit body with `git commit-tree` or other history rewriting;
  it can re-parent the chain and drop commits. Fix an unpushed tip commit only,
  with `git commit --amend -F <file>`; the auto-mode classifier denies amending
  or force-pushing a pushed one, so add a follow-up commit.

## Keep git apart from steps that can fail

A failed step must never let a later git command run on the wrong state. So:

- Run each state-changing git command (add, commit, amend, branch create or
  rename, push) in its own Bash call, then check it landed (`git log -1
  --oneline`, `git rev-parse --verify <branch>`) before the next. `git add` of an
  ignored path (prefer `git add -A` or `-u`) and a commit given both `-m` and
  `-F` fail silently.
- Never chain one with a gate or test run, foreground or backgrounded: read that
  run's own exit status (not `tail`'s) in a separate step first.

## Before a destructive command

- Before `git reset --hard` or anything that discards uncommitted work, run
  `git status` and stash or commit what it shows.
- To clear a stale index (a worktree moved the branch), the classifier denies
  `git reset --hard HEAD`; use `git restore --staged .` then `git restore .`
  (untracked files stay).
- After `git stash pop` on staged `git mv` renames, run `git add -A`; each
  rename comes back as a staged add plus an unstaged delete.
- Never send a state-changing git command's output to `/dev/null`. A silenced
  `git stash pop` once failed, and a later comparison tested the base tree.
  Check the exit code and stderr.

## When the Stop hook flags unpushed or inherited commits

Push your own commits to your session's branch whenever the hook asks: a push
opens no PR (ADR-0003). Fix or rewrite only commits this session made.
`git log origin/main..HEAD` lists the candidates; a commit outside it is public
history, so never rebase it (for example via the hook's suggested
`--reset-author`). In a working copy shared with other sessions the list also
holds theirs. `--reset-author` may fail to sign: see the signing-key caveat in
[`environment-caveats.md`](./environment-caveats.md).

If the list is empty but the hook still reports unpushed commits, the hook counts
against your branch on `origin`, not `origin/main`: run `git push origin HEAD`
(never `main`, never forced). No work of yours goes out and no PR follows.

## After a branch's PR has merged

A branch restarted after the merge, or a session branch reset onto `main` that
fast-forwards the remote branch (`git merge-base --is-ancestor`), is fine to push
plainly, without `--force-with-lease`. To reuse a merged session branch, check it
out and `git merge --ff-only origin/main` (only when its tip is already in
`main`). The Stop hook may then flag the merged history as unpushed: push as
above.
