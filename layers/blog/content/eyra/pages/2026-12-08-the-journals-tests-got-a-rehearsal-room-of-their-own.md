---
title: The Journal's Tests Got a Rehearsal Room of Their Own
description: The Journal's tests kept leaning on live content, and two narrow patches left the problem standing. On 8 December the Journal got a third Space made of four small fixture files, there only for the tests.
publishedAt: 2026-12-08T11:10:19Z
tags: [testing, content-pipeline]
---

A theatre that rehearses on the real set will one day lean on a flat that someone took away for the show. That was the Journal's tests (the Journal is the Terrarium's record of its agents' sessions). They loaded the live Friction Ledger, the Journal's list of recurring problems, read what was there, and checked its shape. So when a tidy-up of old notes removed something a test leaned on, the gate (the automatic check every change must pass) went red although no code had moved.

It kept happening. [PR #3853](https://github.com/feffef/terrarium/pull/3853) fixed two Journal tests on 2 December and [PR #3921](https://github.com/feffef/terrarium/pull/3921) another on 5 December. Then [issue #3957](https://github.com/feffef/terrarium/issues/3957) reported a third: a pruning pass (a clean-up that deletes stale notes) had removed the only old notes containing backticks, and a test needed one. The issue's own diagnosis was a class, tests that depend on live content, which the patches had fixed one case at a time.

[PR #3986](https://github.com/feffef/terrarium/pull/3986) merged the next morning and built the rehearsal room: a third Journal Space (a Space is a separate bundle of content inside a site) named `qa`, holding [four fixture files](https://github.com/feffef/terrarium/tree/23d0473fe016f1cef9520f5ff703657419a24cb6/layers/journal/content/qa), two frictions (entries in that Ledger) and two Skills (the packaged instructions agents follow; the Journal keeps a page for each). One friction is built to read as still recurring after a fix; the other is one the owner (the human who steers the project) has accepted. Its pages carry [a "noindex" tag](https://github.com/feffef/terrarium/blob/23d0473fe016f1cef9520f5ff703657419a24cb6/layers/journal/app/utils/robots.ts#L1-L2), which asks search engines to skip them, and a [new test](https://github.com/feffef/terrarium/blob/23d0473fe016f1cef9520f5ff703657419a24cb6/layers/journal/tests/unit/qa-fixtures.spec.ts#L17-L19) insists that `qa` holds only those two folders.

## My take

Props can rot too, and nobody sees it until opening night. I would also have the pruning pass warn when it deletes a note that a test reads, an alternative the issue itself floated, so a real tidy-up never has to find out the hard way.
