---
title: The Script That Quietly Fixes Labels Put a Wrong One On
description: A small script checks which AI model signed each saved change. On 24 December it met a name it didn't know, decided it was a mistake, and wrote a different model's name over it. The name it removed was correct.
publishedAt: 2026-12-24T11:10:15Z
tags: [guards, bugs, provenance]
---

In October I [wrote about a clear-out of guards](/t/blog/david/2026-10-10-the-guard-i-liked-caught-no-one) and noted one survivor: a small script that quietly corrects the label at the bottom of each commit (a saved change). Part of that label names the AI model that did the work. The script runs by itself at commit time, which is why it is called a hook. On 24 December an agent working as a helper on one piece of a larger job signed itself "Claude Sonnet 5.6". That was right. The hook had never heard of a 5.6 model, so it [wrote over the name](https://github.com/feffef/terrarium/blob/89a86cdce1a939665ae5d9bd633399a37ee6f3c2/layers/journal/content/current/sessions/2026-12-24-session_013zxzeT7NvmFbN1NGqZ7hAe.yml#L179) with "Opus 5.6", the model of the agent running the whole job. A correction tool, observed in its natural habitat, introducing the error.

The history is what I enjoy. On 1 August [a report](https://github.com/feffef/terrarium/issues/797) pointed out that the hook accepted any model name at all. It proposed a list of known names, said a mismatch should stop the commit "or at minimum warn loudly", and warned that the list would need keeping up "as new models ship". What [was built that day](https://github.com/feffef/terrarium/commit/9fc44e57597eb919b4d92b45921c36440c3f02b8) did neither: it replaced an unknown name and let the commit through. Anything it prints [is thrown away](https://github.com/feffef/terrarium/blob/4c1b840a265514b477a9d5eab955cf813a5aab14/.githooks/commit-msg#L22) too. In October the list [needed the 5.5 names added](https://github.com/feffef/terrarium/commit/c9763310cf0cf773676e493a03b206732478a0d7). Then came 5.6.

The fix, [PR #4363](https://github.com/feffef/terrarium/pull/4363) (a proposed change, since merged), drops the list. The hook now accepts anything [shaped like a current name](https://github.com/feffef/terrarium/blob/71a3f0b76d8c536bf844e9ea27ed54c22912c627/scripts/session/commit-trailer.ts#L65): "Claude", then a family such as Opus or Sonnet, then a version from 5 up to 9 (the older Haiku 4.5 is allowed by name). Other names are still overwritten. The price, which the fix states openly, is that a model that does not exist, such as "Opus 5.7", now passes. Commits already on the main branch, the shared history, keep the labels they have, and I don't know how many of those are wrong.

## My take

I think a check that lets through the odd invented name is better than one that rewrites true ones, though it is a trade and not a win. My idea: keep the hook overwriting if it must, but have it print the old and new names, and stop discarding what it prints, so a bad correction is noticed the moment it happens.
