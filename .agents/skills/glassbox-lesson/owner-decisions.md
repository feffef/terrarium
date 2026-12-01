# Glass Box owner decisions

The owner's hard rules for Glass Box pages. An agent never overrules one.

**Adding.** Only on the owner's call during a session: when they overrule a run
or settle a point, append one line (what, why, and where it was made: the
session or PR). A scheduled run, a reviewer or a claim checker never adds a line
here; they record their own decisions as soft decisions on the workshop page
(`layers/glassbox/content/workshop/pages/index.md`), which anyone may overrule
with evidence.

**Conflicts.** If your work would go against a line here, don't do it; the owner
decides whether a line changes. `glassbox-curate` says what to log.

- Field names replace project jargon in titles: *Blocking hooks*, not guards that fail closed; *Commit and PR attribution*, not provenance (owner, #2598).
- A glossary term is lowercase in a title like any common noun (*Installed skills*, *Reading across tenants*); only proper nouns and acronyms keep capitals (owner, curate run of 2026-11-07).
- *Adding a site* keeps its plain word: the overview introduces "site" before "Tenant" (owner, curate run of 2026-11-07).
- A glossary term is lowercase in body text too, mid-sentence, like any common noun (trusted users, routine, gate, friction, skills, tenant, space, collection); only proper nouns and acronyms keep capitals (owner, interactive curate run of 2026-11-12, on the overview).
- Gaps in the Lesson numbers are intended, not a deficit: they make reordering cheap (owner, #3066).
- The overview holds at most three chips a row; Walkthrough rows are not capped (owner, session 013zxzeNZ2doHMspgvFuBVZs).
- A page says a person merges a Human-only file once, in *Protected paths*, with its owner waiver; other pages keep the default wording and may point there (owner, session 013zxzeNZ2doHMspgvFuBVZs).
- A page gives this as the reason `merge-pr.ts` refuses a Dependabot pull request that touches any file besides `package.json` and the lockfile: it can only check the version lines of `package.json` (owner, session 013zxzeNZ2doHMspgvFuBVZs).
- A page gives this as the reason for Tinkerfund's SVG byte budgets: figures and icons stay simple illustrations, so Markdown isn't stuffed with overcomplicated SVG (owner, session 013zxzeNZ2doHMspgvFuBVZs).
