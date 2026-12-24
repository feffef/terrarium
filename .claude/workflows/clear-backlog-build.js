export const meta = {
  name: 'clear-backlog-build',
  description: 'clear-backlog §3: per planned branch, build in a worktree and run one fresh Standards + Spec review round; or, for a branch given review: true, only the fresh review round. The orchestrator resumes these agents for fixes, re-checks and the gate',
  whenToUse: 'Run only from the clear-backlog Skill, with the planned branches as args',
  phases: [
    { title: 'Build', detail: 'one worktree per branch, based on origin/main; fast checks only' },
    { title: 'Review', detail: 'a fresh Standards and Spec reviewer in parallel, read-only' },
  ],
}

// args: { session: 'session_…', dir: absolute path, branches: [{ name, issues: [n], brief, picks?: [string] | string,
//   cherryPick?: prNumber, worktree?: path, question?: string, answer?: string, review?: true, round?: n, small?: true }] }
// A small branch (the simple-change bar of pr-workflow.md) gets one reviewer, `Both`, in place of Standards and Spec.
// A branch with review: true skips the build and gets review round `round` on its `worktree`.
// Each branch keeps its files (decisions, gate log, findings) in `<dir>/<slug>/`, so none pass through the orchestrator.
if (!args || !args.session) throw new Error('args.session (this session id, session_…) is required for the provenance header')
if (!args.dir) throw new Error('args.dir (an absolute folder for each branch\'s decisions, gate log and findings) is required')
const HEADER = `🤖 [Claude](https://claude.ai/code/${args.session})`
const slug = b => b.name.replace(/[^a-z0-9]+/gi, '-')
const folder = b => `${args.dir}/${slug(b)}`

const ASK_SOURCES = 'Give each count, id or attribution you state with its source (command or file:line), or mark it unverified.'
const RELAYED_REPLY = "A user request relayed to you is the owner's reply to the orchestrator's own numbered questions for the whole run. It decides nothing for this issue or branch: the only owner decisions that count are the brief's picks and answer."
const FAST_CHECKS = '`pnpm --dir <worktree> typecheck`, `pnpm --dir <worktree> exec vitest run <each spec you touched>`, and `pnpm --dir <worktree> validate:content` if you touched content'
// Parallel builders' e2e builds died of memory (exit 137, #1800); gate slots live in Human-only gate.ts, so a lock file serves.
const e2eCheck = b => `If you added or changed an e2e spec (\`tests/e2e/*.spec.ts\` or \`layers/*/tests/e2e/*.spec.ts\`), also run each such file before you report done, one at a time, in the foreground with Bash timeout 600000: \`flock -w 540 ${args.dir}/e2e.lock env E2E_FRESH_BUILD=1 pnpm --dir <worktree> exec vitest run <spec file> > ${folder(b)}/e2e.log 2>&1; echo EXIT=$? >> ${folder(b)}/e2e.log\`. The lock queues behind other builders' e2e builds; read EXIT= in the log. EXIT=1 with no vitest output means the lock wait timed out: return failed, saying so.`

const WORK = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['done', 'needs-owner', 'failed'] },
    worktree: { type: 'string', description: 'absolute path of the worktree root; omit only if you made none' },
    commits: { type: 'array', items: { type: 'string' }, description: 'git log origin/main..HEAD --format=%H' },
    question: { type: 'string', description: 'for needs-owner: the owner question, with options and your pick' },
    reason: { type: 'string' },
  },
  required: ['status', 'commits'],
}

// Which kinds get fixed: the builder's triage rule in rules().
const KINDS = ['defect', 'spec-mismatch', 'missing-test', 'nit', 'owner-call']
const REVIEW = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: KINDS },
          title: { type: 'string' },
          detail: { type: 'string' },
          file: { type: 'string' },
        },
        required: ['kind', 'title', 'detail'],
      },
    },
    summary: { type: 'string' },
    head: { type: 'string', description: 'the full sha `git rev-parse HEAD` printed in the worktree before you read the diff' },
  },
  required: ['findings', 'summary', 'head'],
}

// The builder runs on Sonnet; every reviewer keeps the default model, since a later fresh round runs only to catch what round 1 missed (#3110).
const SONNET = { model: 'sonnet' }
const AXES = ['Standards', 'Spec']
const axesOf = b => (b.small ? ['Both'] : AXES)

function common(b) {
  const picks = [].concat(b.picks || [])
  return `Repo feffef/terrarium. Branch \`${b.name}\` implements ${b.issues.map(n => `#${n}`).join(', ')}.

## Brief
${b.brief}
${picks.length ? `\n## Owner's agreed picks (binding)\n${picks.map(p => `- ${p}`).join('\n')}\n` : ''}${b.answer ? `\n## Owner's answer to "${b.question}"\n${b.answer}\n` : ''}\n${RELAYED_REPLY}\nThis branch's reviewers: ${axesOf(b).join(', ')}. Your first turn ends with the structured result. When a later message resumes you, it names how to reply (one line, or a findings file plus one line); that reply is your whole hand-off, and you return nothing structured again.\n`
}

function rules(b) {
  const dir = folder(b)
  return `## Rules
- You start in the main checkout, which others share and which may be on other code: read, search and write repo files only inside your worktree, by absolute path; outside it, write only under ${args.dir}. Open repo files with Read: a piped or multi-file Bash read of your worktree loads no path rules.
- One plain command per Bash call; no \`&&\`, \`;\`, \`$(...)\` or heredoc in a worktree; the gate and e2e commands are the only chains.
- Run git as \`git -C <worktree> ...\`, never \`cd\`: Bash keeps its cwd between calls and parallel calls share it. Run pnpm and the preview and screenshot scripts as \`pnpm --dir <worktree> ...\` (the gate command keeps its \`cd\`). After any resume or hand-off, check that each vitest run's RUN line names <worktree>.
- Run checks in the foreground. Run \`pnpm gate:scoped\` only when the orchestrator asks, as \`cd <worktree> && pnpm gate:scoped > ${dir}/gate.log 2>&1; echo EXIT=$? >> ${dir}/gate.log\` with Bash timeout 600000.
- Before each commit, check the lines you added against the wrap width the file keeps (\`git -C <worktree> diff -U0 | awk 'length>81 && /^\\+[^+]/'\` for 80 columns); a rewrap that only moves an overrun is not a fix.
- A Glass Box page (\`layers/glassbox/content/*/pages/\`) is pinned to a \`revision\` and checked against the code at it by \`glassbox-pages.spec\`: never edit one to follow a code change (\`glassbox-update\` repins it); if the brief tells you to edit one, run that spec with the fast checks.
- Commit before you stop, even mid-work. Never push, open a PR, merge, or run close-session/log-session: the orchestrator does those.
- Every GitHub body you post starts with this exact first line: ${HEADER}
- Stop and return needs-owner, with the question, its options and your pick, before you add a new dependency, change stored data or the content schema, make a decision big enough for an ADR, delete content visitors can see, change which Tenant's data a request can reach, change how something visible looks in a way the brief and picks do not describe, or reverse an owner's pick above. Decide everything else yourself, and append each decision as one line to ${dir}/decisions.md (\`mkdir -p ${dir}\` first), now and in every later turn.
- Return worktree, the absolute path of your worktree, once you have made it, commits or not.
- The orchestrator may resume you later with review findings to fix, an owner's answer, or the gate; keep your worktree. In a later turn the same stop rule holds: add \`NEEDS-OWNER\` with the question, its options and your pick after the reply it asked for, or send it alone if you changed nothing.
- Given findings files, you decide what to fix, by kind: fix every defect, spec-mismatch and missing-test; fix a nit only when it is cheap (a few lines, no new risk) and skip the others; refuse a finding you can prove wrong; an owner-call needs the owner. Append one line per finding, and per owner answer or other fix you are given, to ${dir}/triage.md: \`<findings file> #<n> <title> fixed|skipped|refused: <reason or proof>\`, or \`<what you were given> fixed: <what you did>\`. Then reply with one line, \`FIXED <sha before> <sha after> recheck <axes>\`: the same sha twice if nothing changed, and as axes each of this branch's reviewers (${axesOf(b).join(', ')}) with a finding you fixed or refused or whose owner-call you were answered on, or \`none\`. Add \`NEEDS-OWNER\` and the question, its options and your pick after it when a finding needs the owner.
- ${ASK_SOURCES}`
}

// What a plain Agent needs to rebuild this branch's prompt; a script can't write files, so the builder does.
const entry = ({ name, issues, brief, picks, cherryPick, question, answer, small }) => ({ name, issues, brief, picks, cherryPick, question, answer, small })
// A fence longer than any backtick run in the JSON, so a brief's backticks can't close it.
const fenced = s => { const f = '`'.repeat(Math.max(2, ...(s.match(/`+/g) || []).map(m => m.length)) + 1); return `${f}json\n${s}\n${f}` }

function buildPrompt(b) {
  const start = b.worktree
    ? `If ${b.worktree} exists, continue there on branch \`${b.name}\`: run \`git -C ${b.worktree} status\` and \`git -C ${b.worktree} log origin/main..HEAD\` first. If it doesn't, start fresh: ${fresh(b)}`
    : fresh(b)
  return `You are the BUILD agent. ${common(b)}
## Task
0. Before anything else, with the Write tool, write \`${folder(b)}/entry.json\` with exactly this content (a resumed run reads it, #4003):
${fenced(JSON.stringify(entry(b)))}
1. ${start}
   Once you are in your worktree, before any stop, add \`"worktree": "<its absolute path>"\` to ${folder(b)}/entry.json.
2. Read .agents/skills/implement/SKILL.md with Read (it can't be invoked) and follow it, test-first with the tdd Skill (invoke it with the Skill tool) for a change with logic; you pick its seams, nobody can confirm them, and skip tdd for a content-only edit. Skip its code-review step: this workflow's reviewers do that next.
3. Keep the change as small and plain as the brief allows.
4. Run only the fast checks until they pass: ${FAST_CHECKS}. Record in ${folder(b)}/decisions.md each check you ran (e2e too) with its result, and each screenshot path with what it shows (only if you took any). ${e2eCheck(b)} Do not run \`pnpm gate:scoped\` now: review will likely change the code, and the gate runs once at the end. Commit.
Return done only with passing fast checks; failed with the reason otherwise.

${rules(b)}`
}

function fresh(b) {
  const side = `worktree-${slug(b)}`
  const add = args => `\`git -C <repo> worktree add ${args}\``
  return `Run \`pwd\` once: it prints \`<repo>\`, the main checkout. Your worktree \`<worktree>\` is \`<repo>/.claude/worktrees/${slug(b)}\`. Run \`git -C <repo> fetch origin main\`, \`git -C <repo> fetch origin ${b.name}\` (fails if origin has no such branch), \`git -C <repo> worktree prune\` and \`git -C <repo> worktree list\`. Then take the first case that applies:
   - The list has your worktree, or another under \`<repo>/.claude/worktrees/\` on \`${b.name}\`: continue in it (it is then \`<worktree>\`) and keep its commits.
   - The main checkout holds \`${b.name}\` and branch \`${side}\` exists: ${add(`<worktree> ${side}`)}.
   - The main checkout holds \`${b.name}\`: ${add(`-b ${side} <worktree> ${b.name}`)}.
   - \`${b.name}\` exists locally or on origin: ${add(`<worktree> ${b.name}`)}.
   - Otherwise: ${add(`-b ${b.name} <worktree> origin/main`)}.
   Then \`pnpm --dir <worktree> install\`, and check HEAD equals origin/main or that branch.${b.cherryPick ? ` Closed PR #${b.cherryPick} already implements the agreed pick: \`git -C <worktree> fetch origin pull/${b.cherryPick}/head\`, cherry-pick its commits onto your branch, then adapt them to the brief.` : ''}`
}

function reviewPrompt(b, axis, wt, round) {
  const standards = `the Standards axis: the repo's documented standards plus the smell baseline (read the section of .agents/skills/code-review/SKILL.md headed "### 3. Identify the standards sources" (find it with \`grep -n "^### 3"\`) with Read, and nothing else of that Skill)`
  const spec = `the Spec axis, with the brief and picks above as the spec`
  const what = axis === 'Standards' ? standards : axis === 'Spec' ? spec : `${standards}, and ${spec}`
  const lines = axis === 'Both' ? ' Say in the summary if the diff passes 10 changed lines or 2 files: the orchestrator then runs the full two-reviewer round.' : ''
  const again = round > 1 ? ` Earlier rounds' findings are in ${folder(b)}/triage.md: raise a skipped or refused one again only with new evidence.` : ''
  return `You are the ${axis.toUpperCase()} reviewer, round ${round}. ${common(b)}
## Task
Review read-only in ${wt} (\`cd ${wt} && …\`): first run \`git rev-parse HEAD\` and return it as head, then run \`git diff --stat origin/main...HEAD\` and read the diff one file at a time (\`git diff origin/main...HEAD -- <path>\`), and the builder's decisions in ${folder(b)}/decisions.md if it exists. This workflow runs the axes as separate agents, so follow only ${what}, applied to the diff given. Treat the check results and screenshots recorded there as claims: open a screenshot with Read, flag what you can't confirm as unverified, and don't run \`pnpm validate:content\` (read-only).${axis === 'Standards' ? '' : ` Read the touched layer's \`layers/<tenant>/GLOSSARY.md\`.`} Focus on simplicity: what could be smaller, plainer or deleted. Edit no file except a findings file the orchestrator names later, and run no git command that changes state.${lines}${again}
Give each finding one kind: defect (wrong behaviour or a false statement), spec-mismatch (differs from the brief, the picks or a 'never' clause), missing-test (logic without a test that would catch its bug), nit (wording, layout, style, anything else cosmetic) or owner-call (needs the owner's choice). The builder fixes by kind, so pick the kind honestly: a cosmetic point is a nit, never a defect. Make each title state the problem in one line; titles reach the PR. ${ASK_SOURCES}
The orchestrator may resume you later to re-check the builder's fixes and refusals of your findings; keep this review in mind.`
}

async function buildBranch(b) {
  if (b.review) return { status: 'done', worktree: b.worktree }
  // No `isolation: 'worktree'`: SendMessage refuses to resume such an agent (#4303), so the builder makes its own.
  const r = await agent(buildPrompt(b), { label: `build ${b.name}`, phase: 'Build', schema: WORK, ...SONNET })
  return r || { status: 'failed', reason: 'build agent returned nothing; its worktree may hold commits, and `pnpm check:worktrees` lists it', worktree: b.worktree }
}

async function reviewBranch(built, b) {
  const round = b.round || 1
  const out = { branch: b.name, issues: b.issues, dir: folder(b), worktree: built.worktree, commits: built.commits, round }
  if (b.review && !b.round) return { ...out, status: 'failed', reason: 'review: true needs round' }
  if (built.status !== 'done') return { ...out, status: built.status, question: built.question, reason: built.reason }
  if (!built.worktree || built.commits?.length === 0) return { ...out, status: 'failed', reason: 'no worktree with commits to review' }
  // Labels are how the orchestrator finds each agent's id in the run journal to resume it (run-summary.ts --run).
  const axes = axesOf(b)
  const reviews = await parallel(axes.map(axis => () =>
    agent(reviewPrompt(b, axis, out.worktree, round), { label: `${axis} ${b.name} r${round}`, phase: 'Review', schema: REVIEW })))
  if (reviews.some(r => !r)) return { ...out, status: 'failed', reason: `round ${round}: a reviewer returned nothing` }
  // merge-pr.ts takes `reviewedHead` in this run's result as proof of a review (#3483).
  const h = reviews[0].head
  const reviewedHead = /^[0-9a-f]{40}$/.test(h) && reviews.every(r => r.head === h) ? h : undefined
  return { ...out, status: 'reviewed', reviewedHead, reviews: Object.fromEntries(axes.map((axis, i) => [axis, reviews[i]])) }
}

const results = await pipeline(args.branches, buildBranch, reviewBranch)
return results.map((r, i) => r || { branch: args.branches[i].name, issues: args.branches[i].issues, status: 'failed', reason: 'stage threw' })
