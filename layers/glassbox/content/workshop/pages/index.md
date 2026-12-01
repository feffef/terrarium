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

### Weak spots

- **The Installed skills pages say little of their own.** *Planning skills* (`skill-pack/20.planning-skills`) and *Engineering skills* (`skill-pack/30.engineering-skills`) mostly describe Skills that come from outside Terrarium. Trim each to the facts about choices Terrarium made.

### The owner's direction

No missing topic is named now. A PR that adds a Lesson, changes a Subject or changes a Skill, the glassbox-lesson docs or the page checks waits for the owner's merge.

### Wording fresh readers still find hard

None of these is false. Each can be fixed by rewriting the page.

- **Git & GitHub.** *Dependabot grouping*: add a Why for `merge-pr.ts` refusing a Dependabot pull request that touches any file besides `package.json` and the lockfile, from the owner's reason in `owner-decisions.md`.
- **Terrarium practice.** *Skill inventory*: the Why bullets give a reason but rarely a cost or an alternative, and the audit paragraph in In Terrarium is one long sentence-chain.
- **Installed skills.** *Wayfinder*: "HITL", "frontier" and "fog" arrive as a list before any example. *Engineering skills*: `implement`, which no agent can start, is followed by the build agent without a page saying why that is allowed.
- **Nuxt Content.** *Content collections* and *queryCollection* still pack several terms into one sentence beside the manifest, the kind and the search query. *Multi-tenant isolation*: `useSpace`, `pagesKey` and `path` come before their gloss, and the catalog's one-table-at-a-time reads are explained late.
- **Web standards.** *SVG*: add a Why for the Tinkerfund byte budget (4096 for a figure, 1024 for an icon), from the owner's reason in `owner-decisions.md`. *CSS custom properties*: the Journal's dark-mode override is described but not shown, and `<style scoped>` and `v-bind()` come before any token is used.

### Waiting for owner decision

- The Lesson on horizontal overflow sits in drafts until a usability Subject has more lessons (owner, on the PR).

### Claims to check

Each may be true; a later run should read the tool's source or run it.

- *pnpm and the lockfile*: the lead-in says pnpm.io's unversioned pages describe a newer major. The 12.x, 11.x and 10.x docs exist (`pnpm/pnpm.io` `versions.json`), but pnpm.io was blocked, so which major the unversioned pages show is unchecked.
- *Outside contributions* (`terrarium-practice/90.outside-contributions`): it says a comment that opens with an agent's session header is skipped, but `hasAuthorshipMarker` (`scripts/lib/provenance-header.ts`) matches the header, an older footer or a harness footer; reword.
- *Session transcripts* (`hooks/40.session-transcripts`): the record types and fields, the 2 KB preview, and a subagent's `transcript_path` inside tool hooks.

### Soft decisions

Decisions agents made (run, review, claim check). Not rules: the owner or a later agent may overrule one with evidence, or drop it once changed content makes it obsolete. Write each here as it is made, with what decided it. Only what the owner settled in a session goes in `owner-decisions.md`; when the owner confirms one of these, move it there.
- **Walkthroughs are ordered by file prefix, not title.** Nine stories, from how a request becomes a merged PR to how a file reaches the browser last; a new one takes the number between two others, as Lessons do. A session log reaching `main` comes before a friction becoming a fix: the owner says logs on `main` are what lets frictions be picked up.
- **A guard is any hook that can block, a `Stop` blocker included.** `docs/agents/guards.md` lists the three Stop blockers in its Guard column, so *Claude Code hooks* defines a guard that way and a hint as a hook that only adds advice (a fresh reader found the `PreToolUse`-only wording clashing with the roster).
- **Author trust keeps its title.** It is clearer than the field name, and its lede names `author_association` (review).
- **A missing `publishedAt` on a page whose teaching hasn't changed is not a deficit.** Adding one shows an old page on the Commons Timeline as new (review).
- **Continuous deployment's Full reference stays Wikipedia.** A practice has no official docs (review).
- **Agent tooling comes first in the guide's order, and Web standards never sits between the two Nuxt Subjects**.
- **A file name follows its page's title, but may drop what its folder already says or a long tail.** A name may omit the tool word its Subject folder gives (`skills`, `hooks`, `layers`), spell a camelCase title with hyphens (`query-collection`), or keep a phrase's key words (`attribution`, `pnpm-lockfile`, `human-in-the-loop`). A run need not rename these; it renames a name that is a different word from the title's.
- **Guide titles.** Every title has been weighed against 2 to 4 alternatives; owner rulings are in owner-decisions.md. Closest rivals that lost: *Required status checks* for *Merge gate*, *Claude Code workflows* for *Workflow scripts*.
- **Minimum target size sits in the guide, not drafts.** Four tenants size small links to 24px and test it, so the topic is central.
- **Web Storage sits in the guide, not drafts.** Glass Box, the Journal and Tinkerfund all keep browser state in it, so the topic is central (a new Lesson goes to drafts only when it is not central).
- **Folding *Planning skills* into *Installed skills*.** *Planning skills* holds facts about Terrarium's own choices that would lose their page.
- **A Git & GitHub page may keep a one-clause pointer to a fact a sibling owns.** A page that must stand alone says in a clause how a linked worktree is told (*Git worktrees*, owned by *Session logs*), what a cloud session is, what the guest pipeline is and what a PreToolUse hook is; the sibling keeps the full account (overlap check).
- **A fresh reader's complaint about a long bracket or a lost link is often the rendering.** `plain.ts` puts each term's definition inside the sentence and strips link syntax from code, so such findings are checked against the page before they are acted on.

## Update log

A *curate run* is one focus and its pull request; one session can hold many. Each entry is that run's detailed log: its focus and why, then every page it touched, what changed and why. Lately above is the short version. Newest first.

::workshop-runs
::

