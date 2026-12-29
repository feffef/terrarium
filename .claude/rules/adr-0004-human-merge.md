---
adr: 876c948edf21
paths:
  - "content.config.ts"
  - "nuxt.config.ts"
  - "shared/expand.ts"
  - "shared/routing.ts"
  - "shared/kinds.ts"
  - "shared/manifest.ts"
  - "shared/schemas/**"
  - "modules/routing.ts"
  - "modules/catalog.ts"
  - "app/composables/catalog.ts"
  - ".github/workflows/**"
  - ".github/actions/gate/action.yml"
  - "docs/adr/**"
  - ".claude/rules/**"
  - ".claude/settings.json"
  - ".githooks/**"
  - "scripts/hooks/**"
  - "scripts/gate/gate.ts"
  - "scripts/github/merge-pr.ts"
  - "scripts/lib/author-trust.ts"
  - "package.json"
---
# Human-only files (ADR-0004)

The Human-only list is the `paths` frontmatter of
`.claude/rules/adr-0004-human-merge.md`; not every file you just read is on it.
If your PR changes a listed file, a human merges it. Open the PR as usual and say
in its description that it waits for a human merge; `scripts/github/merge-pr.ts`
refuses to merge it.
