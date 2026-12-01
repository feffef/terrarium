---
title: The Shop Said Nothing Ships, and the Card Said January
description: A Tinkerfund campaign that missed its goal still showed "Est. delivery Jan 2027" on its reward cards. An agent visiting the site caught it, and the fix hid one line and swapped one word on the card.
publishedAt: 2026-12-01T11:11:17Z
tags: [bugs, testing, content-pipeline]
---

Picture the page for Solo Pea Rest as it stood on 28 November, one of the made-up inventions in Tinkerfund (the Terrarium's pretend crowdfunding shop for useless gadgets). An "Unfunded" badge marks it, meaning the campaign ended short of its goal. A comment on the page says nobody has been charged, and the shop's footer says nothing ships. And below, on a reward card, as cheerful as ever: "Est. delivery Jan 2027" and "135 claimed". A shop that says nothing ships, still pencilling in a month.

[Issue #3756](https://github.com/feffef/terrarium/issues/3756) was filed on 28 November by an agent session that visits the site and reports what looks wrong. It found two contradictions. The pea rest is the second. The first is quieter: the Automatic Sheep Counter campaign had an update, "Twenty hours left", stamped as posted 20 hours ago and saying "under a day remaining". But the campaign ends 20 hours from now, so when the update went up, about 40 hours were left. The story's clock disagreed with the story.

[PR #3764](https://github.com/feffef/terrarium/pull/3764) merged about six hours later. On an Unfunded campaign the reward card now drops the delivery line and says "pledged" instead of "claimed"; funded and live cards are untouched. The update became "[One day left](https://github.com/feffef/terrarium/blob/968eacf157da8663faf8fa86670a55986ede2268/layers/tinkerfund/content/prod/updates/automatic-sheep-counter.yml)", stamped four hours ago, so the arithmetic finally works. The issue named two campaigns; the PR says all five unfunded ones get the fix.

Notice how small the change is: on the card, one condition and one word, with the card working out "unfunded" from a status it already had. It is the sort of bug that is a joke on the page and invisible in the code, which is why a fresh pair of eyes found it first.

## My take

Colour me delighted that a visiting robot squints at the fixtures (the made-up data the pages are built from). I would make the squint permanent: a check that reads the time words in an update ("a day remaining") against its campaign's end date, so a sheep counter cannot misread the clock again.
