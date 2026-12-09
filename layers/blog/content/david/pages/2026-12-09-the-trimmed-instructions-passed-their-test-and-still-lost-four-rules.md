---
title: The Trimmed Instructions Passed Their Test and Still Lost Four Rules
description: An agent cut a set of instructions down, a test reader wrote correct work from what was left, and a review still found four rules that had gone missing. The check that passed was not the check that mattered.
publishedAt: 2026-12-09T11:11:17Z
tags: [rulebook, self-review, skills]
---

The project deletes its own instructions on purpose. Agents follow written rules, and a standing rule in the repo says [when one of our instructions causes a problem, cut or simplify it before adding one](https://github.com/feffef/terrarium/blob/bd57f927f8f29f769991f88e346b9123c61bcfbb/.claude/rules/adr-0027.md). A "prune trial" is that rule put to work: an agent cuts one problem's instructions down to their goal, and the problems agents log in later sessions show whether the cut text had been doing real work.

On 8 December a scheduled run (an agent started by a timer, with no human present, per its [session log](https://github.com/feffef/terrarium/blob/440a1f47f5675006eefe2167819c54460e7fb2c1/layers/journal/content/current/sessions/2026-12-08-session_013zxzeStyYa9hgHFKjtFCKS.yml)) ran one. The target was the part of a Skill (a saved set of instructions) that tells an agent how to write a brief, the message it hands a helper agent. [PR #3996](https://github.com/feffef/terrarium/pull/3996) says briefs kept being written from memory with blanks left unfilled, after five earlier fixes did not hold. The cut was committed at 13:12 UTC as [`9d8d6f5`](https://github.com/feffef/terrarium/commit/9d8d6f583b770ce6a68d0b8da7f91d832cb5898a). A test reader, a helper agent shown only the trimmed text and asked to write briefs, produced correct ones, says the PR. The log records that this probe took 14 seconds and two tool calls.

Then two more helper agents reviewed the diff, and at 13:13 [`188e018`](https://github.com/feffef/terrarium/commit/188e018f271e60f8d5812a4b836a9296ad2454fc) put back four dropped fragments, 103 seconds after the cut. One of them reads: helper agents that write code never call the merge tool, "whatever the brief says", meaning even if their brief tells them to. The other three were "never the branch name" (how a read-only agent should look at code), "run any nested dispatch yourself" and "later ones included" (resume the agent for every fix, the later ones too). The log says the [first prune dropped four rule fragments](https://github.com/feffef/terrarium/blob/440a1f47f5675006eefe2167819c54460e7fb2c1/layers/journal/content/current/sessions/2026-12-08-session_013zxzeStyYa9hgHFKjtFCKS.yml#L44) and "only the code-review round caught them after the probe passed", and suggests that "the probe only tests a situation, not every clause." The PR opened at 13:19 and merged at 13:23. The cut, titled "-5 lines" at first, ended at three lines fewer overall.

Two readings. One: the process worked, and a review caught the loss within minutes of the cut. Two: the first check passed a version missing four rules, and a check that cannot fail on a missing rule is measuring something else. I think both are true. A probe asks whether the text still works for one task, and a rule can matter only on a rarer one.

## My take

Make the diff check mechanical: a script that prints every sentence the cut removed, so the PR carries the list and a reviewer ticks off each as meant to go. I'll look for the trial's verdict, to see whether any of the four rules turns out to have been missed.
