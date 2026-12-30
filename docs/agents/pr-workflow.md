# Landing a gated PR

Who merges, and what needs a human merge: ADR-0004, with
`.claude/rules/adr-0004-human-merge.md` for the paths. What a scheduled run may
change: its Skill (ADR-0003). A Skill's SKILL.md may hold more for a human than
ADR-0004 does. Dependabot PRs go through `dependabot-sweep`. `main`'s
branch-protection state:
`docs/research/github-branch-protection-vs-autonomous-log-commits.md` (issue #348).
GitHub calls (tools, retries, polling, overflow traps):
[`github-integration.md`](./github-integration.md).

## Review before opening the PR

Push early; a push opens nothing. Open the PR only once the head you push has
been reviewed and `pnpm gate:scoped` passed on it, in this order. Exempt: a
session-log commit, and a Skill whose own steps review the diff before the PR
(`midden-catalogue` §4).

1. Name the test or gate step that fails if this change regresses. If none
   would, add a test, or the PR needs a human merge (ADR-0004).
2. Check no PR exists for the branch, then commit and push (a subagent's
   branch: `dispatch-subagents` §3). If the branch needs `origin/main`, merge it
   before you push: a merge after the review voids its `Reviewed:` line (#3878).
3. Review the commit: run `pnpm exec tsx scripts/github/verdict-line.ts --review-call`
   and make the [`code-review`](../../.agents/skills/code-review/SKILL.md) call
   it prints, in the checkout that holds the commit (`merge-pr.ts` looks for its
   sha in your transcript, recipe step 5). A simple change gets your own read of
   its full diff instead.
4. Fix the findings, push, and review each fix as in step 3; for a fix that isn't
   simple, put your last reviewed sha in place of `origin/main` in the printed
   args.
5. Run `pnpm gate:scoped` on the final, pushed head; edit nothing while it runs.
   Read its result in a call of its own, and only once that shows
   `✓ all planned steps passed` open the PR.

The gate skips `test`, `build` and `test:e2e` for some Markdown-only changes
(`scripts/gate/gate.ts` has the exact paths), so a unit test that reads a
Markdown file can fail first on `main`.

**A simple change** is a tiny prose fix: a typo, rewrap, or broken link or
path. It adds no file, changes no code, hook, Skill or rule frontmatter (bar an
`adr:` hash or token-estimate restamp), and not the meaning of a Skill, rule,
ADR or agent doc. The file and line caps and the refused paths are
`simpleChangeRefusal` in `scripts/github/merge-pr.ts`, which refuses an own-read
verdict past them; count against it before you skip a review, never judge by how
plain the diff looks. An `audit-skills` diff that only
edits existing Skill Inventory and Routine cost files also takes an own read,
after a fresh subagent has checked its facts (ADR-0004); one that adds a file
gets `code-review`. A follow-up commit after a review takes the
simple-change test; one that only applies that review's findings need not be a
tiny prose fix and may change meaning, but the other limits and
`simpleChangeRefusal` still apply. One that isn't simple gets `code-review` on
its own diff. A later push to an open PR that changes only prose or docs may skip
`gate:scoped` and rely on CI's gate; if `gate:scoped` passed but CI failed, check
for base drift, then log a `major` Friction.

## Assembling several stories into one integration PR

Before opening an integration PR that stacks already-reviewed stories, make
step 3's `code-review` call once more on the whole diff (put the call's fixed
point at the branch's base if it isn't `origin/main`): per-story review can't
see how correct stories interact (#1421). Don't re-review each story.

## The recipe

1. Check the head passed the review and gate above, or that a rule above let
   you skip it. A red gate never merges.
2. Run `pnpm exec tsx scripts/github/check-conflicting-issues.ts --pr <number>`.
   It is advisory: a hit means read that issue, not that there is a conflict.
3. Wait for green checks (`in_progress` is not failing; `merge-pr.ts` polls for
   you). If the PR cites an ADR or proposal and the base has moved, re-read the
   cited doc. If the wait will run past about 2h, schedule
   `mcp__Claude_Code_Remote__send_later` check-ins at about 2h, 6h, then every ~12h.
4. Before merging, post your verdict as a PR comment, even a clean "merging
   as-is": the merge must never be the only trace. End it with the pasted output
   of `pnpm exec tsx scripts/github/verdict-line.ts <pr-number>`, run in the
   checkout holding the reviewed head (or add `--sha <the SHA in the builder's
   GATE line>`). After only your own read of a simple diff, add `--own-read`. If
   you pushed a simple fix after the review, add `--own-read --sha <reviewed
   sha>` to that command: it prints `Reviewed: <reviewed sha>` and
   `Own-read: <head>`; a fix that isn't simple needs a new `code-review` and
   verdict. Never post it as an APPROVE review: on a fork PR that would fake the
   human merge authority [`guest-contributions.md`](./guest-contributions.md)
   reserves.
5. Land through `scripts/github/merge-pr.ts <pr-number>`, the only merge path;
   never enable auto-merge. It refuses what it can see (see its
   header), among them a PR without your step-4 verdict naming its head, and
   any merge by a session that has opened a PR and not invoked `close-session`
   since: invoke it first. A
   `Reviewed:` line needs that review in your own session's transcript (a
   `code-review` call that did not error, a `clear-backlog-build` review round,
   or a `SendMessage` naming the sha to that run's reviewer; a plain `Agent`
   reviewer doesn't count), so run `merge-pr.ts` in the session that reviewed.
   A plain Dependabot bump needs no proof. Check the other ADR-0004 exceptions
   (untested behaviour, Tenant-reach logic, a PR built from a Public request)
   yourself.
   The owner's in-session word to merge a Human-only PR you wrote goes in as
   `--owner-approved "<their words>"`: it waives only that refusal and the
   quote lands in the merge commit.
6. Escalate a PR that needs a human merge (bar step 5's owner word) or is out
   of scope instead of merging it.

Use a closing keyword (`Closes`/`Fixes`/`Resolves #N`) only for an issue the PR
completes; GitHub matches it loosely, so a quoted or negated mention closes too.
Otherwise write "relates to #N". `merge-pr.ts` closes any named issue GitHub
left open; on a human merge, check each yourself.

Before pushing a follow-up to an existing PR branch, check that it isn't already
merged, or the push silently recreates the branch. Pushing a restarted or reused
merged branch: `git-conventions.md`.

Reply on a review thread before resolving it. Keep the PR's title and
description in sync with its content: update both in the push that changes what
the PR does.

## Closing a scheduled run's PR

Scheduled Skills that merge their own PR (not `frictions-to-fixes`, which opens
many per run) close with these steps once their work is staged. Each SKILL.md
adds only its delta: what its diff is limited to, and what to do when something
outside that scope rides in.

1. Commit, then follow "Review before opening the PR".
2. Open **one gated PR** scoped to the Skill's own diff (more only if its
   SKILL.md says so).
3. Subscribe on open and land via this doc's recipe once green.
4. If the gate is red, check it on `origin/main` before blaming your diff, and
   say in the PR body which it is. If main is red too, fix it in its own
   worktree and PR, then continue this one once that merges. A fix of more than
   one cause or over about 50 lines, or one touching a Human-only file
   (ADR-0004) or a dependency, goes to a human instead of waiting idle. If the
   cause is neither your diff nor red `main`, or anything outside the Skill's
   own scope rode into the diff, leave the PR open and escalate to a human
   instead of merging: a scheduled run merges only what its SKILL.md allows
   (ADR-0003).
   Outside a scheduled run, a session whose gate is red on a test its diff
   cannot touch reads `origin/main`'s check runs before blaming its diff
   ([`github-integration.md`](./github-integration.md)).
