---
name: log-session
description: Create **or update** this session's log entry — the authored half (goal, outcome, summary, and every friction); the mechanical trace (timings, models, tools, files read/edited, subagents) is derived automatically. Writes an authored scratch; a committed hook stitches it with the trace and commits it to the Journal, live. Usually invoked *by* `close-session` at Session closure.
---

Record one honest **session log**. You write only the **interpretive** half
(goal, outcome, summary, every friction) as a scratch file. A hook derives the
**mechanical** half (timings, models, tools, files, subagents, branch) from the
transcript, so never write it, stitches the two and commits to `main` at the
`Stop` of the turn you invoke this Skill in. `SessionEnd` is only a fallback
(PR #148).

## When to invoke

**At Session closure, invoke `close-session`, not this Skill**; it judges Session closure and
calls this one.

**`status`:** `in-review` — PR open, not merged (never `completed` then);
`completed` — the work landed, or the session needed no PR; `partial` — part of
the goal landed and is usable alone; `blocked` — stopped by something outside
the session's control that could let the goal resume; `abandoned` — dropped,
no intent to resume. Pick what actually happened.

Re-invoking is safe. Lists (`frictions`, `prs`, …) union with your earlier
passes; prose is replaced, so write `summary`, `goal` and `outcome` whole and
current each time, never a delta (`summary: "just fixed the CI flake"` would become the
entire summary). A merge only adds: to correct or remove an
authored friction, delete `.session-logs/pending.scratch.json` first.

Be honest, **especially about friction**; a flattering log is worse than none.

## 1. Author the interpretive entry

Never filter `log-session.ts` output (`grep`, `head`): its refusals and warnings print there.

Write a small YAML file (e.g. under your scratchpad) with **only** these authored
fields. A derived field (`startedAt`/`endedAt`, `durationSec`, `models`,
`toolCounts`, `filesEdited`, `subagents`, `gitBranch`, …) is ignored at best and
rejected at worst.

```yaml
session: session_01H…              # this session's canonical id (see "Recovering the id")
kind: interactive                  # interactive | delegated | autonomous — see below
goal: Rethink session logs         # short headline — what the session worked on
status: in-review                  # completed | in-review | partial | blocked | abandoned
outcome: Mechanism built and tested # one-liner — nuance on status
summary: >-                        # the fuller narrative — sized to the session, see below
  What you set out to do and what actually happened.
prs: ["42"]                        # work-PR refs (in-review is fine); [] if none
skillsUsed:                        # transcript-observed Skills you omit are folded in
  - { name: tdd, reason: "test-first the helper (see #99)" }  # (name cross-refs the Skill Inventory)
reported:                          # REQUIRED (may be []) — one value per rule loaded for you, and docs that helped (step 3)
  - { path: .claude/rules/adr-0004.md, value: steered, why: "ran gate:scoped before the PR" }  # why: optional, up to 8 words
  - { path: .claude/rules/adr-0003.md, value: duplicate, why: "claude-md: layout line" }  # confirmed, missed, duplicate: why starts with their word and a colon
  - { path: docs/agents/pr-workflow.md }                   # docs take no value
frictions:                         # REQUIRED (may be []) — list EVERY friction
  - description: …                 # ~20 words, honest
    solution: …                    # the fix, or what would have helped
    severity: nit                  # nit < minor < moderate < major < blocker
learnings:                         # OPTIONAL — omit unless something sparked
  - Nuxt layer `~/` resolves to the main app, not the layer  # each a short string
ideas:                             # OPTIONAL — omit unless something sparked
  - Auto-cluster recurring `ideas` entries into GitHub issues weekly, so an idea doesn't die in a YAML file no one re-reads
```

- **`kind` is who prompted:** **interactive** (a human prompted again after
  kickoff), **delegated** (one human prompt, the kickoff) or **autonomous**
  (none: a schedule or another Session started it). Machinery prompts (check-in,
  webhook, hook reminder) are not human prompts. Kind grants no authority.
- **Grade `severity` by what this instance cost,** not by how notorious its
  failure class is; the Friction Ledger counts recurrence. A mistake caught
  before landing (self-review, a guard working as designed) stays `nit` or
  `minor`. A few named frictions have a fixed grade where they are used.
  - `nit`: an annoyance with no real cost.
  - `minor`: a contained papercut (extra steps, a few tokens) that didn't
    change the outcome.
  - `moderate`: cost real time or tokens, or forced a workaround, but the goal
    was reached.
  - `major`: derailed part of the session (a wrong turn undone, a redo) or
    degraded the outcome.
  - `blocker`: the goal couldn't proceed without a workaround or human help.
- **`learnings`/`ideas` are optional: add one only when the session produced
  it** (`GLOSSARY.md` → **Session**, **Idea**). A fact you read from a file is
  not a learning. An idea names the thing to build and why, concretely enough to
  file as an issue; "someone should look into X" is too vague.
- **Don't set `external`** (it marks an outside contributor's log; ADR-0009).
  `skillsUsed` holds your curated picks; the extractor folds in the rest.
  `docsRead` is derived: don't author it.
- **frictions is the point.** List *every* one: anything unnecessarily complex,
  token-heavy or repetitive. A **doc contradiction found mid-session** is a
  friction; give a `solution` pointing at the single home to fix. So is a **rule
  unrelated to your task** that confused you or cost you work (ADR-0029): name
  the `.claude/rules/` file, what you were on, and the narrower `paths` that
  would have spared you.
- **`summary` states plainly which work was human-instructed (a direct ask or
  explicit green-light) and which agent-initiated**; ADR-0003's approval rule
  depends on it.
- **Quote any scalar containing `[`, `{`, `#` or `,`** (`goal` and `outcome` too):
  unquoted, each silently mangles the value (a bare `PR #354` becomes `PR`; `,`
  inside `{ … }` ends it early). `--author` rejects the `#` case and prints the
  value to quote.
- `goal` is a short plain headline ("Weekly check of the Platform's own Skills"),
  `outcome` a one-liner; both are the public dashboard's copy, so write them for
  a stranger (name the thing, not "the issue").
- **Size the `summary` to the session.** Spend the words on what git history
  can't tell a later reader: why a direction was chosen, what was tried and
  dropped, what surprised you, what's still open. Don't retell the diff.

**Recovering the id:** copy the `session_01…` from the `Claude-Session:` URL in
your own system-prompt commit template (a local session uses its raw UUID,
`docs/agents/environment-caveats.md`), never from `git log` (other sessions'
ids, issue #99). The landing script overwrites it from ground truth (issue #387).

## 2. Write the scratch

First print the rules that loaded for you and the docs you read, to pick
`reported` from (step 3):

```
pnpm exec tsx scripts/session/log-session.ts --pending
```

Then hand the authored YAML to the helper:

```
pnpm exec tsx scripts/session/log-session.ts --author <path-to-authored.yml>
```

It validates the fields and writes `.session-logs/pending.scratch.json`
(gitignored); the hook lands the log only if that scratch exists.

## 3. Rate the rules loaded for you

`--pending` and `--author` list the rules that loaded for you (start-of-session
ones too) and the docs you read, and say what each value means. Follow what they
print; write `reported: []` when nothing applies. Don't collect a subagent's view.

Every pass is a full scratch with every required field. Lists merge with the
earlier pass: list only new entries, plus any `skillsUsed` or `reported` entry
you change, written whole (it replaces the one with the same `name` or `path`).
Repeat a friction word for word, severity included, or it is logged twice.

The report also lists docs a command named but did not show enough of to count
(`scripts/session/shell-reads.ts`'s header lists what stays invisible). If one
was a real read, log a Friction: `severity` at least `moderate`, the marker
`SHELL-READ-DETECTION`, the command verbatim, and the path expected.
