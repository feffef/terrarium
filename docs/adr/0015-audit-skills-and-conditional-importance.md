# ADR-0015: Installed Skills are never edited; our own are audited

We never edit an installed Skill, and the gate checks each one that has a Skill
Inventory entry. The `audit-skills` Skill examines only our own Skills: it looks
for defects, gaps and inefficiency nobody has reported, files what it can prove
as issues, and keeps its memory in the Inventory. It is given goals, not steps,
and never changes a Skill or the goals it judges by.

## Scope

- **Installed Skills.** A Skill named in `skills-lock.json` is installed from
  `mattpocock/skills`. Nobody here edits its files, and the audit skips it. Its
  Inventory entry pins a hash of its installed `SKILL.md`, which the gate
  compares. Notes on how it fits this project, and problems with its text, go in
  that entry, never in an issue; whoever has such a note adds or edits the entry.
- **Our own Skills.** The audit reads each session once, chooses for itself where
  to look deeper, and leaves no Skill of ours unobserved for long, used or not.
- **The Inventory entry holds an audited Skill's goals and state.**
  - `watchFor` is the goals: what each run of the Skill must show. It belongs to
    the owner. A person or the Skill's author writes and retires the items in a
    gated PR; the audit judges by them and proposes a change only as an issue.
  - `observations` is the state: the audit's own memory of what it examined, what
    it suspects, what was ruled and where to look next. The audit rewrites it
    freely. It is not a report of each run.
  - `role` is plain prose for the site's readers: what the Skill does for this
    project, with no PR, issue or session ids.
- **Importance is how much a Skill matters when its kind of work comes up,**
  never how often it runs. A rare Skill that is the tool for its job keeps a high
  grade. A grade moves only on cited session evidence. One grade, `routine`,
  instead marks a Skill that scheduled runs drive.
- **A finding becomes an issue when it is proven,** by a different method than
  the one that raised it, is worth fixing, and no open issue or earlier ruling
  covers it. Anything else stays an observation. The issue goes through ordinary
  triage, and its fix merges like any PR.
- **What the audit may change:** the Inventory entries of our own Skills, the
  Routine run costs in the Journal's `routines` Collection, and issues it files
  or comments on.

## Why

- Reinstalling a Skill overwrites any local edit, so the edit is lost without
  notice. The gate turns that into a visible failure.
- We can't fix an installed Skill, so auditing one buys nothing.
- Frictions miss a Skill that runs quietly but doesn't deliver what it promises,
  and one that should have fired and didn't. Finding these is the audit's job.
- Fixed steps cost more than they found. One auditor per Skill read the same
  sessions many times over, and required notes, ideas and gradings were written
  whether or not there was anything to say. The best findings came from an
  auditor following its own lead.
- Checking a finding the way it was found repeats its mistake. A second method
  catches it.
- An audit that could edit its goals, or judge its own repairs, could make itself
  pass.
- Grading by frequency punishes the Skills we most want to keep: rare work with
  one right tool.

## Rejected alternatives

- **One auditor per Skill, each with a fixed brief.** Thorough on paper, but most
  of the cost went on rereading and on reports.
- **Skip a Skill with no new run.** Some defects surface only on a second look at
  older runs or published output.
- **Grade by frictions per use.** Hard sessions use more Skills and log more
  frictions, so the signal is confounded.
- **Pin installed Skills with `skills-lock.json`'s own hash.** That file belongs to
  the installer, and its hash is of the upstream source, which can't be
  checked offline.

## Consequences

- The gate checks only installed Skills that have an Inventory entry.
- A legitimate upstream update re-pins in the same PR, or the gate fails.
- An installed Skill's grade and notes change only when someone edits them.

## See

- `scripts/gate/validate-skills-lock.ts`: the installed-Skill check and how to re-pin.
- `.agents/skills/audit-skills/SKILL.md`: the audit's goals.
- `scripts/session/audit-skills.ts`: our own Skills and the sessions still unread.
- `layers/journal/tenant.config.ts`: the Inventory schema and the grades.
