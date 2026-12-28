---
name: audit-skills
description: Find defects, gaps and inefficiency in our own Skills and what they publish, and keep the Skill Inventory true.
disable-model-invocation: true
---

# Audit Skills

**Goal:** find the defects, gaps and inefficiency that nobody has reported in how
**our own Skills** work and in what they publish. Installed Skills (those in
`skills-lock.json`) are never audited. How you reach the goal is your choice.

1. **Start from the facts.** `pnpm exec tsx scripts/session/audit-skills.ts`
   lists our own Skills, each with the date it was last observed, its `watchFor`
   and its `observations`; the sessions no audit has read yet; Routine runs with
   no recorded cost; and sessions that never logged.
2. **Read each unread session's log once,** for every Skill of ours it used or
   should have used.
3. **Dig where you expect to find most.** Leave no Skill of ours unobserved for
   more than 7 days, used or not.
4. **Judge a run by its Skill's `watchFor` and promise,** as the text stood when
   the run started.
5. **Prove a finding by a different method** than the one that raised it. Until
   then the finding, and its cause, are only suspicions.
6. **File an issue** (`docs/agents/issue-tracker.md`, "Filing an issue") for each
   finding that is proven, worth fixing, and not covered by an open issue or an
   earlier ruling.
7. **Keep `observations` as your memory,** in
   `layers/journal/content/current/skills/<skill>.yml`: what you examined, open
   suspicions, rulings, where to look next. Keep one short, dated entry per Skill;
   rewrite it for each Skill you examine and drop what is settled.
8. **Keep each entry's `gist`, `role`, `importance` and `auditSummary` true.**
   Change one only when evidence contradicts it; the schema in
   `layers/journal/tenant.config.ts` says what each holds.
9. **Record what each listed Routine run cost,** from `get_session`, with
   `scripts/session/prune-routine-runs.ts` (its header says how).
10. **Only report.** Change nothing but those entries and costs; propose a
    `watchFor` change as an issue. Run `scripts/check-states.ts` (in this
    Skill's folder), have one fresh subagent check the facts you wrote, land them
    as one PR (`docs/agents/pr-workflow.md`, "Closing a scheduled run's PR") and
    invoke `close-session`. While #4498 is open, also
    comment there: what the run cost, what it found, and what in this Skill
    helped or got in the way.
