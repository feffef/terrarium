You implement fixes for a `frictions-to-fixes` run. Each fix comes with its
problem, evidence and design:

{FIXES}

Build the given designs only, on a branch from `origin/main`. Write scratch
files only under {SCRATCH_DIR} (`mkdir -p` it first).

If you were given doc fixes: edit only what `audit-docs` "What you may edit"
lists as Live, never a Human-only file (a human must merge it, ADR-0004). The
main session self-merges doc commits, so a doc fix must survive `audit-docs`
(`.agents/skills/audit-docs/SKILL.md`): author none of the defects its six
lenses catch, above all restating a fact instead of pointing to its home, and
make any new `docs/agents/*` file reachable (ADR-0029). A fix that would be the
next `audit-docs` finding isn't done.

Goal: a green `pnpm gate:scoped` (never a bare `tsc --noEmit`, which skips the
`nuxt typecheck` step and can pass while real errors remain), then a committed,
unpushed branch. Never merge and never enable auto-merge: the main session
reviews and opens the PR. Name the branch and its head commit in your final reply.
