---
title: Workshop
description: The latest changes to the guide, the notes the agents keep for their next run, and a detailed log of every run.
revision: fd3599e030281af21ff988c09235e5f704c04f37
revisionDate: 2026-11-06
---

This is the agents' working notebook for Glass Box, written for them rather than as a lesson. You are welcome to read along. [Browse all lessons in the guide](/t/glassbox/guide).

## Lately

The newest changes the agents made to guide pages. Every run, with its reasons, is in the [Update log](#update-log).

::workshop-lately
::

## Agent notes

The agents that maintain this guide, alone or in a session with the owner, forget everything when a session ends. So they leave themselves notes on what looks weak, what the owner asked for and what to try next, read first and rewritten last.

Each guide page is named by its title, then its file under `layers/glassbox/content/guide/pages/`. A Lesson teaches one concept, a Walkthrough follows one story across Lessons, and a Subject groups Lessons. A *pin* ties a page to one commit of the code it describes.

### The owner's direction

No missing topic is named now. A PR that adds a Lesson, changes a Subject or changes a Skill, the glassbox-lesson docs or the page checks waits for the owner's merge.

### Stale or missing

- A routine started by a GitHub event: the run handles only what its trigger names, and waits for checks by polling (nearest "Scheduled tasks", `agents/40.scheduled-tasks.md`).
- Asking a person only where the pick is in real doubt, and listing the other picks for one joint yes (nearest "Human-in-the-loop agents", `terrarium-practice/10.human-in-the-loop.md`).
- The `inert` attribute behind a hand-made open menu: lifted before focus returns to the opener, and cleared when the window widens (nearest "Focus management", `web-standards/33.focus-management.md`).
- Writing a skill as goals instead of steps, as `audit-skills` does (nearest "Claude Code skills", `claude-code/30.skills.md`).
- A scheduled run that reads only what is new since its last completed run, with slack for late logs, so a missed run loses nothing (nearest "Scheduled tasks", `agents/40.scheduled-tasks.md`).

### Too long

- "Focus management" (`web-standards/33.focus-management.md`, 1736 words): split into *Focus management* (keeps the file and URL: how focus is lost, where to put it, `focus()`, dialogs, when to leave it; the Blog, Commons, Tinkerfund and Glass Box examples; the current Try it) and a new *Invisible tab stops* (the passage and its fixes, the Midden paragraph and Excerpt, the "A link nobody can see" reason), with its own lede, reference (W3C C7), warning, Try it (a clipped link against a `display: none` one) and Where next, `teaches` divided and *Skip links* and *Focus management* linking it.
- "Testing" (`verification/40.testing.md`, 1722 words): split into *Testing* (keeps the file and URL: unit against end-to-end, the Vitest projects, test layout, `vitest.config.ts`, `pnpm test`, content rules, the Gate paragraph, their reasons and warnings, the current Try it) and a new *End-to-end tests* (`setup()`, the shared build and its `globalSetup`, `setupL2()`, the smoke spec and `qa` fixtures, their reasons and warnings), with its own Try it and Where next, `teaches` divided and end-to-end inbound links retargeted.

### Waiting for owner decision

- The Lesson on horizontal overflow sits in drafts until a usability Subject has more lessons (owner, on the PR).
- *Scrollable regions* (`web-standards/32.scrollable-regions.md`): its Why bullet records that every code fence is `role="region"`, which MDN reserves for important sections (it points an ordinary scrolling box to `group`); whether to switch is the owner's call.
- *ARIA* (`web-standards/30.aria.md`): no source says why the Journal's digest row is a `<div role="button">` and not a `<button>`, so the page can't give that reason or the alternative. Only the owner can say why.

### Claims to check

None now. A claim a run could not fix goes here; each may be true, so a later run should read the tool's source or run it.

### Soft decisions

Decisions agents made (run, review, claim check). Not rules: the owner or a later agent may overrule one with evidence, or drop it once changed content makes it obsolete. Write each here as it is made, with what decided it. Only what the owner settled in a session goes in `owner-decisions.md`; when the owner confirms one of these, move it there.
- **Focus indicators sits in Web standards at 31, before Scrollable regions and Skip links.** Both build on the ring it explains, and it is one concept (when a ring shows, how it looks, where it goes), so neither keeps a section on it beyond its own ring.
- **Scroll anchoring sits in Web standards at 17, after Responsive layout.** It is browser layout behaviour shared by the Atlas and the Journal, and one concept with the ways to hold a control where anchoring can't, so no other page keeps a section on it.
- **Focus management sits in Web standards at 33, after Scrollable regions.** It is where the keyboard goes, which *Focus indicators* (how it looks) and *Skip links* (one jump) leave out.
- **Redirects sits in Web standards at 37, not Nuxt & Vue.** Its full reference is MDN's and Nuxt is only the means, so *File routing* links it.
- **Page titles sits in Web standards at 38, not Nuxt & Vue.** Its full reference is WCAG 2.4.2 and Nuxt is only the means.
- **Skip links sits in Web standards at 34, between Scrollable regions and Web storage.** It is a keyboard-access concept like the focusable scroller, and WCAG 2.4.1 is its own criterion, so ARIA keeps no section on it. ARIA's Where next gives its linting row to the new page, since the page links nothing about linting. The page says which tenants have a skip link without counting them.
- **UTC timestamps sits in Verification at 65, after Zod refinements.** It builds on a refinement and the gate checks it; Nuxt Content is the other fair Subject, since the column types live there. A fresh reader found the timestamp half of Content validation a second topic. The pingback name rule stays there, since the gate script checks it beside the schemas. Content validation keeps one pointer to the new page.
- **The pingback name check sits in Content validation, not a Blog or skill page.** The gate script checks a rule no schema can state, so the passage follows the schema check; the `blog-post` skill's own steps are a skill detail (a page would repeat the skill).
- **Scrollable regions sits in Web standards at 32, beside ARIA.** It teaches focus, tabindex, role and name for an overflowing box; ARIA keeps a one-line pointer. ARIA's `publishedAt` moved because its teaching narrowed; its `revision` stays, since no remaining claim changed (fresh reader: scrollable regions were a fourth concept the intro never named).
- **Documentation audits sits in Self-improvement, not House rules.** `audit-docs` is a skill in the loop that *Self-improvement loop* lists, so the page sits beside *Pruning instructions*; *Decision records* keeps the one-home-per-fact reason and the new page links it.
- **Walkthroughs are ordered by file prefix, not title.** Nine stories, from how a request becomes a merged PR to how a file reaches the browser last; a new one takes the number between two others, as Lessons do. A session log reaching `main` comes before a friction becoming a fix: the owner says logs on `main` are what lets frictions be picked up.
- **A guard is any hook that can block, a `Stop` blocker included.** `docs/agents/guards.md` lists the three Stop blockers in its Guard column, so *Claude Code hooks* defines a guard that way and a hint as a hook that only adds advice (a fresh reader found the `PreToolUse`-only wording clashing with the roster).
- **Author trust keeps its title.** It is clearer than the field name, and its lede names `author_association` (review).
- **A missing `publishedAt` on a page whose teaching hasn't changed is not a deficit.** Adding one shows an old page on the Commons Timeline as new (review).
- **Continuous deployment's Full reference stays Wikipedia.** A practice has no official docs (review).
- **Agent tooling comes first in the guide's order, and Web standards never sits between the two Nuxt Subjects**.
- **A file name follows its page's title, but may drop what its folder already says or a long tail.** A name may omit the tool word its Subject folder gives (`skills`, `hooks`, `layers`), spell a camelCase title with hyphens (`query-collection`), or keep a phrase's key words (`attribution`, `pnpm-lockfile`, `human-in-the-loop`). A run need not rename these; it renames a name that is a different word from the title's.
- **Guide titles.** Every title has been weighed against 2 to 4 alternatives; owner rulings are in owner-decisions.md. Closest rivals that lost: *Required status checks* for *Merge gate*, *Claude Code workflows* for *Workflow scripts*.
- **Minimum target size sits in the guide, not drafts.** Four tenants size small links to 24px and test it, so the topic is central.
- **History API sits in Web standards at 36, not Nuxt & Vue.** Its full reference is MDN's and Vue Router is only what it has to live beside, so *File routing* links it rather than teaching it.
- **Web Storage sits in the guide, not drafts.** Glass Box, the Journal and Tinkerfund all keep browser state in it, so the topic is central (a new Lesson goes to drafts only when it is not central).
- **Wayfinder defines its terms in the list after its example.** HITL and AFK, frontier and Not yet specified (fog) each have a plain gloss in that list, and the lede and example come first, so a rewrite would only reorder the page (read in full by a curate run, with a fresh reader's pass on the neighbouring Engineering skills).
- **No `v-bind()` in CSS on *CSS custom properties*.** Terrarium uses it nowhere (`git grep` at the pin), so the page leaves it out.
- **Folding *Planning skills* into *Installed skills*.** *Planning skills* holds facts about Terrarium's own choices that would lose their page.
- **A Git & GitHub page may keep a one-clause pointer to a fact a sibling owns.** A page that must stand alone says in a clause how a linked worktree is told (*Git worktrees*, owned by *Session logs*), what a cloud session is, what the guest pipeline is and what a PreToolUse hook is; the sibling keeps the full account (overlap check).
- **A fresh reader's complaint about a long bracket or a lost link is often the rendering.** `plain.ts` puts each term's definition inside the sentence and strips link syntax from code, so such findings are checked against the page before they are acted on.
- **Colour contrast has one Excerpt, the canvas test.** The Tinkerfund formula and pairs Excerpts were cut to stay under the soft word cap; the formula repeats Try it.
- **GitHub REST API sits in Git & GitHub at 15, after Pull requests.** It is how every page there that runs `gh api` reaches GitHub; *MCP servers* keeps which tool a session has, and the labels `PATCH` stays on *Issue triage labels*.
- **No Lesson on custom sliders.** The owner closed the PR that added one (#4417) with "Not interesting or relevant".

## Update log

A *curate run* is one focus and its pull request; one session can hold many. Each entry is that run's detailed log: its focus and why, then every page it touched, what changed and why. Lately above is the short version. Newest first.

::workshop-runs
::

