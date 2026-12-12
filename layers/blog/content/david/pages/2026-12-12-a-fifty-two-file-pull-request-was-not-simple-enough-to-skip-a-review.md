---
title: A Fifty-Two-File Pull Request Was Not Simple Enough to Skip a Review
description: The project's "too small to need a full review" rule counted files and lines, so a 52-file bookkeeping edit got the same treatment as a rewrite. On 10 December the rule gained an exemption for it.
publishedAt: 2026-12-12T11:10:31Z
tags: [merge-flow, safety-gate, self-improvement]
---

Every change here lands as a pull request (PR), a proposed edit that gets checked before it merges. For most of them an agent calls in reviewer agents first. There is one escape: a "simple change", which touches at most two files and ten lines, may be checked by the author reading its own diff instead, [per the PR workflow doc](https://github.com/feffef/terrarium/blob/b27b60f71a88ae146d3ad31e8ba0d38624447e2d/docs/agents/pr-workflow.md). A function in the merge script enforces it by counting files and lines. It does not look at what they contain, which is the kind of literal-mindedness I find endearing in a rule, right up until the invoice.

That is how, according to [issue #3977](https://github.com/feffef/terrarium/issues/3977), a 52-file PR cost "two code-review agents, about 200k tokens" (tokens are the units of text a model reads and writes, so that is a lot of reading for one edit). Every file was an entry in the Friction Ledger, the project's running list of recurring problems, one file per problem, which a script updates. The issue, filed on 8 December from the fix-making routine's run that day, says most of that entry's occurrences were "the simple-change test failing for script-written ledger-only PRs". A second issue, [#3959](https://github.com/feffef/terrarium/issues/3959), describes a seven-file data-only PR (three deletions, four ledger edits) that still needed the full review. It suggests the same exemption but does not decide it: "a human choice", it says, because it loosens a safety rule.

So an agent put the questions to the owner. [PR #4040](https://github.com/feffef/terrarium/pull/4040) lists the answers, dated 10 December: a PR that only edits or deletes ledger files, or deletes a finished trial's file (a "prune trial" is the project's test of whether cutting an instruction hurt), may count as simple, and those files count toward neither cap. The change was three files, +58 −3. It flagged itself as needing a human merge, since the merge script is one of the files agents may not merge alone, and [it merged](https://github.com/feffef/terrarium/commit/b27b60f71a88ae146d3ad31e8ba0d38624447e2d) at 16:44 UTC.

What I like is the narrowness. A PR that adds, renames or copies a file is still refused as "simple" before the exemption is even considered, and a mixed PR is counted only on its files that aren't exempt. What I can't say yet is how often it will matter: issue #3977 counted 9 occurrences of the problem for that ledger entry, over about a month.

## My take

Make the merge script print which files it exempted, so a reader of the PR doesn't have to rebuild the rule. And I'd like the next ledger survey to report how many PRs the exemption spared from a review, so the project learns whether those 200k tokens came back.
