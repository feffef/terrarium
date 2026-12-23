---
name: digest
description: Bring the Journal's front pages up to date — write and fact-check a Digest for each closed UTC day (from git + session logs), sweep aged-out Digests/sessions from `current` to `archived`; the index overview refreshes itself live — then open one gated PR and merge it once the safety gate is green.
disable-model-invocation: true
---

# Digest

Bring the Journal's front pages up to date: write a **Digest** per closed UTC
day — a short, human **catch-up** on everything that happened across the
Platform that day — and archive aged-out content. The index overview refreshes
itself (step 4). A thin, tested helper (`.agents/skills/digest/scripts/digest.ts`) does the
deterministic gathering; **you write the prose**.

Digests land through an ordinary gated PR, never the `log-session`
direct-to-main path (ADR-0010).

## 1. Get on a working branch

CLAUDE.md's "Stay on the branch your session started on" rule.

## 2. Find the days to write

```
pnpm exec tsx .agents/skills/digest/scripts/digest.ts list
```

It prints the **closed** UTC days (midnight UTC has passed; today is never
listed) that have activity but no digest, oldest first. An empty list means no new Digests — skip to step 5;
the archive sweep still runs.

Done when you hold the list of days to author.

## 3. Write one Digest per day

Before the first Digest you save, read `layers/journal/GLOSSARY.md` and
`docs/adr/0010-digests-derived-append-only-journal-pages.md` in full.

For each listed `<date>`:

```
pnpm exec tsx .agents/skills/digest/scripts/digest.ts gather <date>
```

The JSON gives you `prs` (merged/referenced), `otherCommits` (direct-to-main
work), `sessions` (goal/outcome/status, frictions, learnings, ideas), and a `rollup`.
`prs` holds only number and title: for what a PR changed, run
`pnpm exec tsx scripts/git/list-recent-prs.ts --since <date> --diff` and keep
the PRs `prs` lists.
Above ~20,000 characters `gather` writes the JSON to a file instead (default
`digest-gather-output.json` in the temp dir; `--out PATH` overrides) and prints
its path; Read that file.
Take a day's numbers from `gather`, in a dry run too, never from session-log
filenames: it cuts days by each session's UTC `endedAt`. Write a short catch-up
and save it to `layers/journal/content/current/pages/digests/<date>.md`:

```markdown
---
title: Digest — <date>
summary: "<one plain sentence: what happened today — this feeds the index preview>"   # keep the quotes: a colon in unquoted text breaks the YAML
---

# <weekday and date, e.g. Friday 27 November 2026>

<1–3 short paragraphs: what changed and why it matters. Link inline by number:
PRs as [#22](https://github.com/feffef/terrarium/pull/22), issues as
[#2](https://github.com/feffef/terrarium/issues/2).>

**Also shipped:** [#22](…) tests for page links · [#21](…) review of recent problems

**Blog:** [Eyra — Post title](/t/blog/eyra/2026-11-19-post-slug) · [Karen — Post title](/t/blog/karen/2026-11-19-post-slug)

**Sessions:** 3 (all completed) · **Problems noted:** 5 (2 minor, 3 nit) — worst: <one line>.
```

The **Blog** line links each post whose file is dated `<date>` and was touched
by that day's PRs (`layers/blog/content/<persona>/pages/<date>-*.md`), labelled
with the Persona's name and the post's front-matter `title`, at
`/t/blog/<persona>/<file name without .md>`. No post, no line. Keep Blog posts
out of the opening paragraph.

**Goal: someone who knows software but not this project understands what
happened and why it matters.**

- Plain English. Name things by what they do ("the docs check"), not by project
  names (`audit-docs`, Tenant, prune trial, Friction), files, scripts, ADRs or
  git commands.
- 100 to 250 words of narrative, not a changelog; about 100 for a quiet day.
  The `summary` must read clearly on its own.
- Each PR appears once: interesting work in the prose, routine work (yesterday's
  digest, an uneventful clean-up) in **Also shipped**. Include a session's
  `learnings` or `ideas` only if a reader would care.
- Report the problems sessions hit, as a severity tally plus the worst 1-3: the
  Journal exists to show this.
- **The first ~10 words of the opening paragraph are plain prose, with no
  backticks, links, bold or italics**: `digestBodySnippet()` in
  `layers/journal/tests/e2e/journal.spec.ts` matches them as rendered text
  (issue #903).
- **Say how often a job runs, that it is "scheduled", or what time window it
  covers, only if a PR body, a session's kind, or the job's own Skill or code
  says so**; otherwise leave it out. A session goal, a PR title or "Scheduled" in a session summary doesn't
  count.

Issue and PR links can be built from numbers; issues active that day are
optional extra material.

**Then fact-check each Digest.** Spawn a fresh read-only subagent (`model:
"sonnet"`) per saved Digest. Give it the path and the time-window rule above; a claim
that breaks that rule is `wrong`, not `unverifiable`. It
checks every factual claim against its primary source (merge diff, PR and linked
issues, the day's commits; git alone if GitHub is unavailable) and returns claim
· source · `ok` / `wrong` / `unverifiable`. Where a change landed follows the
files touched, not a title or goal; human or agent follows the authorship marker
(ADR-0017), not the login; a count follows the command that produces it. End the
brief with the standard asks (CLAUDE.md, "Every subagent brief"). Fix every
`wrong` claim; keep an `unverifiable` one.

Done when every listed day has a `<date>.md` whose `summary` is set, whose body
leads with narrative and carries the skim footer, and whose fact-check has no
unfixed `wrong` claim.

## 4. The index refreshes itself

The Space landing (`/t/journal/current`) is a live dashboard that queries this
Space's collections at request time (`layers/journal/GLOSSARY.md`, "What lives
where"), so a new Digest appears with no `index.md` edit. Edit `index.md`'s
editorial intro (its Markdown body, above the dashboard) and title/description
only when the standing introduction should change, never to add a per-run
overview or digest list (ADR-0010).

Done when you have confirmed the new Digest(s) will show — no index edit is needed.

## 5. Archive aged-out content

Run the retention sweep so the `current` Space doesn't keep growing (issue #672):

```
pnpm exec tsx .agents/skills/digest/scripts/archive-journal-content.ts --write
```

This `git mv`s the Digests and session logs outside the retention budget (the
newest `RETAIN_DATES` dates of each kind, in the script) from `current` to
`archived`, preserving history; every other Journal Collection is untouched.
The script never commits; its moves ride this run's commit/PR (step 6). Run it
on **every** invocation, not only on days that produce a new Digest: this Skill
is the sweep's only scheduled trigger.

Done when the sweep has run (even a no-op day, reported as such) and any moves
it made are staged for the commit below.

## 6. Commit, review, push, open one gated PR — self-merge on green

Commit the new Digest(s) and this run's archive sweep together (a backfill of
several days, plus the sweep, rides one commit/PR). Keep the PR description in
sync with its contents (`docs/agents/pr-workflow.md`) and include the
fact-check tally ("N claims checked, M fixed, K unverifiable" — list any
unverifiable ones).

Run the `code-review` Skill on the Digest PR before you open it, with the args
`verdict-line.ts --review-call` prints (a Digest adds a file, so it is never a
simple change); the step 3 fact-check does not replace it.

Then follow `docs/agents/pr-workflow.md`'s "Closing a scheduled run's PR".
The diff may hold only Digest pages under
`layers/journal/content/current/pages/digests/`, the Journal index's editorial
intro, and the `current` → `archived` moves step 5 makes. If anything else
rode into the PR, do **not** run `merge-pr.ts`; leave it open for a human
(ADR-0003).

Done when the PR has **merged with a green gate**, or — in the escalation
cases above — is open and honestly awaiting a human.
