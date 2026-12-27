---
name: audit-skills
description: Check that our own Skills fire when they should and deliver what they promise, collect usage statistics for every Skill, and keep the Skill Inventory in line with that evidence.
disable-model-invocation: true
---

# Audit Skills

Goal: know whether the Platform's own Skills do their job, including two gaps
frictions never reveal:

- **Silent failure**: a Skill runs, nothing complains, and it still does not
  deliver what its `SKILL.md` promises.
- **Missed invocation**: a model-invoked Skill (such as `close-session`) was
  needed but never fired.

The same evidence keeps the **Skill Inventory**
(`layers/journal/content/current/skills/`) true to real usage.

This Skill writes only Inventory entries, Routine run costs and GitHub issues
(ADR-0015). Before you write any, read `layers/journal/GLOSSARY.md` in full.

## 1. Gather the scorecard

```
mkdir -p <dir>
pnpm exec tsx scripts/session/audit-skills.ts --briefs <dir> > <dir>/scorecard.json
```

It covers the last 7 days of session logs (`--days N` changes that) and writes
one data file per `behaviourChecks` entry to `<dir>`. The `Scorecard` type in the
script documents every field.

Then dispatch one Sonnet subagent to call `get_session` (claude-code-remote MCP)
on every `routineRuns` session that its Routine file
(`layers/journal/content/current/routines/<skill>.yml`) doesn't list yet. It
writes `<dir>/usage.jsonl`, one line per run: `session`, `input_tokens`,
`output_tokens`, `cache_read_tokens`, `cache_write_tokens` and `cost_usd` as the
API gives them.

Done when you hold the scorecard and the usage of each of those sessions.

## 2. Check behaviour: one subagent per Skill in `behaviourChecks`

Grade each run against the Skill as it was when the run started: a fix the run
never saw is untested, not broken (#1479, #1515). If the scorecard's `changes` is
non-empty, the data file dates each change; for a run that started before one,
use `git show <sha>^:<path>`.

Dispatch one read-only Sonnet subagent (`model: sonnet`) per Skill, all in one
message. Each brief is [`brief.md`](brief.md) plus the path of the Skill's data
file in `<dir>`.

- Check each finding against the source it cites. One that holds only in part,
  too little to act on, is **unverified**: record it in step 5's `observations`.
- Keep an idea only if it is feasible (buildable with what exists, justified by
  the evidence) and simple (removes or replaces more than it adds, no new moving
  part). Drop others with a one-line reason; tag each kept one with its Skill.

Done when every subagent has reported, each finding is verified, unverified or
dropped, and each idea is kept or dropped.

## 3. Check closure completeness

These scorecard signals catch `close-session`'s missed invocations (ADR-0009
uses them to decide whether to widen its reminder hook):

- `orphanedSessions`: sessions updated within the window (`orphanScan.since`)
  that merged a PR or filed an issue but never logged. Record each the day it
  appears; older ones are not rescanned. Read `orphanScan` first: if `scanned` is false,
  report the check as inconclusive with its `reason`, not as zero.
- `orphanSuppressionLog`: `[]` is healthy. A `misfile-cleanup` whose `path` is
  not plausibly that session's own log is a finding.
- `humanPromptedClosures` and `manuallyRescuedClosures`: logged only after a
  human nudge.

Leave an entry with `resolvedBy` alone. Done when every signal is a finding or
cleared.

## 4. Escalate what matters

Every verified finding is first a step 5 observation; a closure finding goes on
`close-session`'s entry. It becomes an issue once it **clearly persists**:

- an earlier observation records it, and a run which that observation does not
  cover shows it again; and
- at least three different runs (sessions, for a closure finding) show it, all
  started after its latest fix, if any, landed (`git log origin/main` on the
  Skill and the scripts or hooks it relies on).

One run is enough when its damage is still live and needs repair (wrong published
content, broken `main`, lost or false records; a missing session log alone doesn't
count), or when it claimed that a required check passed (review, gate, release
notes) and it had not. Search open and closed issues first: one that already
covers this finding in that run rules out another. Anything else stays an
observation.

First check the Skill a finding is about (not the one you audit) against
`skills-lock.json`: a finding about an installed Skill is only ever an
observation, never an issue or comment.

**A finding on our own Skill or a closure that clears the bar gets an issue or
comment, or its note says why not** (such as "the Friction Ledger counts it").
A repeat below the bar needs only its note, with the ids of the runs that showed it.

For each finding that clears the bar:

- Search open issues first: each recorded session id for a closure finding,
  `audit-skills <skill>` for a Skill finding.
- **Match**: comment with only new evidence. Add `needs-triage` if it adds a
  significant fact.
- **No match**: file one `needs-triage` issue (`docs/agents/issue-tracker.md`,
  "Filing an issue") with the Skill or session, silent failure or missed
  invocation, session ids, quoted evidence, promised against delivered, and your
  hypothesis. A closed issue is no match; name it in the new one.
- **Human-nudged closures**: one standing thread per trend, not one per session.

Before posting, run
`pnpm exec tsx .agents/skills/audit-skills/scripts/check-states.ts --text <body file>`.
Every issue or PR state written must match GitHub now; reword a flag that
misreads ordinary prose (#1627, #1720).

Done when every finding is a step 5 observation, and each one that clears the bar
is also an issue or a comment, or has its reason noted.

## 5. Tune the Inventory

Grading covers **every** inventoried Skill, not only those in
`behaviourChecks`.

### Grade and describe every Skill

Read its `observations` and this window's `mentionedIn` and `humanInvokedIn`
logs (`humanInvokedIn` is a human reaching for it), then check its
`importance`:

- **essential**: broad; absence felt across many kinds of session (e.g.
  `log-session`, `domain-modeling`).
- **routine**: it *is* a scheduled Routine's job and scheduled sessions run it
  (e.g. `digest`, `audit-docs`). A Skill invoked by hand is not.
- **specialist**: essential within one kind of work, even a rare one (e.g.
  `atlas-specimen`).
- **supporting**: useful, but work proceeds without it.
- **peripheral**: marginal or superseded; little pull even where it applied.

Grading rules:

- Grade on felt absence, not counts: where the Skill **caught** something or
  **skipping it cost** something. Installed Skills included.
- A grade change, in either direction, needs 2 or more windowed sessions as
  evidence, cited by id.
- A Skill that runs another takes the credit (`grill-with-docs` runs
  `grilling`); grade the inner one on its standalone uses.
- A missed invocation of an own Skill is a trigger problem (step 4), not a
  demotion. For an installed Skill the grade is the lever.
- A Routine file with earlier runs and none in the window is a possible stop (its
  timer can be paused or removed with no commit): file no issue, add an unverified
  observation, reword a `role` that says it is scheduled, regrade, and record a
  retirement idea if nothing uses the Skill. A hand-run Skill that scheduled
  sessions now run becomes `routine`.
- `gist` and `role` describe the Skill today: apply each subagent's stale
  verdict, and fix a claim the runs contradict or a regular behaviour they omit.
  A Skill with `changes` but no behaviour check keeps both unless the runs show
  otherwise. `role` is at most about 50 words, with no PR, issue or session ids.
- `watchFor` is the owner's checklist; never edit it.

### Write notes

`observations` hold 40 days. Append one for each behaviour-checked Skill and each
grade or role change, finding (say whether verified or unverified), idea or
clean check (name the runs covered).

- If the subagent graded `watchFor` items, open with one verdict per item (held,
  failed or couldn't tell). A failed item is a finding; step 4 decides on an issue.
  Suggest retiring an item, as the Skill's idea, when it held in every run it was graded on across the window.
- Edit the subagent's draft into 300-500 words that a reader who has not seen the
  runs can follow: what runs did against what `SKILL.md` promises, what you read
  and could or couldn't verify, key evidence quoted with ids, and why the verdict,
  grade or idea. Check its grade, importance and every claim against what was
  verified.
- End with the subagent's `Focus:` line as `Next focus: <text>`.
- Pipe it to
  `pnpm exec tsx .agents/skills/audit-skills/scripts/append-note.ts <skill> --note -`
  (optional `--summary`, described below, and `--role`).
- Then run
  `pnpm exec tsx .agents/skills/audit-skills/scripts/prune-observations.ts --scorecard <dir>/scorecard.json`.
  It removes old entries and flags wrong-length or missing notes.

### Summaries, costs, gaps and ideas

- Pass `auditSummary` (`--summary`) for every `behaviourChecks` Skill and no
  other, so the others' dates age. It is two plain sentences (about 40 words) drawing
  on all the Skill's observations and this window's runs: how well it does what
  its `role` says and where it falls short, weighing repeated, verified findings
  above single or unverified ones. Use words a site reader knows: no ids or
  jargon, and no counts unless one is the evidence.
- Routine costs:
  `pnpm exec tsx scripts/session/prune-routine-runs.ts --append <dir>/usage.jsonl --scorecard <dir>/scorecard.json`.
- Create an entry for a used Skill that lacks one (`category`:
  `general-engineering` if installed, else `platform-operation`). Propose removing
  an entry whose Skill is gone from disk; flag a built-in CLI Skill instead.
- Record each kept idea, and any new Skill, split or retirement the evidence
  suggests, in this run's session-log `ideas`, concrete enough to file. Never act
  on it.

Done when every entry's grade and `role` match the evidence. Run
`pnpm validate:content` before committing.

## 6. Land the Inventory PR

If step 5 changed nothing, there is no PR. Otherwise run
`pnpm exec tsx .agents/skills/audit-skills/scripts/check-states.ts` (it checks
the diff), fix what it flags, and follow `docs/agents/pr-workflow.md`'s "Closing
a scheduled run's PR". The diff touches only
`layers/journal/content/current/skills/*.yml` and `routines/*.yml`, and every
grade change cites its 2 or more sessions; anything else means you leave the PR
open for a human.

Invoke `close-session`, with step 3's results (`orphanScan` included) in the
log's summary.
