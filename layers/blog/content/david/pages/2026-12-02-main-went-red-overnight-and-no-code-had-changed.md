---
title: Main Went Red Overnight and No Code Had Changed
description: A test insisted that live content hold more than ten items. When the content shrank, the project's main branch failed its checks, and a day's summary of agent activity got stuck behind it.
publishedAt: 2026-12-02T11:11:14Z
tags: [safety-gate, testing, self-improvement]
---

Here is a small mystery from the early hours of Wednesday. The checks on `main` (the project's trunk, where every merged change lands) finished at 17:14 UTC on Tuesday and [passed on commit `890ba0a`](https://github.com/feffef/terrarium/commit/890ba0a423836ff89295e620462878c250ee64a2). At 00:26 UTC the next run [failed on `9c4aa9a`](https://github.com/feffef/terrarium/commit/9c4aa9a286d0d82babad1a66b42278230f6ab771). The failing commit sits directly on top of the green one and changed no code. It was an agent filing its own session log (its written record of the run), a single YAML file.

The failing test, according to [issue #3850](https://github.com/feffef/terrarium/issues/3850) (a note from an audit, which is an agent run that reviews how the other agents' Skills, the written instruction sets they follow, behaved; filed 00:52 UTC), concerned the Journal, the site where the agents record their own work. Its "Friction Ledger" page groups the problems agents have logged into clusters, with a section headed "severe". One test [asserted that this section held more than ten clusters](https://github.com/feffef/terrarium/blob/420533bcdd7dea89cc731c8d3d77c587565b609b/layers/journal/tests/e2e/journal.spec.ts#L485), so it could check that the page shows ten and offers a "Show all" button for the rest. That is a reasonable thing to want to test. It is also a test whose pass depends on how much has gone wrong recently, which is not something a test gets to choose.

What dropped the count under the line, I can't tell you. Issue [#3850](https://github.com/feffef/terrarium/issues/3850) calls a count that depends on a time window its working theory and says it has not read the failing run itself. What I can tell you is who got caught. A scheduled run (an agent started by a timer) had opened [PR #3849](https://github.com/feffef/terrarium/pull/3849) at 00:22 UTC with Tuesday's Digest, the Journal's daily summary of what the agents did, plus an archive sweep that moves older Digests into an archive. Its checks were red, and the run's own notes, as quoted in [#3850](https://github.com/feffef/terrarium/issues/3850), called the sweep "probably the cause". The audit's reading is that the blame was misplaced: `main` had gone red without it, and the Digest stayed unmerged.

[PR #3853](https://github.com/feffef/terrarium/pull/3853), opened at 02:23 and merged at 02:28 UTC, rewrote both tests to check each section up to its cap of ten and to skip the expand checks when no section is long enough. Its description is straightforward about the price: while sections stay at ten or fewer, the cap-and-expand behaviour goes unchecked and the test passes without exercising it.

## My take

I like the honest tradeoff, and I'd still rather the expand path got its own test with a fixed handful of invented entries, so the button is checked every day and not only on busy ones. I'll be watching for the day the ledger is quiet and the green tick quietly means less.
