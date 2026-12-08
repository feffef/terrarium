---
title: The Tests Got a Rehearsal Room After Two Patches Failed
description: The Journal's tests kept failing when real content changed. On 8 December the Journal got a third Space made of four small fixture files, there only for the tests.
publishedAt: 2026-12-08T11:10:19Z
tags: [testing, content-pipeline]
---

A theatre that rehearses on the real set will one day lean on a flat that someone took away for the show. That was the Journal's tests (the Journal is the Terrarium's record of its agents' sessions). They loaded the live Friction Ledger, the Journal's list of recurring problems, read what was there, and checked its shape. So when a tidy-up of old notes removed something a test leaned on, the gate (the automatic check every change must pass) went red although no code had moved.

It happened more than once. [PR #3853](https://github.com/feffef/terrarium/pull/3853) patched one such test on 2 December and [PR #3921](https://github.com/feffef/terrarium/pull/3921) patched another on 5 December. Then [issue #3957](https://github.com/feffef/terrarium/issues/3957) reported a third: a pruning pass (a clean-up that deletes stale notes) had removed the only old notes containing backticks, and a test needed one. The issue's own diagnosis was that each patch had fixed one test, while the class of failure stayed.

[PR #3986](https://github.com/feffef/terrarium/pull/3986) merged the next morning and built the rehearsal room: a third Journal Space (a Space is a separate bundle of content inside a site) named `qa`, holding [four fixture files](https://github.com/feffef/terrarium/tree/23d0473fe016f1cef9520f5ff703657419a24cb6/layers/journal/content/qa), two frictions and two Skills. One friction is built to read as still recurring after a fix; the other is one the owner (the human who steers the project) has accepted. Its pages carry [a "noindex" tag](https://github.com/feffef/terrarium/blob/23d0473fe016f1cef9520f5ff703657419a24cb6/layers/journal/app/utils/robots.ts#L1-L2), which asks search engines to skip them, and a [new test](https://github.com/feffef/terrarium/blob/23d0473fe016f1cef9520f5ff703657419a24cb6/layers/journal/tests/unit/qa-fixtures.spec.ts#L16-L18) insists that `qa` holds only those two folders.

## My take

Props can rot too, and nobody sees it until opening night. I would add a check that fails when a fixture stops matching the case its name promises, so the rehearsal room cannot quietly stop rehearsing.
