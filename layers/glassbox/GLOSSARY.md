# Glossary — Glass Box tenant

> The Glass Box glossary: its own vocabulary (lesson, walkthrough, subject,
> excerpt, term) and its reason to exist. Platform terms it leans on (tenant,
> space, collection, …) live in the root `GLOSSARY.md`; see `GLOSSARY-MAP.md`.
> Its headings are capitalised as headings only; in prose the words are
> lowercase (root `GLOSSARY.md`).
> The spec, with its history, is
> [issue #1985](https://github.com/feffef/terrarium/issues/1985).

Glass Box teaches the concepts Terrarium is built on: Claude Code, installed
skills, Nuxt and Vue, Nuxt Content, Zod, TypeScript, testing, deploy, Git
and GitHub, and Terrarium's own practices, with Terrarium as the worked example
throughout. The name is the opposite of a black box: the terrarium is a glass
box, and the site shows its inside.

## Why it exists

To explain how Terrarium works, from a one-page overview down to one lesson
per tool or practice, and to teach the general concepts so readers can apply
them to their own projects.

## Who it's for

Developers new to these tools, and developers who know them but want to see how
Terrarium applies them without reading the source.

## Product decisions

- **A curated textbook, not a live record.** What is happening now is the
  Journal's job. Glass Box links to Journal pages and ADRs as evidence and never
  repeats them. Each page is pinned to one `main` commit (`revision`, with its
  date in `revisionDate`), so it reads like a dated edition. The `workshop`
  space is the one exception: it is a live record of the improvement skills'
  state, not part of the textbook.
- **An overview, then a reference.** The guide's landing page,
  `guide/pages/index.md`, is the overview of how Terrarium works, in plain
  words, linking the lessons for depth. It has no diagram. It links pages only
  through chips, a
  `::lessons` block after a paragraph or `:lessons[…]` ending a bullet, so a
  link in a sentence is always a `:term` or a `:file`. Past it there is no
  reading order: readers use the sidebar, where
  lessons lead and walkthroughs follow the subjects, plainly listed, none
  named a starting point while they are still being worked out.
- **Three spaces.** `guide`, at `/t/glassbox/guide`, holds the pages central to
  Terrarium that the work focuses on; `/t/glassbox` redirects there. `drafts`
  holds the rest; each may be improved and moved to the guide. A guide page
  never links to another Glass Box space; a draft may link to the guide.
  Walkthroughs sit in `walkthroughs/`. A
  two-digit filename prefix steers the order of lessons inside a folder,
  prerequisites first: pages link each other in loops, so the broader concept
  comes first and a page may link a later one in its body. Subject order and
  names come from `glassboxSubjects` in
  `layers/glassbox/app/utils/subjects.ts`. `workshop`, at
  `/t/glassbox/workshop`, is the agents' notebook, a live page of state and not
  a lesson: the Agent notes (the memory text: weak spots, the owner's direction,
  open ideas, lessons too long and the agents' soft decisions) and the Update log (one entry per
  curate run), under a Lately list of the newest run changes (the memory page's
  own left out) that the page works out itself. glassbox-update's check state is kept but not shown. It has no
  sidebar entry and no link from the guide. How a run keeps it, the word cap
  included, is in `glassbox-curate`.
- **Reading progress.** A lesson is *read* once its Where next heading, or the
  `Lessons already read` section that replaces it, has scrolled into view in this
  browser; walkthroughs and the workshop are never marked. The list lives in
  this browser only and is applied only after the page mounts,
  so the cached server render is the same for every visitor (ADR-0028). Read
  lessons get a ✓ after their title in the sidebar, where a
  subject's count reads `3/8` once any is read. A subject page ticks them the
  same way, shows a book after each unread title, and its count line reads
  `3 of 8 read` once any is read; it has no reset. Every row of a subject's
  list, the sidebar's subject rows, Where next and `Lessons already read` is one
  link across its whole width, and hovering it, or a previous or next card,
  turns the title accent-coloured. In a lesson or walkthrough, an inline link or chip to a read lesson
  shows that ✓ in place of the book. A lesson's or walkthrough's
  hand-written Where next links that are read move out of Where next into a
  `Lessons already read` section right below it (subject, title, description, ✓); Where
  next, heading included, vanishes once all are read, and the section is hidden
  while none is. Only that section holds the
  `Reset reading progress` button, which clears just that key. No sync.
- **Where to begin.** The platform homepage shows Glass Box first, beside the
  Journal, under the hero: links to the guide and the workshop, a guide lesson
  of the day and a button in, for a visitor who is new to Terrarium. Its `pages`
  are in the catalog, and reach the Commons Timeline only when they teach
  something new (`publishedAt`: writing-pages.md's Pin).

## Glossary

### Lesson
A page about one concept. It opens with a short general summary that links the
official docs, then shows how and why Terrarium uses the concept.

Its body, frontmatter not counted, has a hard word limit that fails the tests and
a soft one past which `glassbox-update` asks for a proposal to shorten it
(`glassboxLessonWords` in `page-checks.ts`). It follows one contract, which the
page frames like design 1b (`layers/glassbox/app/utils/lesson.ts`):

- a lede paragraph, then a skip line that links `[In Terrarium](#in-terrarium)`;
- `## The concept`, whose last paragraph is `Full reference: [label](url)`
  (House rules and Self-improvement lessons have none);
- `## In Terrarium`, the only section that may hold a diagram, with
  `### Why it's built this way` and `### What to watch for`. Why it's built
  this way gives each reason one
  short bullet a newcomer can follow, with no unexplained jargon. The bullet
  opens with a bold lead-in stating the reason, then says the problem, what
  Terrarium chose, and, after `The cost:`, what that costs, if anything. It may
  end with the ADR that records the decision, as `ADR-NNNN (:file[…])`, or, when
  no ADR does, with the file that holds the reason, as `:file[…]`; never a
  loosely related ADR. What to watch for warns
  about consequences for the reader, and links an ADR rather than restating
  its Scope or Consequences;
- `## Try it in your project`;
- `## Where next`, a list of 1 to 5 closest pages (a lesson is marked read when
  it scrolls into view, so it is never empty; two other pages should list each
  lesson, and fewer is a page-check warning). A row ends in the book for a
  Glass Box page and in → for any other place, the Journal included. A row's
  left label is the lesson's subject name, or `Walkthrough`, `Journal` or `Page`. Links within this
  space are bare, `[](/t/glassbox/guide/…)`, and show the target's current
  title; a Journal link keeps typed text:
  related lessons first, then optionally one Journal page as evidence. A
  lesson with no related lesson yet lists only that Journal page.

### Walkthrough
A page that follows one story across several lessons and links to them instead
of repeating them.

Its body, in `walkthroughs/`, follows one contract, which the page draws like
design 1b (`layers/glassbox/app/utils/walkthrough.ts`):

- a lede paragraph, then at most one diagram, only where the story branches or
  loops (the page shows it beside the
  stops on wide screens, held in view while they scroll, and after the last
  stop elsewhere);
- at least one numbered **stop**, each `## 1. Title`: 2–4 sentences of this
  story's part, ending in exactly one `::lessons` block of chips separated
  by `·`. A chip is a link (a lesson where one exists, a Journal page), a
  `:file` or a `:term`; each block holds at least one link or `:file`, since a
  `:term` alone doesn't count. A stop holds at most 5 chips, lessons first;
  drop a `:file` or ADR a linked lesson already cites;
- optionally `## A real case`: one dated story;
- `## Where next`, a list of at most the 5 closest pages (links as in lesson):
  lessons first, then walkthroughs, then optionally one Journal page as
  evidence.

Link a lesson by its full `/t/glassbox/guide/…` path. A lesson lists, after
its Where next, every walkthrough whose stops or A real case link it that way;
nobody writes that list.

### Subject
The folder a lesson is grouped under, usually the tool whose official docs its
*The concept* section links. A large tool may split into several subjects by
topic, as Claude Code does (**Claude Code**, **Hooks**, **Agents & automation**). **Verification** instead groups the merge gate
with the lessons on how Terrarium checks its work, whatever the tool. Terrarium's own patterns
with no official doc form two subjects: **House rules**, in the folder
`terrarium-practice/`, and **Self-improvement**, the pages on how sessions are
recorded, how the problems they report become fixes and how instructions and
skills are kept or cut, in `self-improvement/`.

A subject has a generated page at `/t/glassbox/guide/<subject>`: its name, its
lesson count, then its lessons in file-prefix order, each with its own
`description`, as a plain list. It names no starting point. A lesson's subject
chip links to it.

`/t/glassbox/guide/walkthroughs` is the same page for the walkthroughs, without
read ticks, books or a count, under a one-sentence introduction; the sidebar's
Walkthroughs label links to it, and it answers 404 while there are none.

### Excerpt
Real Terrarium code copied into a page inside an `::excerpt` block, and checked
word for word against the file at the page's `revision`. A code fence outside
`::excerpt` is an example, not an excerpt. A line that is only a comment
holding `…` (`// …`) marks code left out; the check allows a gap there.
Its `lines` range starts on the excerpt's first line and ends on its last. With
more than one gap, `lines` gives one range per run, comma-separated
(`lines="3,5-6,9"`), and each run must be exactly its range; the page numbers
each run from its own.

A page cites code only this way or through `:file`, never with a hand-written
`github.com/…/blob/…` or `/tree/<commit>/…` link (a plain link to a live folder,
`/tree/main/layers`, is not a citation), and every `ADR-NNNN` it names exists
at its `revision`. `page-checks.ts` checks every page in `pnpm test`.

### Term
A word a page expands inline, defined in Glass Box's own words. Definitions live
in the `terms` collection, each with an optional `lesson` (the guide lesson that teaches it) or, for a
term no lesson teaches, a `source` glossary, never both. A
`:term[…]` finds its entry by its `id` attribute, else by its text lowercased,
stripped of everything but letters, digits, hyphens and spaces, with spaces
turned into hyphens: `:term[Nuxt & Vue]` reads `nuxt-vue.yml`,
`:term[ADR-0004]` reads `adr-0004.yml`, and
`:term[Spaces]{id="space"}` reads `space.yml`.

## What lives where

- **`.agents/skills/glassbox-lesson/`** — how a lesson gets written;
  `writing-pages.md` there settles a page's title and the steps a lesson and a
  walkthrough share, and `owner-decisions.md` the owner's hard rules. Decisions
  agents make themselves are soft: they sit on the workshop page and can be
  overruled with evidence.
- **`.agents/skills/glassbox-walkthrough/SKILL.md`** — how a walkthrough gets
  written.
- **`.agents/skills/glassbox-update/SKILL.md`** — how the guide pages are
  brought up to date with `main`.
- **`.agents/skills/glassbox-curate/SKILL.md`** — how a session clears the
  memory page's backlog, one focus and one PR at a time; its state lives in
  the `workshop` space.
