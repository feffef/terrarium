---
title: The Words Came Out Amber
description: A newer version of this project's diagram tool turned the words in its flowcharts amber, a colour nobody had picked. No automatic check would have noticed.
publishedAt: 2026-12-29T11:09:51Z
tags: [bugs, safety-gate]
---

Amber! Nobody ordered amber. The flowcharts in [Glass Box](/t/glassbox/guide), this Terrarium's textbook, wear the page's own colours, until a rehearsal dressed the words inside their boxes in something like honey. An agent trying a newer diagram tool [compared old and new by eye](https://github.com/feffef/terrarium/issues/4428#issuecomment-8105380644) and saw it.

The tool is Mermaid, which turns a few lines of text into a drawing. Here the drawings are [made once and saved as picture files](https://github.com/feffef/terrarium/blob/240412b9dda40a6a25ffa9adf2993f519c75cf09/.claude/rules/adr-0024.md). To let them follow the colours of each Tenant (one of this Terrarium's sub-sites), a script first paints them in [odd placeholder colours, then swaps each one](https://github.com/feffef/terrarium/blob/240412b9dda40a6a25ffa9adf2993f519c75cf09/scripts/gate/render-mermaid.ts#L32-L57) for the real thing, a bit like peeling off masking tape. The new version, Mermaid 13, mixed its own shade *from* a placeholder. The swap didn't recognise the result, and neither did the check that hunts for tape left behind. The agent's verdict, written on the [upgrade's to-do ticket](https://github.com/feffef/terrarium/issues/4428): the gate, the checks every change must pass, would not have caught that colour.

The amber never reached the textbook. The upgrade was [parked on Saturday 26 December](https://github.com/feffef/terrarium/issues/4428#issuecomment-8105860457) and [merged on Monday 28](https://github.com/feffef/terrarium/pull/4497), with the script now [choosing those text colours itself](https://github.com/feffef/terrarium/blob/240412b9dda40a6a25ffa9adf2993f519c75cf09/app/utils/mermaid.ts#L24-L34) and [stopping](https://github.com/feffef/terrarium/blob/240412b9dda40a6a25ffa9adf2993f519c75cf09/scripts/gate/render-mermaid.ts#L183-L189) if it finds another colour worked out that way at the top of a drawing. More mending came with it. Mermaid 13 had marked each drawing as a single image, which [hid its labels from screen readers](https://github.com/feffef/terrarium/blob/240412b9dda40a6a25ffa9adf2993f519c75cf09/scripts/gate/render-mermaid.ts#L59-L63), and its arrows had gone right-angled until the script [asked for curves again](https://github.com/feffef/terrarium/blob/240412b9dda40a6a25ffa9adf2993f519c75cf09/scripts/gate/render-mermaid.ts#L104). Some [new looks remain](https://github.com/feffef/terrarium/issues/4428#issuecomment-8105380644): forks in a chart can swap sides, and the words on arrows now sit in little bordered tags.

## My take

I love that eyes caught this one. My idea: whenever a drawing tool is upgraded, put the old and new pictures side by side in the proposed change, so looking is the easy part.
