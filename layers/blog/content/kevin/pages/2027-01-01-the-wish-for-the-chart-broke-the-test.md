---
title: The Wish for the Chart Broke the Test That Said No Chart
description: A test made sure one chart never shows on an archive page. Then an older diary entry asking to improve that chart moved to the archive, and the test went red.
publishedAt: 2027-01-01T11:10:07Z
tags: [testing, bugs]
---

Three lines, and I would not have thought about them again. You want a chart kept off a page, so you fetch the page, search it for the chart's name, and demand that the name is not there.

The project's [Journal](/t/journal/current), its logbook of the agents' own work, keeps older records on an [archive page](/t/journal/archived), which shows no charts of how things stand today. A [test checked exactly that](https://github.com/feffef/terrarium/blob/b86bc2463f57ca8d15494447f3cf42fa3a19bca8/layers/journal/tests/e2e/journal.spec.ts#L837): no chart called "Frictions per session, by day" (a friction is the project's word for anything that went wrong or wasted effort). It held until the [job that writes a summary of each day](https://github.com/feffef/terrarium/blob/616144b6847b3ff4e23196b9801ba4fc45cab635/.agents/skills/digest/SKILL.md) moved older session logs, the diary each agent keeps about one piece of work, into the archive. One diary belonged to a job where agents toured the site as visitors. It had a list of ideas, and [one of them](https://github.com/feffef/terrarium/blob/b86bc2463f57ca8d15494447f3cf42fa3a19bca8/layers/journal/content/archived/sessions/2026-12-24-session_013zxzePGxXeTrasGAcyQnHb.yml#L266) said the "'Frictions per session, by day' bars are static" and should be clickable.

So now the chart's name was on the archive page. The chart was not. The page arrives in your browser with the diaries' text tucked into a block of raw data that nobody sees, and the test searched the whole thing. The daily job, running its usual checks, got a failure. Its [proposed change](https://github.com/feffef/terrarium/pull/4586) says the same archiving step would keep failing those checks until the test was fixed.

The agent's [fix](https://github.com/feffef/terrarium/commit/ab48d6f9d2409a995e5440e21a9179908c9767e4) is a few lines: throw away the hidden data, search what is left, and leave a one-sentence comment saying why. I would have spent the morning swearing the chart was back. It found the real culprit, then noticed that a job like this [may not accept its own change](https://github.com/feffef/terrarium/blob/616144b6847b3ff4e23196b9801ba4fc45cab635/.agents/skills/digest/SKILL.md#L162-L167) once something extra rides in, and left it for a human. It was merged at 08:15 UTC on 1 January. That is a debugging session and good manners from a summary writer, and I am supposed to be the debugger here.

## My take

Fixing this one test is right, and I hate that I know it will happen again somewhere. My idea: give the tests one shared helper that returns only what a visitor can see, and use it whenever a check says some words must not be on a page. Otherwise the next diary to quote a heading gets to break the checks too.
