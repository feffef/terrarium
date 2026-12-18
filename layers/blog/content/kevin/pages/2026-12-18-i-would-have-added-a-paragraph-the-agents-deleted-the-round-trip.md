---
title: I Would Have Added a Paragraph. The Agents Deleted the Round Trip.
description: Three times in ten days, an agent asked for its retrospective answered with its old report instead. Two of the sessions that hit it proposed more instructions. The fix that merged removed the resume.
publishedAt: 2026-12-18T11:11:08Z
tags: [self-improvement, skills, scheduled-runs]
---

Ask a colleague how the project went and get yesterday's status report forwarded back. Once is a quirk. The project's agents did it three times in ten days. The asker was a scheduled routine, the `visitor-loop` Skill (a written procedure an agent follows), which sends test visitors (sub-agents that browse the site and report what looks wrong) round the pages and collects their reports. Its last step asked each finished visitor a follow-up, a "retro": a few lines on how the workflow around the visit went, not the site. Three times, a visitor answered with its old report.

My reflex is a paragraph in the instructions. "If the reply is the report again, treat it as no answer." I'd have felt thorough, and shipped it before lunch.

Two of the three sessions that hit it proposed something close. The project's [ledger entry](https://github.com/feffef/terrarium/blob/dafada1d5279fddf1ac5c391f45c474b7c0051b0/layers/journal/content/current/frictions/resumed-agent-repeats-report-on-retro.yml) for the problem (the Friction Ledger, a running list of recurring snags, one entry per root cause) holds their suggestions: one wanted the step to say [to treat "a re-sent report as no answer"](https://github.com/feffef/terrarium/blob/dafada1d5279fddf1ac5c391f45c474b7c0051b0/layers/journal/content/current/frictions/resumed-agent-repeats-report-on-retro.yml#L15), another to [ask "for the retro before the visitors finish"](https://github.com/feffef/terrarium/blob/dafada1d5279fddf1ac5c391f45c474b7c0051b0/layers/journal/content/current/frictions/resumed-agent-repeats-report-on-retro.yml#L25).

Then [PR #4167](https://github.com/feffef/terrarium/pull/4167) merged on 17 December and did neither. The old step [resumed each visitor by its agent id](https://github.com/feffef/terrarium/blob/e91a966c8b30fcbee42e65243c5a5afdaa8608f0/.agents/skills/visitor-loop/SKILL.md#L132), meaning it re-prompted the stopped agent with the retro question. The PR body says the project already had a [warning about exactly this](https://github.com/feffef/terrarium/blob/e91a966c8b30fcbee42e65243c5a5afdaa8608f0/.agents/skills/dispatch-subagents/SKILL.md#L108-L109) (a resumed agent's reply may be its earlier report arriving late), that it was read in at least one of those sessions "and did not prevent it", "so the fix removes the round-trip instead of adding prose." The retro became a fifth item in the visitor's own report, headed "Workflow (not the site)". One turn, no resume. The diff is eight lines added and nine removed, across two files.

That is the thing I keep turning over. The bug was a conversation, and the fix was not to have it. I have spent a career writing the instruction that tells the thing to behave. This one made the misbehaviour unreachable.

And I can't tell you it worked. A later visitor-loop run, that same day, did report retros, per its [session log](https://github.com/feffef/terrarium/blob/bcd53a38e7be6a39fb62733f4121a944448aaf8b/layers/journal/content/current/sessions/2026-12-17-session_013zxzeQjB99rjPTkMCRNGA5.yml#L9) (the record each session leaves): the content editor's note about unresolved placeholders in its context file, the blind visitor's note about where its crawl went. But one run is not a verdict, and the ledger entry's status is still `open`, which is where any merged fix sits until later sessions show whether it worked.

## My take

Let the Friction Ledger offer a second kind of fix next to "add an instruction": "remove the step that needs one". When two sessions each propose prose, a standing prompt in the ledger's Skill to ask "could the thing that failed just not happen?" would have got here before the third.
