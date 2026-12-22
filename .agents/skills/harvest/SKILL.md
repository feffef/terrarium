---
name: harvest
description: File up to 10 Seedlings (plus a retro on this Skill), self-contained issues that turn the last 7 days of Session logs' ideas and learnings (both, or one kind) into proposals for a Trusted user to green-light, preferring Tenant, content and UI ideas and leaving Frictions to frictions-to-fixes. It runs autonomously, or interactively with a person.
argument-hint: "[ideas|learnings] (default: both)"
disable-model-invocation: true
---

Its approval covers only the steps below (ADR-0003): it files issues and
changes nothing in the repo but its own session log.

Goal: turn the last 7 days of ideas and learnings that nobody has filed, built
or rejected into Seedlings (GLOSSARY.md) a Trusted user can green-light. Prefer
ideas for Tenants, content and the UI; `frictions-to-fixes` owns the pains. A
Seedling is labelled `ready-for-human`. A `Harvested:` key line on any issue
marks its entry as taken, so each entry is filed once. The helper is
`pnpm exec tsx .agents/skills/harvest/scripts/harvest.ts`; below it is
`harvest`. The argument `ideas` or `learnings` harvests that kind alone; with
none, both.

1. **Extract.** `harvest extract --out <scratchpad>/harvest-extract.json`
   (add `--kind ideas` or `--kind learnings` for an argument). Redirect
   `harvest list <that file>` to `<scratchpad>/harvest-list.txt` and read all of
   it with Read, about 150 lines a page. Done when the last entry's number
   equals the count `extract` printed.
2. **Cluster.** Merge near-duplicate entries into clusters, from the top of the
   list, each labelled **product** (what a visitor or the owner sees or uses: a
   Tenant, its content, the UI) or **workflow** (how agents are instructed,
   fenced or equipped: `CLAUDE.md`, rules, ADRs, Skills, guards, hooks, the
   gate, scripts agents run). Keep going until step 4's quota is filled or
   every entry is in a cluster. The run has no budget cap, so never stop for
   cost or time. Start step 3's file with exactly `stopped: quota` or
   `stopped: list exhausted`.
3. **Check relevance.** Write `<scratchpad>/harvest-checks.md`, one block per
   cluster: a `## <name>` line, then `label:` (product or workflow), `entries:`
   (comma-separated numbers), `sessions:` (a count), one `field: evidence` line
   per test below (`unbuilt`, `unfiled`, `unrejected`, `ledger`, `simplifying`
   for a workflow cluster only, then `unacted`) and `verdict:` `open` or
   `dropped <test>`. Run the tests in that order; at the first one a cluster
   fails, write `verdict: dropped <test>` with that test's evidence and go on to
   the next cluster.
   Evidence is what you read or ran; a search that printed nothing counts only
   once you know its pattern can match. Never filter script output with `head`
   or `tail`. Redirect `harvest digest --extract <extract.json>` to
   `<scratchpad>/harvest-digest.txt` once and read it all, about 200 lines a
   page (the owner's rulings, every issue title with state and close reason,
   every Ledger summary; issues closed `completed` over 30 days ago are left
   out, `digest --all` adds them), and judge each cluster against it. Step 4
   starts only when `harvest check-clusters <that file> --extract
   <extract.json>` passes.
   A cluster is open when all of these hold:
   - **Unbuilt.** Search the code for the visible behaviour the idea
     describes and read the whole component it would change. Run
     `pnpm exec tsx scripts/git/list-merges-since.ts --merges-only` from its
     session's `started` time. For a learning, grep `CLAUDE.md`,
     `.claude/rules/`, `docs/agents/` and the Skills for the fact itself.
   - **Unfiled.** Read the issues behind entries the list marks "same session
     in issues": they may be reworded. A digest issue on the topic closed
     `completed` settles the cluster; `not_planned` rejects it; any other closed
     issue goes in the Seedling as the reason to reopen.
   - **Unrejected.** No ruling, no `wontfix` issue, and not under an open Prune
     Trial (`pnpm exec tsx .agents/skills/prune-trial/scripts/trial-territory.ts
     <files or words>`).
   - **Beyond the Ledger.** A digest ledger entry that names the problem, in
     any status, means `frictions-to-fixes` owns it. A cluster the Ledger covers
     in part stays, narrowed to the part it misses.
   - **Simplifying** (workflow clusters only; a product cluster that adds files
     is welcome). An idea gives the Platform a capability it lacks or makes it
     simpler, and retires as much as it adds: a new flag, file, check or concept
     names the one it replaces. A learning passes when its home doc lacks the
     fact and two sessions raised it or it cost one a wrong turn.
   - **Unacted.** Run `harvest block <extract.json> <n> [n...]` for the
     cluster's entries; its stderr gives the source sessions' summaries,
     frictions, `prs` and outcome. Pass only if none shows the session already
     did it.
4. **File one Seedling per passing cluster,** at most 10 in total and, when
   harvesting both kinds, 5 per kind (the other kind fills what one leaves
   unused). At most 3 are workflow clusters. A cluster that mixes kinds counts
   toward the kind of most of its entries, ties to idea. Learnings for one doc
   share one Seedling. Read `docs/agents/issue-tracker.md` and
   `triage-labels.md` first, once. For each:
   - Write the body to a scratchpad file as [`body-template.md`](body-template.md)
     says (read it first). If the Seedling changes what visitors or the owner
     see, list the three questions of `clear-backlog` §2 as its open questions.
   - `harvest check-body <file> --extract <extract.json> --title "Seedling: ..."`
     must print `ok`.
   - Post it through MCP `issue_write` with that title, the label
     `ready-for-human` and its area labels (`auto-triage`'s "Area labels").
     Without the GitHub tools, use `gh api` with the same title and labels and
     `-F body=@/absolute/path` (the checked file).
   - `harvest check-posted <number> <file>` must print that the issue stores the
     checked keys. On a mismatch, repair once with `issue_write` update
     (or `gh api` updating that issue without the GitHub tools) and the
     file's full body (an update replaces the description) and check again; if
     it still fails, stop the run naming the issue.
   Done when every filed issue's stored keys equal its file's keys and you have
   listed every number.
5. **Retro.** Read and follow `.agents/skills/retro/SKILL.md` (installed, never
   edited; read the file, the Skill tool refuses a model call of it), applied to
   this run and limited to this Skill's steps, `body-template.md` and the
   helper; problems elsewhere stay Frictions in the session log. Skip a
   candidate an open issue or open Ledger entry holds, and name it. Its final
   step becomes one more Seedling, outside step 4's caps, titled
   `Seedling: retro ...` and keyed `Harvested: <your session id> retro`
   (`check-body` accepts that key alone), written, checked, posted and verified
   as in step 4. Nothing to file: say so.
6. **Close.** Invoke `close-session` once. Its summary counts the clusters
   checked, passed and dropped. A run where nothing passed says so and files no
   issue.
