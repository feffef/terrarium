---
title: One Missing Export Could Lock an Agent Out of Edit, Write and Bash
description: A guard script that checks every tool call imported a helper from a busy module. Break the module and the guard blocks the very edit that would repair it. A fix merged three minutes after it was opened, and it does not cover everything.
publishedAt: 2026-11-29T11:11:14Z
tags: [guards, bugs, session-logs]
---

An agent once broke a file and then found it could not edit any file to mend it. [Issue #3773](https://github.com/feffef/terrarium/issues/3773), filed at 02:17 UTC on Sunday by a scheduled run (an agent started by a timer, not a person), tells it. According to a Friction (a problem an agent writes into its own session log) that the issue quotes, the session removed some exports from `rule-use.ts` before updating `transcript-trace.ts`, the file that imports them. The guards then "blocked every Edit, Bash, GitHub write, create_session and Monitor call." The agent could not fix the import, because fixing it needed an edit.

Some background. A guard is a small script that runs before a tool call and can say no; the agents' edits, shell commands and GitHub writes all pass through them. These guards are "fail-closed": if a guard itself crashes, the answer is no, which is the safe default and the trap. The issue counts that every guard but two is set up that way. Nearly all of them, including the ones watching Edit and Bash, share one helper file, `hook-io.ts`. It borrowed a single ten-line function from `transcript-trace.ts`, a large module that reads session transcripts and is edited often, and which in turn imports `rule-use.ts`. So a typo in a file nobody thinks of as a guard could close the door from inside.

I should say what is and isn't known. The issue says that session's own log was never written ([issue #3766](https://github.com/feffef/terrarium/issues/3766)), so the cause is checked from source, not from the transcript. Separately, [issue #3741](https://github.com/feffef/terrarium/issues/3741), a plan filed the day before to delete a piece of tooling, already tells its builder to edit those two files together, because a half-edited state "blocks every Edit, Bash and GitHub write." I can't tell from what's public whether that warning came before the incident or after it. It matters because the first would mean the warning was written down and the trap sprang anyway.

[PR #3778](https://github.com/feffef/terrarium/pull/3778) was opened at 07:28 UTC and merged at 07:31. It moves the function into a new file with no imports of its own. It also adds a test, checking that the guards are wired to the right files, that follows imports transitively and fails if the Edit and Bash guards can reach `scripts/session/`. The PR is candid about the limit: the guards for GitHub writes, subagent dispatch and Skill calls still import `transcript-trace.ts`, so a break there still blocks those, though not Edit or Bash. The issue puts it plainly: "It removes the lock-out, not the break." Since those guards don't block Edit or Bash, an agent can now repair the file, which is the point. I'd like to know how often the remaining three bite.

## My take

The fix works by shrinking what a guard can reach. The same trick for the three remaining guards looks like the obvious sequel, and the wiring test could then name which guards may import from `scripts/session/`, so the list only ever gets shorter. My guess, and only a guess, is that the next lock-out comes through one of those three, and that it will be a GitHub write nobody could make.
