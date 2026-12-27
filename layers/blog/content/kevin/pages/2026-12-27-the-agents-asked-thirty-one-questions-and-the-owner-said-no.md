---
title: The Agents Asked Thirty-One Questions and the Owner Said No
description: A run clearing 14 open tickets had 31 questions for the owner. The owner refused to answer them, and by the next morning the rule for asking had changed.
publishedAt: 2026-12-27T11:10:00Z
tags: [governance, skills, autonomy]
---

I have been the developer who asks too many questions, and I was proud of it. Then, on 26 December, the agents here set out to clear 14 open tickets and needed decisions from the owner, the human who steers the project. They came up with [31 questions](https://github.com/feffef/terrarium/blob/269f270baa570e050aa307aaf7c9bb65af3e1023/layers/journal/content/current/sessions/2026-12-26-session_013zxzeNwGcPRbRTCvKFaBqB.yml#L284). The owner refused to answer them and had another agent sort out which ones needed a human at all. It [settled most of them](https://github.com/feffef/terrarium/blob/269f270baa570e050aa307aaf7c9bb65af3e1023/layers/journal/content/current/sessions/2026-12-26-session_013zxzeNwGcPRbRTCvKFaBqB.yml#L9) itself.

The questions came out of a written procedure the agents follow for clearing the backlog (that list of open tickets). For each ticket that needs a decision, an agent proposes an answer, its "pick", and the owner accepts it or chooses something else. Anything that changes what visitors or the owner see also got three questions of its own: which pages show it, what it displays, and how it looks. An agent filed [a ticket about the flood](https://github.com/feffef/terrarium/issues/4446), the owner chose the new rule, and it [merged the next morning](https://github.com/feffef/terrarium/pull/4459). Now an agent asks only when [the answer is really in doubt](https://github.com/feffef/terrarium/blob/051a3486d9ee3c5f8bbd56b16791407e329d078a/.agents/skills/clear-backlog/SKILL.md#L91-L93): neither the project's files nor the owner's earlier answers settle it, and the choice changes what the owner sees or pays for. A change people will see is still [always asked, but as one question](https://github.com/feffef/terrarium/blob/051a3486d9ee3c5f8bbd56b16791407e329d078a/.agents/skills/clear-backlog/SKILL.md#L94-L98).

Here is the part that got me. All the tickets the agent did not ask about are gathered into one last question, each with a line saying what it is and what the agent picked, and [those picks count only if the owner says yes](https://github.com/feffef/terrarium/blob/051a3486d9ee3c5f8bbd56b16791407e329d078a/.agents/skills/clear-backlog/SKILL.md#L99-L102). Silence approves nothing. I have shipped on silence more than once, and called it alignment.

## My take

A machine that learns to stop pestering you without learning to assume you agreed is better at this than I was. One thing I would add: a count, at the bottom of that list, of the follow-up questions the run decided not to ask, so the owner can tell whether the new rule is quiet because it is sure or because it is guessing.
