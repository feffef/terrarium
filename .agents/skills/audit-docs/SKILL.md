---
name: audit-docs
description: Audit a rotating part of the live docs and Skills each run for drift, duplication, contradiction, ambiguity, mis-location, and recently-added surfaces missing the reference they deserve — fact-check each finding, fix the safe ones, and file an issue (never ask) for each confirmed finding left unfixed. Opens one self-merging gated PR, plus one human-reviewed PR for any escalated fix.
disable-model-invocation: true
---

# Audit Docs

Agents act on what the docs say, so a stale or muddled doc is a behaviour
bug. This run keeps the repo's prose true to the code and clear enough to act
on. It runs without a human: reviewers find problems, checkers confirm them,
you fix them and merge your own PR on a green gate. CLAUDE.md's "Keep it
short" governs every edit.

A run opens up to two PRs (§6): the **sweep PR**, holding every fix that
isn't escalated, which you merge; and the **escalation PR**, holding the few
fixes a human must merge.

## What you may edit

- **Live** (fix these): `CLAUDE.md`, `GLOSSARY.md`, `GLOSSARY-MAP.md`,
  `README.md`, `SECURITY.md`, `docs/agents/*`, `.claude/rules/*` (Human-only,
  so it escalates), `docs/research/*`,
  `docs/proposals/README.md`, `tests/README.md`, `deploy/README.md`, each
  `layers/<tenant>/GLOSSARY.md`, our own Skills (not keyed in
  `skills-lock.json`) with their sibling files, the journal's facing pages
  `layers/journal/content/current/pages/{history,index,routines}.md`,
  and Skill Inventory entries (`layers/journal/content/current/skills/*.yml`;
  never their `importance` grade).
- **Decisions:** `docs/adr/*`. An ADR states the current decision
  (ADR-0030). Fix a drifted one in place, but never change what it decided.
  Every ADR edit escalates.
- **Historical:** session logs and blog posts. Never edit them. A journal
  Digest is a summary, not a record: fix a wrong fact in it like any Live
  doc (ADR-0010).
- **Installed:** installed Skills (keyed in `skills-lock.json`). Never edit
  them (ADR-0015).
- **Skip:** Tenant content that makes no claim about the Terrarium
  (`GLOSSARY-MAP.md`'s Relationships section names those Tenants), Glass Box
  pages (`glassbox-update` keeps them), `docs/proposals/<N>-*.md` bodies,
  `.out-of-scope/*.md`, `docs/design/*` and `docs/diagrams/**`.

## 1. Review with the six lenses

Goal: a pool of findings from three reviewer agents, each looking through two
lenses.

### Instructions

1. Fetch `origin/main` (`docs/agents/git-conventions.md`).
   Print what the last two runs' subagents read with
   `awk 'FNR==1{print FILENAME} /^docsReadBySubagents:/{p=1;next} /^[^ ]/{p=0} p' $(grep -l '^trigger: audit-docs' layers/journal/content/current/sessions/*.yml | tail -2)`
   and paste the output verbatim into the Agent B and C briefs: they skip those
   files, unless one changed since that run (`git log --since=<date in its filename>`).
   The list pools every subagent, checkers included, minus files the main
   session also read; the log records no split.
   It also lists tenant content pages a subagent read.
2. Dispatch three read-only reviewer agents in parallel, one per pair of
   lenses below.
3. Tell every agent the finding format: the file plus the exact sentence,
   quoted whole with its line breaks, plus replacement text. No line ranges
   (reviewers get them wrong). A finding outside its own lenses is still
   reported, named by its lens, and joins the pool like any other. Paste the
   `territory:` block of every file in `.agents/prune-trials/` into each brief
   as text to skip (ADR-0027).
   Tell each to end its reply with the Live files it did not read. Tell them
   the bar in §3 step 2 for a rewrite or cut, and to propose no edit to an
   Inventory entry's `watchFor` (ADR-0015).
4. Once all three have replied, save them in one call into a new scratchpad
   folder, even if a reply is short or already in context: `pnpm exec tsx
   scripts/session/save-handback.ts <idA> <pool>/A.md <idB> <pool>/B.md <idC>
   <pool>/C.md`. The checkers read these files, so a retyped copy gets
   fact-checked in place of the reply. Never resume a reviewer to finish; the
   next run covers what it skipped.

**Agent A, Freshness.** Start from `git log --since="48 hours ago"
origin/main` and its diff.

- **Drift:** a doc describes a mechanism, path or term the code no longer
  matches. Most often a decision changed at its new home and its referrers
  weren't updated, so
  grep every noun the diff removed (an old path, a deleted job name) across
  all docs. For a Skill, its Inventory entry's `observations` may back up a
  finding.
- **Orphan-addition:** something that lacks the reference it needs. Only two
  cases count:
  1. any `docs/agents/*.md`, found by a grep over all of them, not only recent
     additions, named neither in CLAUDE.md's "Docs you must read first" nor by
     a `.claude/rules/` rule (ADR-0029): add the link.
     `docs/research/` is unindexed on purpose.
  2. a new ADR (last 48 hours) that changes another ADR's decision while the
     old one still states it (ADR-0030): rewrite the old ADR (it escalates).

  Older ADRs are out of scope. Never add a hand-kept ADR list to
  `CLAUDE.md`.

**Agent B, Single-home.**

- **Duplication:** a fact stated in more than one place. The home keeps it;
  every copy becomes a pointer. A file stating its own specific case plus a
  pointer to the home is fine. The ADR summary rules in `.claude/rules/` are
  a deliberate copy of their ADRs; `validate-adr-rules` keeps the two in
  step.
- **Mis-location:** a fact or file in the wrong home: implementation detail
  in `GLOSSARY.md`, a status story in `CLAUDE.md`, a repo-wide convention
  buried in a `docs/agents/*` topic file (move it, leave a pointer), or a
  misfiled file (`git mv` it).

**Agent C, Coherence.**

- **Contradiction:** two docs, or two parts of one, give opposite
  instructions or state facts that can't both be true now.
- **Ambiguity:** no single clear instruction can be read out: an undefined
  threshold that gates an action, an enum listed only by its endpoints at
  its home, or a "see X" where X doesn't hold the thing.

Done when every agent has reported and every reply is in the pool.

## 2. Merge overlapping findings

Goal: one finding per stretch of text, so two fixes never fight over the
same words.

### Instructions

1. Merge findings whose quotes overlap, across agents too.
2. Where two agents reach opposite verdicts on the same text, read the
   primary source and keep one.

Done when no two findings cover the same text.

## 3. Fact-check the findings

Goal: act only on findings an independent checker confirmed, never on your
own inline check. A wrong finding acted on is new drift you wrote.

### Instructions

1. Dispatch independent checkers over the pool, less any finding you already
   know you may not apply: it is unchecked. Split a large pool. Point each at
   the pool folder to read; never retype findings into a prompt.
2. Each checker re-derives every claim from its primary source (code,
   schemas, ADRs, git history) and returns **CONFIRMED**, **CONFIRMED-BUT**
   (with the corrected line or quote) or **WRONG**. For a rewrite or cut, it
   first lists every rule, condition, exception, pointer and "why" in the
   original (for an ADR: what it allows, forbids and excepts); a fix that
   loses or changes one, or is not shorter or plainer, is **WRONG**. For
   Mis-location, it first reads any originating issue or PR the doc names or
   implies; a placement stated there wins.
3. Apply no WRONG; apply every CONFIRMED-BUT correction except one you leave
   unfixed (§4).

Done when every finding has a verdict or is unchecked, and every
CONFIRMED(-BUT) one has an accurate `file:line`.

## 4. Fix

Goal: every confirmed finding fixed or filed, without asking anyone.

### Instructions

1. Fix every surviving finding in place, using only the checker-confirmed
   text. Don't ask. List every finding you don't apply under "Not applied"
   (§6): one bullet each, with its quoted text, its verdict or "unchecked",
   and why.
2. Two ADRs that contradict each other: fix it in the escalation PR, keeping
   the more specific ADR unless git history or the code shows it is a
   leftover.
3. File a `needs-triage` issue for each confirmed finding you leave unfixed,
   and for nothing else. Always leave unfixed a conflict between two sources
   that no primary source settles (for two ADRs: one step 2 can't settle);
   its issue gives both readings and your best guess. Search open issues first,
   then file per `docs/agents/issue-tracker.md`'s "Filing an issue".

Done when every finding is fixed or listed as not applied, and every confirmed
unfixed one has an issue.

### Edge cases

- If the confirmed text leaves a gap (it names a place but doesn't word the
  fix), send the gap back to a checker as a new finding. Never fill it
  yourself.

## 5. Commit, review and gate

Goal: a pushed, reviewed head with a green gate.

### Instructions

Follow step 1 of `docs/agents/pr-workflow.md`'s "Closing a scheduled run's
PR".

Done when the gate is green.

## 6. Open the PRs and merge

Goal: the sweep PR merged on green, and any escalated fixes in front of a
human.

### Instructions

1. Follow the rest of `docs/agents/pr-workflow.md`'s "Closing a scheduled
   run's PR" for **one** sweep PR:
   - its subject is `audit-docs: <date> sweep`;
   - its body lists the fixes, any issue filed and §4's "Not applied" list;
   - its verdict comment records the audit in one line plus
     `Reviewed: <head sha>` (`pr-workflow.md`'s "The recipe", step 4).
   Merge it yourself on green (ADR-0004).
2. Put the fixes a human must merge into **one** separate escalation PR:
   any change to a Human-only path (`.claude/rules/adr-0004-human-merge.md`),
   which includes every ADR edit, and any move of a journal
   `pages/{history,index,routines}.md` (it changes the page's route, ADR-0006;
   `digest`'s archive moves don't count, ADR-0010). Subscribe to it and follow it until
   it merges or closes.
3. Log the session (ADR-0009). Its summary gives the verdict counts
   (CONFIRMED / CONFIRMED-BUT / WRONG), even on a no-PR run, and with no sweep
   PR also holds §4's "Not applied" list.

Done when the sweep PR has merged green, or is open and honestly escalated.
