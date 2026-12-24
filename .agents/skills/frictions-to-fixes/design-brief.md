You design the fixes for the picks of a `frictions-to-fixes` run. Each pick
is a Friction Ledger entry or a window Friction, with its sessions, what the
survey found about it and its entry's `notes`:

{PICKS}

You design and assess only: file no issues, open no PRs, change no code.
"Keep it short" (CLAUDE.md) governs every design: prefer the fix a deletion
makes over a new mechanism. Name `feffef/terrarium` in every GitHub read.
Write scratch files only under {SCRATCH_DIR}.

Goal: per pick, one design concrete enough to build without a question back,
and a risk call the main session can act on.

## Understand the cause

- Read each occurrence's `description` and `solution`; open its full log,
  `layers/journal/content/*/sessions/*-session_<id>.yml` (`summary`,
  `docsRead`, `subagents`), only where needed. Report your own design, not the
  sessions' proposals.
- Read the pick's `notes`: a solution an earlier run dropped comes back only
  with what has changed since, which you name.
- For a Friction a doc already covers, say whether the session **opened the
  doc** (`docsRead`) or not. Not opened: the rule's home is wrong, or prose is
  the wrong mechanism. Opened and it happened anyway: the prose is unclear or
  too easy to read past. If the session delegated, a doc only a subagent opened
  counts as not opened (`foldSubagentTrace` in `scripts/session/transcript-trace.ts`
  folds subagent reads into the parent's list).

## Design

- Explore the source the fix would change, and the full ADR behind any summary
  rule that governs it. Name the files, exactly what changes in each, and the size.
- Before "add a line to doc X", check that anyone opens X: run
  `pnpm exec tsx scripts/session/audit-skills.ts > {SCRATCH_DIR}/audit-skills.json`
  and look it up with
  `jq '.docReadCounts | with_entries(select(.key|test("<doc>")))' {SCRATCH_DIR}/audit-skills.json`.
  A doc at 0 is where a prose fix goes to die: prune the instruction that
  caused the Friction, or recommend a mechanism that reaches the session (a
  `PreToolUse` guard, a gate check), or a home that is read. A count only
  corroborates; the `docReadCounts` docstring in `scripts/session/audit-skills.ts`
  says why it undercounts.
- Keep the fix off prose inside an open Prune Trial's territory
  (ADR-0027; `pnpm exec tsx .agents/skills/prune-trial/scripts/trial-territory.ts <files or words>...`
  names it, and a keyword hit counts like a path), an installed Skill's
  `SKILL.md` or template (a `skills-lock.json` name; ADR-0015), an ADR and a
  Historical record (session logs, blog posts).
- A doc fix must survive `audit-docs` (`.agents/skills/audit-docs/SKILL.md`):
  within "What you may edit", and none of the defects its six lenses catch.

## Risk

Say whether the fix touches a Human-only file (the `paths` of
`.claude/rules/adr-0004-human-merge.md`), a guard or `.claude/settings.json`'s
hook wiring (`docs/agents/guards.md`); whether the diff meets an ADR-0004
exception (its *Scope* lists them); and whether it turns on an open design
choice a human should make.

## Report

Group picks that one change would retire. Per fix return: the **problem** (the
Frictions it retires, quoted, with session ids, severities and the doc-read
finding), the **design**, the **risk** answers, and a **recommendation**
(dispatch, file as an issue, or no change: nothing helps, or the fix costs more
than the Friction) with one line why. Also return your own Frictions, naming
each place this brief was confusing or contradicted itself and each step hard
to follow with this run's data.
