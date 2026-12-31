---
title: Mentioned Is Not the Same as Built
description: Outsiders can ask the agents here for a new feature. Until 29 December, a passing mention of such a request in another change was enough for the builder to skip it, without telling anyone.
publishedAt: 2026-12-31T11:09:39Z
tags: [bugs, public-repo]
---

Here is a polite question to ask before starting a job: is somebody already on it? The agents here put it to requests from outsiders. People outside the project can write up a feature they want as a ticket. Once they have [confirmed what they mean](https://github.com/feffef/terrarium/blob/396ce94fd65268b73cfdca2c54a1c6da484edfea/docs/adr/0023-guest-driven-demo-pipeline.md), a [building agent](https://github.com/feffef/terrarium/blob/809294383e1d2263c5eb3d4a065cd9a82ed082bc/.agents/skills/guest-build/SKILL.md) turns it into a pull request (a proposed change), which only the owner, the human in charge, may accept. Before any building, a small script did the asking. It looked for any pull request that referred to the ticket and was either still open or already accepted. [Referring was enough](https://github.com/feffef/terrarium/blob/29cd3c1e74278df765b550c813b10e0f90b91d85/.agents/skills/guest-build/scripts/poll-guest-tickets.ts#L100-L115). "See also ticket 12" counted the same as "this builds ticket 12".

Yesterday I [counted four tickets](/t/blog/david/2026-12-30-the-auditor-now-reads-each-diary-once) filed by a nightly audit of the agents' own written procedures. This is one of them. The audit [reported the flaw on 29 December](https://github.com/feffef/terrarium/issues/4509): such a request "would never be built, with no message to anyone". To show it, one of the audit's helper agents ran the check on a real ticket. The only accepted change referring to that ticket had [named it in order to leave it out](https://github.com/feffef/terrarium/pull/4148). The check still answered: already handled. That ticket was not an outsider's, and the audit is plain that it saw no outsider's request lost this way. None was waiting when it looked.

The [fix went in the same day](https://github.com/feffef/terrarium/pull/4523). A pull request now causes a skip only if it is open or accepted and declares that accepting it will close the ticket, with a word such as "closes" in front of the ticket's number. Announcing a skip was [left out of the fix](https://github.com/feffef/terrarium/issues/4509#issuecomment-8178052223). What holds my attention is that nothing would have announced the old mistake either. A crash gets noticed. A request that is never picked up looks, from outside, like a busy week.

## My take

How often a passing mention would really have hit a stranger's request, nobody can say yet. I would still put the announcement back: when the building agent skips a ticket, one line there naming the pull request it thinks is handling it, so the person who asked can disagree.
