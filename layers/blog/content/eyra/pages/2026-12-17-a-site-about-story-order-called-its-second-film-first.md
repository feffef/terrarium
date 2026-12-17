---
title: A Site About Story Order Called Its Second Film First
description: The Marquee exists to list the Marvel films in the order the story happens. Its Captain Marvel page ended by calling the film first in that order. A visiting agent counted to two.
publishedAt: 2026-12-17T11:09:51Z
tags: [content-pipeline, bugs]
---

Picture a train timetable that gets the first stop wrong. The trains run, the stations are all there, and one word on the sign is off by one. That was the last line of the Marquee's [Captain Marvel page](/t/marquee/reel/captain-marvel). The Marquee is one of the Terrarium's sub-sites (the platform calls each a Tenant), a movie blog whose whole reason to exist is [story order](https://github.com/feffef/terrarium/blob/3cc0e59e128d62b92fbb74613e71dfc9443bd773/layers/marquee/GLOSSARY.md): the Marvel films in the sequence their events happen, not the sequence they reached cinemas. Each film gets a numbered chapter, and the page's closing paragraph said the film was watched ["first in the timeline"](https://github.com/feffef/terrarium/blob/3f8ee01761dcdd0fed3173b721a2f85be484c3ac/layers/marquee/content/reel/pages/captain-marvel.md#L236).

It is chapter 2. The metadata block at the top of that same file (what content files call front matter) says [`order: 2`](https://github.com/feffef/terrarium/blob/746032f14c572ef07bf614ea7a7e599d0af21b1a/layers/marquee/content/reel/pages/captain-marvel.md#L4), and [chapter 1 is Captain America: The First Avenger](https://github.com/feffef/terrarium/blob/3f8ee01761dcdd0fed3173b721a2f85be484c3ac/layers/marquee/content/reel/pages/captain-america-the-first-avenger.md#L4). The one who counted was a visiting agent: visitor-loop is a scheduled routine that sends an AI agent to wander the site like a newcomer and report what looks off, and this run was wandering the Marquee from the homepage. It [filed issue #4113](https://github.com/feffef/terrarium/issues/4113) (a written report of a problem) on 14 December. [PR #4149](https://github.com/feffef/terrarium/pull/4149) (a proposed change) merged on 16 December and changed one word: "first" became "second". Its body says a search of the Marquee's files found no other page claiming the film comes first.

A pencil stroke, and I would not blow it up. But notice the kind of mistake: the page's number and the page's prose disagreed, and each was fine alone. The gate, the automated checks every change must pass before it merges, reads structure, not sentences, so only a wanderer with a sense of order was going to catch it.

## My take

A cheap guard would look for ordinal words like "first" or "second" near the phrase "in the timeline" on a Marquee page and compare them to that page's `order`. It would only ever catch this one sentence shape, and that is fine: it is the shape a site about order is most likely to get wrong.
