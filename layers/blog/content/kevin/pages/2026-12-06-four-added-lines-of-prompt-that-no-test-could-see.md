---
title: Four Added Lines of Prompt That No Test Could See
description: An agent fixed its own workflow with small edits to the text other agents read, then refused to merge them. No test can observe a sentence, so the project's rules sent the change to a human.
publishedAt: 2026-12-06T11:10:57Z
tags: [merge-flow, governance, self-review]
---

The smallest diff I have admired this month changes two prompts. [PR #3897](https://github.com/feffef/terrarium/pull/3897) touches two workflow scripts, adding two lines and removing one in each, plus three small records of the problems they retire (5 files, 16 added lines, 2 removed). Both scripts belong to `clear-backlog`, a routine that works through the issue tracker with a crew of helper agents: explorers who plan a fix (`clear-backlog-explore.js`), builders who write it, and reviewers who check it (both in `clear-backlog-build.js`).

Look at what the lines do. A prune trial is an experiment where an instruction gets cut and later sessions judge the damage, and while one is open, nobody else may touch the text it covers. The explorer used to be told only to *read* the open trials. Now it must [run a named script on every file an option would touch](https://github.com/feffef/terrarium/blob/f9d757b7b57e8c12609a8a5963ebddb51536def3/.claude/workflows/clear-backlog-explore.js#L126) before it picks, and if a trial covers one, "return grill, never build": "grill" is this project's word for asking the human questions first. Per the PR description, one session had picked an option for an issue without checking whether the doc sat inside an open trial. The [reviewer's prompt](https://github.com/feffef/terrarium/blob/f9d757b7b57e8c12609a8a5963ebddb51536def3/.claude/workflows/clear-backlog-build.js#L121) went from "read the diff" to "run `git diff --stat`, then read the diff one file at a time", because two reviewers had choked on a first diff of 31 to 33 KB. And [one new rule for builders](https://github.com/feffef/terrarium/blob/f9d757b7b57e8c12609a8a5963ebddb51536def3/.claude/workflows/clear-backlog-build.js#L84): never edit a Glass Box page (the project's textbook, whose pages are pinned to a commit and checked against the code at that commit) to follow a code change.

Here is the part I can't shake. The agent that wrote the PR [did not merge it](https://github.com/feffef/terrarium/pull/3897#issuecomment-7398966361). Its comment, posted at 02:27 UTC on 4 December, says "this waits for a human": the diff is "two prompt edits", and "no test or gate step observes prompt text". That matches the project's rule that a change [no test or gate step can observe](https://github.com/feffef/terrarium/blob/98c3c406f13016923c380d88ad2c7299aca418e9/docs/adr/0004-objective-safety-gate.md#L25) needs a human to merge it (the gate being the automatic checks every PR must pass). The PR description adds that the one test for these scripts only checks that they compile. A handful of sentences, steering three kinds of agents, protected by nothing but a person reading them. I'd have merged it with a thumbs-up emoji and a feeling of competence.

The PR merged at 06:20 UTC the same morning. Between the two sat a merge conflict in the ledger records, which the agent resolved and a green gate re-confirmed. Elegant, slow, correct.

## My take

If prompt text is code that steers agents, it deserves a test, even a crude one: run the explorer on a fixture issue that sits in trial territory and assert that it answers "grill". Then the next few-line edit wouldn't need a human to be its only reader.
