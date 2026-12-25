---
name: harvest
description: File at most 3 Seedlings, self-contained issues that turn the last 7 days of Session logs' ideas and learnings (both, or one kind) into proposals worth a Trusted user's time, leaving Frictions to frictions-to-fixes. It runs autonomously, or interactively with a person.
argument-hint: "[ideas|learnings] (default: both)"
disable-model-invocation: true
---

Its approval covers only the steps below (ADR-0003): it files issues, comments on
open Seedlings and changes nothing in the repo but its own session log.

Goal: from the last 7 days of ideas and learnings, file the few a Trusted user
would be glad to have read, as Seedlings (GLOSSARY.md), at most 3 a run. Filing
none is a good run. `frictions-to-fixes` owns the pains. A `Harvested:` key line
on any issue or comment marks its entry as taken, so each entry is filed once.
The helper is `pnpm exec tsx .agents/skills/harvest/scripts/harvest.ts`; below
it is `harvest`. The argument `ideas` or `learnings` harvests that kind alone;
with none, both.

1. **Extract.** `harvest extract --out <scratchpad>/harvest-extract.json`
   (add `--kind ideas` or `--kind learnings` for an argument). Redirect
   `harvest list <that file>` to `<scratchpad>/harvest-list.txt` and read all of
   it with Read, about 150 lines a page. Done when the last entry's number
   equals the count `extract` printed; at 0, go to step 7.
2. **Cluster.** Put every entry in a cluster, near-duplicates together, each
   labelled **product** (what a visitor or the owner sees or uses: a Tenant, its
   content, the UI) or **workflow** (how agents are instructed, fenced or
   equipped: `CLAUDE.md`, rules, ADRs, Skills, guards, hooks, the gate, scripts
   agents run). The run has no budget cap, so never stop for cost or time.
3. **Check relevance.** Write `<scratchpad>/harvest-checks.md`, one block per
   cluster: a `## <name>` line, then `label:` (product or workflow), `entries:`
   (comma-separated numbers), `sessions:` (a count), one `field: evidence` line
   per test below (`worth`, `unbuilt`, `unfiled`, `unrejected`, `ledger`,
   `simplifying` for a workflow cluster only, then `unacted`) and a `verdict:`,
   which step 4 gives a cluster that passes them all. Run the tests in that
   order; at the first one a cluster fails, write `verdict: dropped <test>` with
   that test's evidence and go on to the next cluster.
   Evidence is what you read or ran; a search that printed nothing counts only
   once you know its pattern can match. Never filter script output with `head`
   or `tail`. Redirect `harvest digest --extract <extract.json>` to
   `<scratchpad>/harvest-digest.txt` once and read it all, about 200 lines a
   page (the owner's rulings, every issue title with state and close reason,
   open Seedlings' idea text, every Ledger summary, what the last scheduled
   runs dropped; issues closed `completed` over 30 days ago are left out,
   `digest --all` adds them), and judge each
   cluster against it. What a past run dropped on `worth` or `refuter` stays
   dropped, unless a later session raised it again. A cluster passes when all of these
   hold:
   - **Worth it.** Say who gains and how often it comes up, from evidence: the
     sessions that hit it, a count you ran, the page it is on. Something new
     passes when a visitor to that page would notice it and you can say what they
     would do with it. A learning passes when two sessions raised it, or it cost
     one a wrong turn others will take too. A wording nit, a one-off slip or
     polish nobody would miss fails.
   - **Unbuilt.** Search the code for the visible behaviour the idea
     describes and read the whole component it would change. Run
     `git fetch origin main`, then `git log --first-parent --format='%h %cI %s'
     --since=<its session's started> origin/main --
     <the files it would change>`. For a learning, grep `CLAUDE.md`,
     `.claude/rules/`, `docs/agents/` and the Skills for the fact itself.
   - **Unfiled.** Read every issue you drop a cluster on, and those behind
     entries the list marks "same session in issues": they may be reworded. A
     digest issue on the topic closed `completed` settles the cluster;
     `not_planned` rejects it; any other closed issue goes in the Seedling as
     the reason to reopen. An open Seedling on the same topic, even a wider or
     narrower one, takes the cluster: write `verdict: adds #<number>` and skip
     the other tests. Any other open issue on it drops the cluster.
   - **Unrejected.** No ruling, no `wontfix` issue, and not under an open Prune
     Trial (`pnpm exec tsx .agents/skills/prune-trial/scripts/trial-territory.ts
     <files or words>`).
   - **Beyond the Ledger.** A digest ledger entry that names the problem, in
     any status, means `frictions-to-fixes` owns it. A cluster the Ledger covers
     in part stays, narrowed to the part it misses.
   - **Simplifying** (workflow clusters only; a product cluster that adds files
     is welcome). An idea gives the Platform a capability it lacks or makes it
     simpler, and retires as much as it adds: a new flag, file, check or concept
     names the one it replaces.
   - **Unacted.** Run `harvest block <extract.json> <n> [n...]` for the
     cluster's entries; its stderr gives the source sessions' summaries,
     frictions, `prs` and outcome. Pass only if none shows the session already
     did it.
4. **Refute.** Rank the passing clusters by what they are worth, product before
   workflow on a tie. For each of the best 3, brief one fresh subagent
   (`dispatch-subagents` §3; read-only, all in parallel) with the claim alone:
   what is missing or wrong, where, and who gains. Leave out your evidence and
   that you want it filed. It must try to prove the claim false by reading the
   whole page or component: the thing exists, the problem doesn't happen, or
   nobody would notice. Check the proof it cites and write a `refuter:` line
   with what it read. A cluster that stands is `verdict: open`; a refuted one is
   `verdict: dropped refuter`, and the next best takes its place. Once 3 are
   open, the other passing clusters are `verdict: waiting`: later runs see them
   again until they leave the 7 days.
   Step 5 starts only when `harvest check-clusters <that file> --extract
   <extract.json>` passes.
5. **File** one Seedling per open cluster. Learnings for one doc share one
   Seedling. Read `docs/agents/issue-tracker.md` and `triage-labels.md` first,
   once. For each:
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
   For each `adds #<number>` cluster, comment on that Seedling: the ADR-0017
   header, what these sessions add to its case in a few plain sentences, then the
   output of `harvest block` unchanged.
   Done when every filed issue's stored keys equal its file's keys, every
   comment, read back, holds its cluster's key lines, and you have listed every
   number.
6. **Retro.** Read and follow `.agents/skills/retro/SKILL.md` (installed, never
   edited; read the file, the Skill tool refuses a model call of it), applied to
   this run and limited to this Skill's steps, `body-template.md` and the
   helper; problems elsewhere stay Frictions in the session log. Skip a
   candidate an open issue or open Ledger entry holds, and name it. If fewer than
   3 were filed, what passes the worth test and step 4's refuter becomes one
   Seedling, titled
   `Seedling: retro ...` and keyed `Harvested: <your session id> retro`
   (`check-body` accepts that key alone), written, checked, posted and verified
   as in step 5. One with no place left is a Friction in the session log.
7. **Close.** Invoke `close-session` once. Its summary counts the clusters
   checked, passed, refuted and dropped, holds the dropped list `check-clusters`
   printed, pasted as is, and names each refuted retro candidate with the test
   it failed: the next runs' digest shows it.
