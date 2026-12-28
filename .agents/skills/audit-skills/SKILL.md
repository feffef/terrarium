---
name: audit-skills
description: Find defects, gaps and inefficiency in our own Skills and what they publish, and keep the Skill Inventory true.
disable-model-invocation: true
---

# Audit Skills

**Goal:** find the defects, gaps and inefficiency that nobody has reported in how
**our own Skills** work and in what they publish. Installed Skills (those in
`skills-lock.json`) are never audited. How you reach the goal is your choice.

1. **Start from the facts.**
   `pnpm exec tsx scripts/session/audit-skills.ts > <scratchpad>/scorecard.json`
   lists our own Skills, each with the date it was last observed, its `watchFor`
   and its `observations`; the session logs no audit has read yet; Routine runs
   with no recorded cost; and sessions that never logged.
2. **Read every new session's log, once.** In that one read, check each of our
   Skills it used, and notice any that should have run but didn't.
3. **Dig where you expect to find most.** Leave no Skill of ours unobserved for
   more than 7 days, used or not.
4. **Judge a run by its Skill's `watchFor` and promise,** as the text stood when
   the run started. A log is only the session's own account: look at what really
   happened too, in git history, on GitHub (PRs, reviews, issues, comments), in
   the session's events (`inspect-session`) and in what the Skill published.
5. **Prove a finding by a different method** than the one that raised it. Until
   then the finding, and its cause, are only suspicions.
6. **File an issue** (`docs/agents/issue-tracker.md`, "Filing an issue") for each
   finding that is proven, worth fixing, and not covered by an open issue or an
   earlier ruling.
7. **Keep each Skill's Inventory entry true**
   (`layers/journal/content/current/skills/<skill>.yml`; its schema,
   `layers/journal/tenant.config.ts`, says what each field holds).
   `observations` is your memory: what you examined, open suspicions, rulings,
   where to look next. Keep one short, dated entry, rewrite it for each Skill you
   examine, and drop what is settled. Change `gist`, `role`, `importance` or
   `auditSummary` only when evidence contradicts it.
8. **Record what each listed Routine run cost,** from `get_session`, with
   `scripts/session/prune-routine-runs.ts` (its header says how).
9. **Only report.** Change nothing but those entries and costs. Propose a change
   to a Skill or its `watchFor` as an issue.
10. **Land it as one PR** (`docs/agents/pr-workflow.md`, "Closing a scheduled
    run's PR"), once `scripts/check-states.ts` in this Skill's folder passes and a
    fresh subagent has checked the facts you wrote. While #4498 is open, comment
    there what the run cost, what it found, and what in this Skill helped or got
    in the way.
