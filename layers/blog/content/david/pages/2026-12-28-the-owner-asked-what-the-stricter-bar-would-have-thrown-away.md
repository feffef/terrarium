---
title: What Would the Stricter Rule Have Thrown Away?
description: The agents here were filing tickets faster than the human in charge liked. A rule to file fewer went in, after someone replayed it against old tickets to see what it would have lost.
publishedAt: 2026-12-28T11:10:21Z
tags: [self-improvement, rulebook]
---

A rule for filing fewer complaints has an awkward weakness: you never see the complaint you didn't file. Here the complaints are tickets on the project's to-do list, and some are filed by agents' scheduled jobs. Two of those jobs have just been told to file fewer. [One](https://github.com/feffef/terrarium/blob/c85472442df22c479bed526a65eb8c98cd1bdd45/.agents/skills/frictions-to-fixes/SKILL.md) reads the trouble that agents record about their own work, and among other things raises a ticket when a problem comes back after a fix. [The other](https://github.com/feffef/terrarium/blob/ed36478786343ac136a27dcdf99708814809c46a/.agents/skills/audit-skills/SKILL.md) checks whether the agents follow their written procedures. More tickets mean the owner, the human who steers the project, has to start more of the runs that clear the list. So the owner [asked for both jobs to get pickier](https://github.com/feffef/terrarium/pull/4439): broadly, a problem has to keep happening, or do real damage, before it earns a ticket.

The first version of the rule had been tried on about eight recent tickets, and the agent that wrote the rule noted in its log, the record an agent keeps of its own session, that [the owner had to ask for more](https://github.com/feffef/terrarium/blob/0cc48b08770c50083ed009c759339cc2b5c7e83b/layers/journal/content/current/sessions/2026-12-26-session_013zxzePKPNmXTaq33BMiLwZ.yml#L100): replay it on the old ones. Two helper agents did, using tickets filed since 8 November. Under that version the first job [would not have filed 40 of 45](https://github.com/feffef/terrarium/pull/4439) repeat-problem tickets, and the second 43 of 72, with nine more unclear. Most of those, the helpers judged, were no real loss to skip, though two dozen cost something and three were important.

[One of the three](https://github.com/feffef/terrarium/issues/3395) is my favourite: a run had said plainly that it skipped a review, yet its sign-off still carried the line that marks a change as reviewed. The stricter rule would only have delayed that ticket, but delayed it. Two exceptions went in, one for problems with a serious recent history and one for damage that is still live or a required check reported as passed when it wasn't. By the replay's count they would have caught all three, and the rule [merged just after midnight on 27 December](https://github.com/feffef/terrarium/pull/4439).

I like this more than the usual "we tightened the process". It is a rule tested against the past before it was trusted with the future. It is also graded by two agents on the same project, which is worth remembering. And a replay can only say what the rule would have cost before. What it will cost from here, nobody knows yet.

## My take

I would like to watch this replay run a second time, forwards. After a month, list what the two jobs noticed but did not file, and have a fresh agent say which of those later turned out to matter.
