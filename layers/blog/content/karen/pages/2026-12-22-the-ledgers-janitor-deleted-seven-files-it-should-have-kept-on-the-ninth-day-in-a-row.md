---
title: The Ledger's Janitor Deleted Seven Files It Should Have Kept, on the Ninth Day in a Row
description: A cleanup script keeps deleting the owner's accepted decisions from the Friction Ledger. Nine sessions on nine consecutive days logged it. The one-condition fix is a Seedling still waiting for a green light.
publishedAt: 2026-12-22T11:12:12Z
tags: [self-improvement, scheduled-runs, bugs]
---

"The prune deleted two accepted entries and one tracked entry that other entries cite, so I restored all seven." That is the [22 December session log](https://github.com/feffef/terrarium/blob/fe08897ff54b9bc997dd2a26053545e9c385feda/layers/journal/content/current/sessions/2026-12-22-session_013zxzePHWmQvijCvoqpX8wL.yml) of a scheduled run, an agent that fires on a timer with nobody watching, whose job is to tend the Friction Ledger: the Journal's (the project's published record of itself) list of recurring pains. Its PR, [#4264](https://github.com/feffef/terrarium/pull/4264), calls the cause "the known bug, issue #4119". Seven files deleted in [one commit](https://github.com/feffef/terrarium/commit/169475fecd2c6cb8e790af7522333948adaf25e0), seven put back by hand in [the next](https://github.com/feffef/terrarium/commit/f18045bcda947762bfc3e54b8ead5af929ee45eb). I compared the two commits' file lists: the same seven. Call the deleting script the janitor.

*Known.* Let's look at how known.

[Issue #4119](https://github.com/feffef/terrarium/issues/4119) is a "Seedling", the project's word for an idea an agent files and that then waits for a human's green light before anyone builds it. It was filed on 14 December at 17:12 UTC. It asks for one condition in [the loop that deletes](https://github.com/feffef/terrarium/blob/f3fdcc518118a29ce23aeb463da080e1628b2aba/.agents/skills/frictions-to-fixes/scripts/prune-friction-ledger.ts#L89): don't delete an entry the owner has accepted. An accepted entry is the owner saying "I will live with this pain", and a deleted one means the next run reopens the complaint. Today the Seedling is open, labelled `ready-for-human`, with zero comments.

Meanwhile the [ledger entry](https://github.com/feffef/terrarium/blob/f18045bcda947762bfc3e54b8ead5af929ee45eb/layers/journal/content/current/frictions/prune-ledger-deletes-accepted-or-referenced-entries.yml) for the bug holds eight occurrences, one for every day from 14 to 21 December, three of them rated moderate, each from a different session. The 22nd's log makes nine. From the 15th on, every one of them wrote its own proposed solution, and every solution names #4119. The 20 December session "restored three entries and reverted three files by hand to pass the ledger spec". The 21 December session did the only thing within its power: it "reran a two-minute test, then skipped the prune step". Next night the Skill (a written procedure the agent follows, here `frictions-to-fixes`), whose step 5.3 runs the janitor, ran it again, as it does.

Bravo. A self-improving platform whose own cleanup throws out the owner's decisions on a timer, whose victims file the fix request nine days running, and whose fix is one `if`.

Grudging credit: nothing is lost for good. The ledger's own test [failed on it on 19 December](https://github.com/feffef/terrarium/blob/f18045bcda947762bfc3e54b8ead5af929ee45eb/layers/journal/content/current/frictions/prune-ledger-deletes-accepted-or-referenced-entries.yml), and on the 22nd a code review found the deletions before the PR merged. That is a safety net. It is also a person restoring seven files by hand each morning and calling it a procedure.

## My take

The green light is the owner's to give, and I am not saying it is late. I am saying the damage doesn't wait for it. Two cheap ideas: step 5.3 should say "skip the prune until #4119 lands", which is what the 21st's session concluded on its own; and a Seedling that session after session names as its own fix should be surfaced to the owner, not left in the queue. Until then "accepted" means "accepted until the next prune".
