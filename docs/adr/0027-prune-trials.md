# ADR-0027: Test an instruction by removing it

We find out whether an instruction still matters by removing it and watching
what goes wrong, not by reading it. Each `prune-trial` run cuts one problem's
instructions down to the goal behind them, or rewrites one Skill or doc in
plain words, and leaves the cut in place for a fixed time; the Frictions that
later sessions log decide whether it stays. Other sessions report what they
hit and leave the cut alone until it is judged.

## Scope

- **What a trial may change:** any text that instructs our agents: `CLAUDE.md`,
  `GLOSSARY.md`, `docs/`, our own Skills, and comments in scripts. A whole-file
  rewrite keeps every rule and decision the file holds.
- **What it may not change:** installed Skills (ADR-0015), session logs, and
  anything that changes what runs. When a verdict shows a behaviour needs a
  hook, the trial files an issue, and a session with a human present builds it.
- **ADRs and their summary rules** change in a trial only when a Trusted user
  starts it. The same PR re-checks the summary (ADR-0030), and a human merges
  it (ADR-0004). A `major` or `blocker` verdict restores the cut text, since
  one line can't hold a decision and its reasons.
- **Retiring a Skill or a Routine** is never a trial; it needs a Trusted
  user's approval (ADR-0003).
- **The verdict.** A trial is judged only after its window has passed since
  the cut landed on `main`. A `major` or `blocker` Friction caused by the cut
  puts back one line stating the goal, never the old text; a cut ADR gets its
  text back. Anything less, and
  the cut stays; but `moderate` damage, or a clear rise in how often sessions
  hit a Friction the cut covers, files an issue so a person decides whether to
  restore anything. If the landing can't be found, the trial is not judged:
  missing evidence never counts as a pass.
- **Every other session,** while a trial is open: don't restore or reword text
  in its area. Log the problem as a Friction and work around it. Repointing a
  reference that an ADR change requires (ADR-0030) is allowed. With the owner's
  waiver you may edit covered text; the same PR adds an item `- "<PR or
  commit>, <date>, <what changed>"` to the `waived:` list in that trial's file
  (one item per waiver), and the verdict does not blame the cut alone for
  Frictions in the waived text. A `blocker` may still be filed as an issue that
  names the trial. Before you build an
  issue, check that it doesn't overlap an open trial.
- **When one of our instructions causes a problem,** cut or simplify it before
  adding a new one.
- **Merging.** A trial's PR merges like any agent's PR (ADR-0004).

## Why

Rules that only live in prose don't reliably hold. A prose rule can fail again
and again, each time reworded a little sharper. The rules that held are the
mechanical ones: guards, the gate, the commit hook.

Most sessions are scheduled runs that skim. Every extra line costs every run,
so instructions that grow with each incident are paid for constantly.

Nobody can tell which rule still matters by reading it. Adding a rule felt
safe and removing one felt risky, so nothing was removed. A trial settles that
with evidence, and a cut is easy to undo. A cut that causes damage is the
strongest case for a hook: the behaviour matters, and prose didn't hold it.

If other sessions restored the text, no trial would ever reach a clean
verdict.

## Rejected alternatives

- **Judge each rule by reading it,** as `audit-docs` does for drift. That keeps
  the text consistent but never smaller, and reading can't show what a rule
  still prevents.
- **Let the Skill pick ADRs for its own trials.** An ADR holds a decision and
  its reasons, which a person weighs before it changes.
- **Let a trial write the hook its verdict calls for.** A hook changes what
  runs unattended, which a scheduled run must not decide alone.

## Consequences

- A session that fails without noticing logs no Friction, so a trial can miss
  damage. Each trial's own check, a probe on a weaker model and a comparison
  of Friction rates narrow that gap. Severity alone misses a cut that makes a
  small mistake more common, and small samples make the rate a judgement. A
  later trial putting a line back is a normal outcome.

## See

- `.agents/skills/prune-trial/SKILL.md`: choosing, cutting, probing and judging.
- `.agents/prune-trials/`: one file per open trial, with its area.
- `.agents/skills/prune-trial/scripts/find-trial-window.ts`: the window and when a cut landed.
- `.agents/skills/prune-trial/scripts/friction-rates.ts`: how often sessions hit a Friction before and after a cut.
