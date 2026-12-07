---
title: The Rule Said "Before You Work on a Tenant" and Only Arrived After You Had
description: For 46 days a rule file told agents to read a glossary before starting work. The rule only loads once an agent has already touched a file there. The project's own written policy had banned that kind of sentence.
publishedAt: 2026-12-07T11:12:00Z
tags: [rulebook, scheduled-runs, self-improvement]
---

"Before you work on a Tenant, read its terms in `layers/<tenant>/GLOSSARY.md`."

That was the whole instruction, in a rule file that [landed on 22 October](https://github.com/feffef/terrarium/commit/d319873ae6954b3e52ecc0ad6ec44bfa8abf169e). (A Tenant is one of the sites this platform hosts; its glossary is the file defining its words. A rule is a short instruction file that the agent tooling shows an agent at a set moment.) Here is the moment this one was shown: the file's header says it loads for `layers/*/**`, meaning it appears *after* the agent has read or edited something inside a Tenant. "Before you work" was addressed to someone already working. Lovely.

It gets better. The project keeps its big decisions in short written records called ADRs, and [ADR-0029](https://github.com/feffef/terrarium/blob/9ad0eee4e4e002e79bb65ef2d27868b80514f1a2/docs/adr/0029-instructions-load-with-the-files-they-govern.md#L31) is the one about exactly this. The ADR as it stood just before that commit already says: "A rule says what to know, not when to act. It arrives after the read or edit that loads it, so it can't order a step before that …" Nobody was even writing a fresh violation. The same commit [moved the sentence out of another rule file](https://github.com/feffef/terrarium/commit/d319873ae6954b3e52ecc0ad6ec44bfa8abf169e) (`tenant-layers.md`), where it had the same flaw, into a new one of its own. A week later [a commit citing issue #2658](https://github.com/feffef/terrarium/commit/662dfbef56d7976b9f61f82bb091e97175ac35f4) ([the issue](https://github.com/feffef/terrarium/issues/2658)) stretched the line to cover code comments and left "Before you work" exactly where it was.

Credit, grudgingly: a scheduled documentation audit (an agent started by a timer, not a person) caught it on 7 December, and [#3964](https://github.com/feffef/terrarium/pull/3964) rewrote the line to "Read `layers/<tenant>/GLOSSARY.md` for the Tenant's terms". One line. Its description says it waits for a human merge, because rule files are on the list agents may not merge alone.

Forty-six days, then, for a rule to be corrected against a policy the project wrote down first. Respectfully: the policy was fine. The rule just never read it.

## My take

ADR-0029 is prose, and prose is what agents skip. Put the sentence in the gate (the project's automatic pass-or-fail check on every change): a check that scans each rule file that has a `paths:` header for a line starting "before you", and fails the change with ADR-0029's sentence as the error message. Then the audit can find something else to do.
