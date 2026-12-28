// Prints a saved clear-backlog Workflow run's `.output` as compact blocks, so
// the orchestrator reads results without paging raw JSON (#2334). --build also
// files each review's findings in its branch's folder for the builder to read,
// and names the agent ids the orchestrator resumes (#3110).
//
// Usage:
//   pnpm exec tsx .agents/skills/clear-backlog/scripts/run-summary.ts
//     <run .output> --triage --dir <dir>   each issue's evidence goes to <dir>
//     <run .output> --build [--run <workflow run id>]
//     <findings .json> --findings
//     --state --issues 1,2 --prs 3,4   live GitHub state, for the §4 report (one
//       or both flags)
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { extractFlag, fail, root, runIfMain } from '../../../../scripts/lib/cli.ts'
import { parseClosingKeywordIssues, type IssueFacts } from '../../../../scripts/github/merge-pr.ts'
import { getJson, resolveAccess } from '../../../../scripts/lib/github-client.ts'

type Question = { choice: string; options: string[]; pick: string; why: string; wouldChange?: string }
type OptionCheck = { option: string; holds: string; settledBy?: string }
type Triage = {
  outcome: string
  summary: string
  publicAuthor: boolean
  brief?: string
  canonical?: number
  question?: Question
  followUps?: Question[]
  blocker?: string
  files: string[]
  relatedTo: number[]
  staleClaims?: { claim: string; why: string; source: string }[]
  sideFindings: { finding: string; source: string }[]
  writes: string[]
  uncommented?: boolean
  background?: string
  optionChecks?: OptionCheck[]
  sourcesRead?: unknown[]
}
type Finding = { kind: string; title: string; detail: string; file?: string }
type Review = { findings: Finding[]; summary: string }
type Branch = {
  branch: string
  status: string
  round?: number
  dir?: string
  worktree?: string
  commits?: string[]
  question?: string
  reason?: string
  reviews?: Record<string, Review>
}
type Explore = { results: Record<string, Triage>; missing: number[]; grouping: { issues: number[]; sharedFiles: string[] }[] }

/** The workflow's return value, which the saved `.output` holds under `result` (sometimes as a JSON string), and its log lines. */
function saved(path: string): { result: unknown; logs: string[] } {
  const { result, logs } = JSON.parse(readFileSync(path, 'utf8')) as { result: unknown; logs?: string[] }
  return { result: typeof result === 'string' ? JSON.parse(result) : result, logs: logs ?? [] }
}

const issues = (ns: number[]) => ns.map((n) => `#${n}`).join(', ')
const field = (key: string, value: string | undefined) => (value ? [`  ${key}: ${value}`] : [])
const list = (key: string, items: string[] | undefined) => (items?.length ? [`  ${key}:`, ...items.map((i) => `    - ${i}`)] : [])

/** Long evidence goes to a file per issue, so it doesn't flood the orchestrator (#4478). */
function evidence(n: string, t: Triage, dir: string): string[] {
  const lines = [
    ...field('background', t.background),
    ...list('optionChecks', t.optionChecks?.map((o) => `${o.holds}: ${o.option}${o.settledBy ? ` (settle by: ${o.settledBy})` : ''}`)),
    ...list('staleClaims', t.staleClaims?.map((s) => `${s.claim}: ${s.why} (source: ${s.source})`)),
    ...list('sideFindings', t.sideFindings.map((s) => `${s.finding} (source: ${s.source})`)),
  ]
  if (!lines.length) return []
  const file = join(dir, `issue-${n}.md`)
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, [`#${n}`, ...lines, ''].join('\n'))
  return [`  evidence: ${file}`]
}

function triage(r: Explore, dir: string): string[] {
  const blocks = Object.entries(r.results).map(([n, t]) => [
    `#${n} ${t.outcome} publicAuthor=${t.publicAuthor}`,
    ...((t.outcome === 'build' || t.uncommented) && !t.writes.length ? ['  NO WRITES: check the issue carries its label or comment before you rely on this result'] : []),
    ...field('summary', t.summary),
    ...field('canonical', t.canonical ? `#${t.canonical}` : undefined),
    ...field('brief', t.brief),
    ...[t.question, ...(t.followUps ?? [])].flatMap((q, i) =>
      q
        ? [
            `  ${i ? 'followUp' : 'question'}: ${q.choice}`,
            ...q.options.map((o) => `    ${o}`),
            `    pick: ${q.pick} (${q.why})`,
            ...(q.wouldChange ? [`    wouldChange: ${q.wouldChange}`] : []),
          ]
        : [],
    ),
    ...field('sourcesRead', t.sourcesRead ? String(t.sourcesRead.length) : undefined),
    ...field('blocker', t.blocker),
    ...field('files', t.files.join(', ')),
    ...field('relatedTo', issues(t.relatedTo)),
    ...evidence(n, t, dir),
    ...list('writes', t.writes),
  ].join('\n'))
  return [
    ...blocks,
    [`missing: ${issues(r.missing) || 'none'}`, 'grouping:', ...r.grouping.map((g) => `  ${issues(g.issues)}${g.sharedFiles.length ? ` (shared: ${g.sharedFiles.join(', ')})` : ''}`)].join('\n'),
  ]
}

const finding = (f: Finding, i: number) => `${i + 1} ${f.kind}: ${f.title}${f.file ? ` (${f.file})` : ''}`

/** The run journal's `started` lines map each agent's label to the id `SendMessage` resumes it by (docs/research/subagent-spawn-depth.md, test 6). */
export function agentIds(runId: string, home = homedir()): Map<string, string> {
  const projects = join(home, '.claude/projects')
  const dirs = (path: string) => (existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(path, d.name)) : [])
  const journals = dirs(projects)
    .flatMap(dirs)
    .map((session) => join(session, 'subagents/workflows', runId, 'journal.jsonl'))
    .filter((p) => existsSync(p))
  if (journals.length !== 1) fail(`found ${journals.length} journals for run ${runId} under ${projects}`)
  const ids = new Map<string, string>()
  for (const line of readFileSync(journals[0]!, 'utf8').split('\n')) {
    if (!line.trim()) continue
    const e = JSON.parse(line) as { type?: string; agentId?: string; label?: string }
    if (e.type === 'started' && e.agentId && e.label) ids.set(e.label, e.agentId)
  }
  return ids
}

function build(r: Branch[], ids?: Map<string, string>): string[] {
  return r.map((b) => {
    const labels = [`build ${b.branch}`, ...Object.keys(b.reviews ?? {}).map((axis) => `${axis} ${b.branch} r${b.round}`)]
    const agents = ids && labels.flatMap((l) => (ids.has(l) ? [`${l.split(' ')[0]} ${ids.get(l)}`] : []))
    return [
      `${b.branch} ${b.status}${b.reviews ? ` r${b.round}` : ''}`,
      ...field('dir', b.dir),
      ...field('worktree', b.worktree),
      ...field('commits', b.commits?.join(', ')),
      ...field('agents', agents?.join(', ')),
      ...field('question', b.question),
      ...field('reason', b.reason),
      ...Object.entries(b.reviews ?? {}).flatMap(([axis, review]) => {
        const file = join(b.dir!, `${axis}-r${b.round}.json`)
        mkdirSync(b.dir!, { recursive: true })
        writeFileSync(file, JSON.stringify(review, null, 2))
        return [`  ${axis}: ${file}`, ...review.findings.map((f, i) => `    ${finding(f, i)}`)]
      }),
    ].join('\n')
  })
}

// The logs carry harness warnings and workflow notes that no result does, so always show them.
function withLogs(path: string, print: (result: unknown) => string): string {
  const { result, logs } = saved(path)
  return [print(result), ...(logs.length ? [['logs:', ...logs.map((l) => `  - ${l}`)].join('\n')] : [])].join('\n\n')
}

export const triageSummary = (path: string, dir: string) => withLogs(path, (r) => triage(r as Explore, dir).join('\n\n'))
export const buildSummary = (path: string, runId?: string, home?: string) =>
  withLogs(path, (r) => build(r as Branch[], runId ? agentIds(runId, home) : undefined).join('\n\n'))

/** A review's findings file as numbered `kind: title` lines. */
export function findingsSummary(path: string): string {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Finding[] | Partial<Review>
  const found = Array.isArray(raw) ? raw : (raw.findings ?? [])
  return found.map(finding).join('\n') || 'no findings'
}

export type PrState = { number: number; state: string; merged: boolean; body: string | null }
export type IssueState = IssueFacts & { state_reason: string | null }

/** The given issues plus those the PRs name by closing keyword, deduplicated and ascending. */
export function relatedIssues(issueNumbers: number[], prs: PrState[]): number[] {
  const named = prs.flatMap((p) => parseClosingKeywordIssues(p.body ?? ''))
  return [...new Set([...issueNumbers, ...named])].sort((a, b) => a - b)
}

/** One line per PR, with the issues its body names by closing keyword, then one per issue. */
export function stateSummary(prs: PrState[], states: IssueState[]): string {
  const prLines = prs.map((p) => {
    const named = parseClosingKeywordIssues(p.body ?? '')
    return `PR #${p.number} ${p.merged ? 'merged' : p.state}${named.length ? `, closing keywords name ${issues(named)}` : ''}`
  })
  const issueLines = states.map((i) => `issue #${i.number} ${i.state}${i.state_reason ? ` (${i.state_reason})` : ''} labels: ${i.labels.join(', ') || 'none'}`)
  return [...prLines, ...issueLines].join('\n')
}

/** Reads the live state; no claimed outcome is compared (#3481). */
export function liveState(issueNumbers: number[], prNumbers: number[]): string {
  const access = resolveAccess(root)
  const prs = prNumbers.map((n) => getJson<PrState>(access, `pulls/${n}`))
  const states = relatedIssues(issueNumbers, prs).map((n) => {
    const i = getJson<Omit<IssueState, 'labels'> & { labels: { name: string }[] }>(access, `issues/${n}`)
    return { ...i, labels: i.labels.map((l) => l.name) }
  })
  return stateSummary(prs, states)
}

const USAGE =
  'usage: run-summary.ts <run .output> --triage --dir <dir> | <run .output> --build [--run <run id>] | <findings .json> --findings | --state --issues 1,2 --prs 3,4 (one or both)'

const numbers = (value: string | undefined) => (value ? value.split(',').map(Number) : [])

runIfMain(import.meta.url, () => {
  if (process.argv[2] === '--state') {
    const argv = process.argv.slice(3)
    const issuesFlag = extractFlag(argv, '--issues')
    const prsFlag = extractFlag(issuesFlag.rest, '--prs')
    const issueNumbers = numbers(issuesFlag.value)
    const prNumbers = numbers(prsFlag.value)
    const all = [...issueNumbers, ...prNumbers]
    const valueless = (argv.includes('--issues') && !issuesFlag.value) || (argv.includes('--prs') && !prsFlag.value)
    if (valueless || prsFlag.rest.length || !all.length || all.some((n) => !Number.isInteger(n) || n < 1)) fail(USAGE)
    console.log(liveState(issueNumbers, prNumbers))
    return
  }
  const run = extractFlag(process.argv.slice(2), '--run')
  const dir = extractFlag(run.rest, '--dir')
  const [path, mode, ...rest] = dir.rest
  if (!path || rest.length || (mode === '--triage') !== Boolean(dir.value)) fail(USAGE)
  if (mode === '--build') return console.log(buildSummary(path, run.value))
  if (run.value) fail(USAGE)
  if (mode === '--triage') return console.log(triageSummary(path, dir.value!))
  if (mode === '--findings') return console.log(findingsSummary(path))
  fail(USAGE)
})
