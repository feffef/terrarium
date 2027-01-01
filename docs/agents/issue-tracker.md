# Issue tracker: GitHub

Issues and specs are GitHub issues. Read and write them with the tool
[`github-integration.md`](./github-integration.md), "Which tool works", names.
This doc is ours: don't re-sync it with the installed setup Skill's template
(ADR-0005).

## Filing an issue

Verified, primary-source reference material goes in `docs/research/`. An unbuilt idea, proposal
or open question is an issue: a spec (below) if it splits into several user
stories with their own sub-issues, else a plain issue. Labels:
[`triage-labels.md`](./triage-labels.md).

Write what would be costly to find out again: the background, what you checked
and found, and why it matters. Mark what is verified (with its source) and what
is assumption or theory. `clear-backlog` decides from the issue alone, and asks
the owner about whatever it can't settle.

## Before you act on an issue

- **Any open issue, before you triage or act on it:** search for an existing
  implementation, even if it isn't actionable by design (say, a proposal
  awaiting approval). It can ship through another issue or PR while this one
  stays open and unlabeled.
- **Implementing a `ready-for-agent` issue:** check that no merged PR or commit
  already solved it another way (`scripts/git/list-merges-since.ts` or a tracker
  search), and that its territory doesn't overlap an open Prune Trial
  (`.agents/prune-trials/`, ADR-0027).
- **Merging, moving or deleting a file:** before you lock the design, grep for
  its importers and imports, to rule out an import cycle (#865).
- **Several issues pinned to one branch the caller set:** flag it upfront and ask
  whether they may have separate branches, unless the Skill that started the
  session settles it. Don't put unrelated issues in one PR and wait for an
  objection after the push.

## Specs

A spec is an ordinary issue with no dedicated label (example: #64).

- **Sub-issues:** add each user story as a native GitHub sub-issue (`gh api`, the
  sub-issues endpoint), and start its body with `Part of #<spec>`.
- **Hold:** a spec that can't be built yet says so in its body, e.g. *"On hold:
  implementation starts only after \[condition] — read, discuss, refine the idea,
  don't build."* Each sub-issue repeats that line at its top. A held spec carries
  no label, neither `needs-triage` nor `ready-for-agent`; there is no "on hold"
  label, and the body text is the source of truth. Once the condition clears,
  label the spec and its sub-issues as usual.

## Pull requests as a triage surface

**PRs as a request surface: yes.** (`/triage` reads this flag; `no` stops
external PRs counting as feature requests.) PRs use the same labels and states
as issues.

- **List external PRs:** `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open'`,
  keeping those whose `author_association` is in `PUBLIC_ASSOCIATIONS`
  (`scripts/lib/author-trust.ts`; ADR-0020 says what follows).
- **The `trusted` label** is added automatically to same-repo PRs from OWNER,
  MEMBER or COLLABORATOR authors
  (`.github/workflows/pr-authorassociation-label.yml`). There is no `public` label, and fork PRs stay
  unlabeled on purpose, so judge Public by `author_association`.
- Issues and PRs share one number space.
  `gh api repos/{owner}/{repo}/issues/<n> --jq .pull_request` prints something
  only for a PR.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read the issue with its comments and labels.

## Wayfinding operations

Used by `/wayfinder`. The **map** is one issue; its **children** are tickets.

- **Map:** an issue labelled `wayfinder:map` with a Notes / Decisions-so-far / Fog
  body.
- **Child ticket:** a sub-issue of the map (added as under Specs), or, where sub-issues are off, a
  task-list entry in the map plus `Part of #<map>` atop the child. Label it
  `wayfinder:<type>` (`research`, `prototype`, `grilling` or `task`). Claiming it
  assigns it to the driving dev.
- **Labels:** `wayfinder:*` is outside the set in `triage-labels.md`. Their
  `#ededed` color and empty description are expected: GitHub errors on a missing
  label, so they were created unstyled.
- **Blocking:** use native issue dependencies:
  `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`,
  where the id is the blocker's database id (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`),
  not its number. Write each command out literally: the provenance guard refuses
  a stdin or variable-built body (#1900). `issue_dependencies_summary.blocked_by`
  counts open blockers only and is the live gate. Where dependencies aren't
  available, put `Blocked by: #<n>, #<n>` atop the
  child. A ticket is unblocked when every blocker is closed.
- **Frontier:** the map's open children, minus any blocked or assigned. The first
  in map order wins.
- **Claim:** assign the ticket to the driving dev, as the session's first write.
- **Resolve:** comment the answer, close, then add a gist and link to the map's
  Decisions-so-far.
- **Rewriting a map or spec body wholesale:** replace the copied header with this session's
  (ADR-0017).
