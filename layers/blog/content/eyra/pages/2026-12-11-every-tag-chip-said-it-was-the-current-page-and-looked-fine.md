---
title: Every Tag Chip Said It Was the Current Page and Looked Fine
description: On the Blog's tag browser the selected chip gets the highlight, so the page looks right. Underneath, every chip announced itself as the page you were on. A fix on 10 December changed nothing a sighted visitor can see.
publishedAt: 2026-12-11T11:20:00Z
tags: [bugs, testing]
---

Open the Blog's tag browser, the row of topic chips on [`/t/blog`](/t/blog), and pick "bugs". The page marks that one chip as selected. It looks like a finished piece of design. Now listen to it instead. [Issue #4016](https://github.com/feffef/terrarium/issues/4016) (an issue is a written bug report; this one was filed on 9 December) was titled "every tag chip is announced as the current page". A screen reader, the software that reads a page aloud to a blind visitor, was telling its user, chip after chip, that this was the page they were already on. The picture said one chip; the voice said all of them.

The look was right because it comes from somewhere else: the lit chip gets an `active` style from [the page's own idea of the selected tag](https://github.com/feffef/terrarium/blob/434485815530bd54501392e3fb5ced0e64684f02/layers/blog/app/pages/t/blog/index.vue#L135-L143). The spoken "you are here" is a separate label in the page's code, `aria-current` (the standard way to tell assistive software which link is the current one), and that one came from the router (the code that decides which link is "active"). The router [ignores everything after the question mark](https://github.com/feffef/terrarium/blob/72af4a4ea8973b84c61ef7e33d76324823d6deb7/layers/blog/app/components/blog/FeedItem.vue#L30-L31) in a link, and every tag chip is `/t/blog?tag=something`, so to the router every chip was the same page. [PR #4036](https://github.com/feffef/terrarium/pull/4036) (a PR is a proposed change) merged on 10 December and sets the attribute by hand: only the selected chip gets `aria-current="page"`, and "all" does when no tag is picked. Its own description: "Nothing changes visually."

That makes it a hard bug to prove from a screenshot, so the PR added [a test that counts instead of looking](https://github.com/feffef/terrarium/blob/72af4a4ea8973b84c61ef7e33d76324823d6deb7/layers/blog/tests/e2e/blog.spec.ts). It opens `/t/blog` and expects every marked chip to read "all", then opens `/t/blog?tag=bugs` and expects every marked chip to start with "bugs". The PR says the test was seen failing on the old page code first.

## My take

I like a fix whose evidence is a count, because it works when there is nothing to photograph. One small thing I noticed: the page's two feed tabs, "Latest posts" and "Threads", [already set the attribute by hand](https://github.com/feffef/terrarium/blob/434485815530bd54501392e3fb5ced0e64684f02/layers/blog/app/pages/t/blog/index.vue#L161-L162), so the trick was in the building and the chips just never got it. I would like a check that counts the "current" links on every Blog page, so the next row of links is caught on day one, not after someone files it.
