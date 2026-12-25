// The harvest helper: the mechanical half of the `harvest` Skill. It lists the
// ideas and learnings in recent session logs that no Seedling issue has taken
// yet, renders the `Harvested:` key lines a Seedling carries, and checks a body
// before and after it is posted. Judgement (clustering, relevance) stays in the
// Skill. State lives in the issues themselves: a key line on ANY issue body
// (open or closed, whatever its title), or in a comment, marks an entry as harvested.
//
// Usage:
//   tsx .agents/skills/harvest/scripts/harvest.ts extract [--kind ideas|learnings] [--out PATH]
//     (also writes the issue list to PATH.issues.json, which `digest` reads)
//   tsx .agents/skills/harvest/scripts/harvest.ts list <extract.json>
//   tsx .agents/skills/harvest/scripts/harvest.ts block <extract.json> <n> [n...]
//   tsx .agents/skills/harvest/scripts/harvest.ts digest [--extract <extract.json>] [--all]
//   tsx .agents/skills/harvest/scripts/harvest.ts check-clusters <harvest-checks.md> --extract <extract.json>
//   tsx .agents/skills/harvest/scripts/harvest.ts check-body <body-file> --extract <extract.json> [--title T]
//   tsx .agents/skills/harvest/scripts/harvest.ts check-posted <issue-number> <body-file>
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { isExternalSession } from '../../../../shared/schemas/session.ts'
import { fail, flagValue, root, runIfMain } from '../../../../scripts/lib/cli.ts'
import { bareAngleBracketSpan } from '../../../../scripts/hooks/github-provenance-guard.ts'
import { getJson, listAll, resolveAccess } from '../../../../scripts/lib/github-client.ts'
import { readSessionLogs, type SessionLog } from '../../../../scripts/session/journal-files.ts'
import { flattenText } from '../../../../scripts/session/extract-frictions.ts'

export const WINDOW_DAYS = 7
/** GitHub rejects a body over 65,536 characters; stay well under. */
export const BODY_LIMIT = 60_000
export const NOTE = 'Machine-read, keep as is:'
/** Runs of these Skills log ideas on purpose and never act on them; harvest's own logs too.
 *  visitor-loop logs its ideas for harvest to file, so it is not listed. */
export const SKIPPED_TRIGGERS = new Set(['harvest', 'audit-skills'])

/** The whole key line. Its alphabet holds none of `& < > " '`, so HTML-entity
 *  decoding cannot change it. A session id is `session_...` or a raw UUID. The
 *  `retro` form is the run's Seedling about the Skill itself (SKILL.md step 6). */
export const KEY_RE = /^Harvested: (\S+ (?:(?:idea|learning) [0-9a-f]{8}|retro))$/

/** A session id in either form (`session_...` or a raw UUID): the owner cannot open one. */
const SESSION_ID_RE = /session_[A-Za-z0-9]{6,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/

export type Kind = 'idea' | 'learning'

export interface Entry {
  /** Position in the ordered list; the handle `block` takes. */
  n: number
  key: string
  line: string
  kind: Kind
  session: string
  file: string
  startedAt: string
  endedAt: string
  goal: string
  outcome: string
  prs: string[]
  text: string
  /** Issues whose keys already name this session: a hint for a reworded entry. */
  sameSession: number[]
}

// ── Pure core (unit-tested) ───────────────────────────────────────────────────

export function entryKey(session: string, kind: Kind, text: string): string {
  const hash = createHash('sha1').update(flattenText(text)).digest('hex').slice(0, 8)
  return `${session} ${kind} ${hash}`
}

const lines = (body: string): string[] => body.split(/\r?\n/).map((l) => l.trimEnd())

/** The keys on whole, well-formed lines of a body. */
export function parseKeys(body: string): string[] {
  return lines(body).flatMap((l) => {
    const m = KEY_RE.exec(l)
    return m ? [m[1]!] : []
  })
}

export interface IssueBody {
  number: number
  body: string | null
}

/** What the issues already hold: every harvested key, and per session the issues naming it. */
export interface HarvestState {
  keys: Set<string>
  bySession: Map<string, number[]>
}

type Draft = Omit<Entry, 'n'>

export function harvestedState(issues: IssueBody[]): HarvestState {
  const keys = new Set<string>()
  const bySession = new Map<string, number[]>()
  for (const { number, body } of issues) {
    for (const key of parseKeys(body ?? '')) {
      keys.add(key)
      const session = key.split(' ')[0]!
      const seen = bySession.get(session) ?? []
      if (!seen.includes(number)) bySession.set(session, [...seen, number])
    }
  }
  return { keys, bySession }
}

/** The ideas and learnings of one log; an external log (ADR-0009) keeps its
 *  ideas and drops its learnings. */
export function noteTexts(raw: Record<string, unknown>): { kind: Kind; text: string }[] {
  const take = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter((s) => flattenText(s)) : [])
  return [
    ...take(raw.ideas).map((text) => ({ kind: 'idea' as const, text })),
    ...(isExternalSession(raw) ? [] : take(raw.learnings).map((text) => ({ kind: 'learning' as const, text }))),
  ]
}

/** Unharvested entries from logs that ended in the window, newest first within a
 *  kind. Recency is the only signal: ranking by a session's Friction would bury the
 *  positive and creative ideas of a smooth session. The two kinds alternate (idea
 *  first) and one that runs out lets the other continue. */
export function buildEntries(
  logs: SessionLog[],
  state: HarvestState,
  since: number,
  kinds: Kind[] = ['idea', 'learning'],
): { entries: Entry[]; skippedHarvested: number } {
  const all: Draft[] = []
  let skippedHarvested = 0
  for (const { file, data } of logs) {
    const ended = new Date(data.endedAt as string | Date)
    if (Number.isNaN(ended.getTime()) || ended.getTime() < since) continue
    if (SKIPPED_TRIGGERS.has(String(data.trigger ?? ''))) continue
    const session = String(data.session ?? '')
    // An id-less log cannot carry a parseable key.
    if (!session) continue
    // `??` because new Date(null) is the epoch, which would pass the NaN check below.
    const started = new Date((data.startedAt ?? data.endedAt) as string | Date)
    for (const { kind, text } of noteTexts(data)) {
      if (!kinds.includes(kind)) continue
      const key = entryKey(session, kind, text)
      if (state.keys.has(key)) {
        skippedHarvested++
        continue
      }
      all.push({
        key,
        line: `Harvested: ${key}`,
        kind,
        session,
        file,
        startedAt: (Number.isNaN(started.getTime()) ? ended : started).toISOString(),
        endedAt: ended.toISOString(),
        goal: flattenText(data.goal),
        outcome: flattenText(data.outcome),
        prs: Array.isArray(data.prs) ? data.prs.map(String) : [],
        text: flattenText(text),
        sameSession: state.bySession.get(session) ?? [],
      })
    }
  }
  const rank = (a: Draft, b: Draft) => b.endedAt.localeCompare(a.endedAt) || a.key.localeCompare(b.key)
  const ideas = all.filter((e) => e.kind === 'idea').sort(rank)
  const learnings = all.filter((e) => e.kind === 'learning').sort(rank)
  const ordered: Draft[] = []
  for (let i = 0; i < Math.max(ideas.length, learnings.length); i++) {
    if (ideas[i]) ordered.push(ideas[i]!)
    if (learnings[i]) ordered.push(learnings[i]!)
  }
  return { entries: ordered.map((e, i) => ({ ...e, n: i + 1 })), skippedHarvested }
}

/** One line per entry in extract order. A session's start, PRs, goal, outcome and source
 *  file print once, as an `S<n>` line before its first entry, so everything the relevance
 *  checks read is here and needs no lookup in the JSON (the key and line are derivable
 *  with `block`). */
export function renderList(entries: Entry[]): string {
  const handles = new Map<string, string>()
  const out: string[] = []
  for (const e of entries) {
    let h = handles.get(e.session)
    if (!h) {
      h = `S${handles.size + 1}`
      handles.set(e.session, h)
      out.push(`${h} ${e.session} | started ${e.startedAt} | prs ${e.prs.join(',') || '-'} | goal: ${e.goal} | outcome: ${e.outcome} | file: ${e.file}`)
    }
    const filed = e.sameSession.length ? ` | same session in issues ${e.sameSession.map((n) => `#${n}`).join(',')}` : ''
    out.push(`${e.n} ${e.kind} ${e.endedAt.slice(0, 10)} ${h}${filed}: ${e.text}`)
  }
  return out.join('\n')
}

/** The note plus the key lines of the given entries: what a Seedling body pastes. */
export function renderBlock(entries: Entry[]): string {
  return [NOTE, ...entries.map((e) => e.line)].join('\n')
}

/** What `block` prints: the pasteable block on stdout, and on stderr each source
 *  session's authored fields, once, for reading. Kept apart so stdout stays exactly
 *  what a body pastes. */
export function blockOutput(entries: Entry[], readLog: (file: string) => string): { out: string; err: string } {
  const firstOfSession = new Map<string, Entry>()
  for (const e of entries) if (!firstOfSession.has(e.session)) firstOfSession.set(e.session, e)
  const err = [...firstOfSession.values()].flatMap((e) => {
    const authored = authoredOf(readLog(e.file))
    return authored ? [`Session ${e.session}:\n${authored}`] : []
  })
  return { out: renderBlock(entries), err: err.join('\n\n') }
}

/** The `summary` of a Ledger entry's YAML; empty when absent or not text. */
export function summaryOf(yamlText: string): string {
  const summary = (parseYaml(yamlText) as { summary?: unknown } | null)?.summary
  return typeof summary === 'string' ? flattenText(summary) : ''
}

/** The fields a session wrote itself (goal, outcome, summary, frictions, ideas, learnings),
 *  not the derived trace. Empty when the log has none. */
export function authoredOf(yamlText: string): string {
  const log = (parseYaml(yamlText) ?? {}) as Record<string, unknown>
  const text = (v: unknown) => (typeof v === 'string' ? flattenText(v) : '')
  const list = (v: unknown) => (Array.isArray(v) ? v.map(text).filter(Boolean) : [])
  const frictions = (Array.isArray(log.frictions) ? log.frictions : []).flatMap((f) => {
    const d = text(f?.description)
    const solution = text(f?.solution)
    return d ? [d + (solution ? `; solution: ${solution}` : '')] : []
  })
  const section = (label: string, items: string[]) => (items.length ? [`${label}:`, ...items.map((i) => `- ${i}`)] : [])
  return [
    ...['goal', 'outcome', 'summary'].flatMap((k) => {
      const v = text(log[k])
      return v ? [`${k}: ${v}`] : []
    }),
    ...section('frictions', frictions),
    ...section('ideas', list(log.ideas)),
    ...section('learnings', list(log.learnings)),
  ].join('\n')
}

/** The text of a Tenant glossary's `## Product decisions` section with every other line blanked,
 *  so a match keeps its line number in the file. */
export function productDecisions(md: string): string {
  let inside = false
  return md
    .split('\n')
    .map((l) => {
      if (/^## /.test(l)) {
        inside = /^## Product decisions\s*$/.test(l)
        return ''
      }
      return inside ? l : ''
    })
    .join('\n')
}

export interface DigestIssue extends IssueBody {
  title: string
  state: string
  state_reason?: string | null
  closed_at?: string | null
}

/** `digest` leaves out issues closed `completed` longer ago than this, unless `--all`. */
const DIGEST_COMPLETED_DAYS = 30

export interface DigestSources {
  rulings: { file: string; text: string }[]
  issues: DigestIssue[]
  frictions: { file: string; summary: string }[]
  /** What the harvest runs in the window dropped, so one lenient run can't file what an
   *  earlier one refuted (#4062). */
  pastRuns: { file: string; summary: string }[]
}

/** The summaries of the harvest runs that ended in the window. */
export function pastRuns(logs: SessionLog[], since: number): DigestSources['pastRuns'] {
  return logs
    .filter(({ data }) => data.trigger === 'harvest' && new Date(data.endedAt as string | Date).getTime() >= since)
    .map(({ file, data }) => ({ file, summary: flattenText(data.summary) }))
}

/** The first paragraph under a body's `## The idea`, on one line; empty without one. */
function ideaOf(body: string): string {
  const under = body.split(/^## The idea[ \t\r]*$/m)[1] ?? ''
  return flattenText(under.trim().split(/\r?\n\s*\n|^## /m)[0])
}

/** Everything step 3 judges clusters against, for the model to read whole: the owner's
 *  rulings, every issue title with its state and close reason (an open Seedling with its
 *  idea, which may take a cluster), every Ledger summary, and what recent runs dropped.
 *  No keyword matching, so no cut can hide a hit (#3681). With `completedSince`, an issue
 *  closed `completed` before it is left out: the bulk of the tracker, and its topics are
 *  settled (#4005). */
export function digestReport(src: DigestSources, completedSince?: number): string {
  const old = (i: DigestIssue) =>
    completedSince !== undefined && i.state === 'closed' && i.state_reason === 'completed' && Date.parse(i.closed_at!) < completedSince
  const issues = src.issues.filter((i) => !old(i))
  const section = (name: string, found: string[]) => [`${name}:`, ...(found.length ? found : ['  (none)'])]
  return [
    ...section(
      'rulings',
      src.rulings.flatMap(({ file, text }) => text.split('\n').flatMap((l, i) => (l.trim() ? [`${file}:${i + 1}: ${l}`] : []))),
    ),
    ...section(
      'tracker',
      [...issues].sort((a, b) => b.number - a.number).flatMap((i) => {
        const idea = i.state === 'open' && i.title.startsWith('Seedling:') ? ideaOf(i.body ?? '') : ''
        return [`#${i.number} ${i.state}${i.state_reason ? ` ${i.state_reason}` : ''}: ${i.title}`, ...(idea ? [`  ${idea}`] : [])]
      }),
    ),
    ...section('ledger', src.frictions.map((f) => `${f.file}: ${f.summary}`)),
    ...section('past harvest runs', src.pastRuns.map((r) => `${r.file}: ${r.summary}`)),
  ].join('\n')
}

/** Where `extract` saves the issue list it fetched, for `digest` to reuse. */
export const issuesPath = (extract: string): string => `${extract}.issues.json`

/** The saved issue list of `extract` if present, else a fresh fetch. */
export function loadIssues<T>(extract: string | undefined, fetch: () => T[]): T[] {
  return extract && existsSync(issuesPath(extract)) ? (JSON.parse(readFileSync(issuesPath(extract), 'utf8')) as T[]) : fetch()
}

/** The tests of steps 3 and 4 in order, and the fields a cluster record carries. */
const TESTS = ['worth', 'unbuilt', 'unfiled', 'unrejected', 'ledger', 'simplifying', 'unacted', 'refuter'] as const

/** The most Seedlings one run files. */
export const MAX_OPEN = 3

/** The tests a cluster with this verdict must hold evidence for; undefined for a verdict
 *  that is none of the four forms. */
function neededTests(verdict: string, workflow: boolean): string[] | undefined {
  const all = TESTS.filter((t) => t !== 'simplifying' || workflow)
  if (verdict === 'open') return all
  if (verdict === 'waiting') return all.filter((t) => t !== 'refuter')
  if (/^adds #\d+$/.test(verdict)) return ['worth', 'unbuilt', 'unfiled']
  const dropped = /^dropped (\w+)$/.exec(verdict)?.[1]
  return dropped ? [dropped] : undefined
}

/** A cluster is a `## <name>` block of `field: value` lines. */
function parseClusters(text: string): { name: string; fields: Map<string, string> }[] {
  return text.split(/^## /m).slice(1).map((block) => {
    const [name, ...rest] = block.split(/\r?\n/)
    const fields = new Map<string, string>()
    for (const l of rest) {
      const m = /^([a-z]+):\s*(.*\S)\s*$/.exec(l)
      if (m) fields.set(m[1]!, m[2]!)
    }
    return { name: name!.trim(), fields }
  })
}

/** For the run summary, which the next runs' digest reads: a hand-written one grouped
 *  clusters instead of naming them (#4337). */
export function droppedList(text: string): string[] {
  return parseClusters(text).flatMap(({ name, fields }) => {
    const verdict = fields.get('verdict') ?? ''
    return verdict.startsWith('dropped ') ? [`- ${name}: ${verdict}`] : []
  })
}

/** For the run summary, since a hand count was wrong (#4374). A refuted cluster passed
 *  step 3 and is also dropped; an `adds` one skips tests, so it is only checked. */
export function clusterCounts(text: string): string {
  const verdicts = parseClusters(text).map(({ fields }) => fields.get('verdict') ?? '')
  const passed = verdicts.filter((v) => ['open', 'waiting', 'dropped refuter'].includes(v)).length
  const refuted = verdicts.filter((v) => v === 'dropped refuter').length
  return `clusters: ${verdicts.length} checked, ${passed} passed (${refuted} then refuted), ${droppedList(text).length} dropped in all`
}

/** What is wrong with the per-cluster record (empty: fine). */
export function checkClusters(text: string, sessionOf: Map<number, string>): string[] {
  const problems: string[] = []
  const blocks = parseClusters(text)
  if (!blocks.length) return ['no "## " cluster blocks']
  const verdicts: string[] = []
  const covered = new Set<number>()
  blocks.forEach(({ fields: f }, i) => {
    const at = `cluster ${i + 1}`
    const label = f.get('label')
    if (label !== 'product' && label !== 'workflow') problems.push(`${at}: label must be product or workflow`)
    const ns = (f.get('entries') ?? '').split(',').map((n) => Number(n.trim()))
    if (!f.has('entries') || ns.some((n) => !sessionOf.has(n))) problems.push(`${at}: entries must be comma-separated entry numbers of the extract (e.g. "3, 7")`)
    else {
      // Filing one cluster marks its entries taken, so a second one would lose them.
      const twice = ns.filter((n) => covered.has(n))
      if (twice.length) problems.push(`${at}: entries ${twice.join(', ')} are already in another cluster`)
      ns.forEach((n) => covered.add(n))
      const found = new Set(ns.map((n) => sessionOf.get(n))).size
      if (Number(f.get('sessions')) !== found) problems.push(`${at}: found ${found} distinct sessions behind the entries; sessions must be that count`)
    }
    const verdict = f.get('verdict') ?? ''
    verdicts.push(verdict)
    const need = neededTests(verdict, label === 'workflow')
    const dropped = verdict.startsWith('dropped ') ? need?.[0] : undefined
    if (!need) problems.push(`${at}: verdict must be "open", "waiting", "adds #<issue>" or "dropped <test>"`)
    else if (dropped && !(TESTS as readonly string[]).includes(dropped)) problems.push(`${at}: "${dropped}" is not a test (${TESTS.join(', ')})`)
    if (dropped === 'simplifying' && label === 'product') problems.push(`${at}: the simplifying test is for workflow clusters`)
    for (const t of need ?? []) if (!f.has(t)) problems.push(`${at}: no "${t}:" evidence`)
  })
  const open = verdicts.filter((v) => v === 'open').length
  if (open > MAX_OPEN) problems.push(`${open} open clusters; a run files at most ${MAX_OPEN}, the rest are waiting`)
  if (open < MAX_OPEN && verdicts.includes('waiting')) problems.push(`a cluster is waiting while only ${open} of ${MAX_OPEN} places are taken`)
  // A run that quits clustering early must not go unnoticed (#3396, #3729).
  const missing = [...sessionOf.keys()].filter((n) => !covered.has(n))
  if (missing.length) problems.push(`no cluster holds entries ${missing.join(', ')}`)
  return problems
}

/** The sections `body-template.md` asks for: a body without them sends the owner into the repo. */
export const REQUIRED_HEADINGS = [
  '## The idea',
  '## Why it matters',
  '## Where it came from',
  '## What would change',
  '## What I checked',
  '## Sources',
]

/** What is wrong with a Seedling body before it is posted (empty: fine). The
 *  provenance guard enforces the session header, and its own bare-angle-bracket rule
 *  is reused here so the failure shows before the post, not as a blocked call. */
export function checkBody(body: string, emitted: Set<string>, title?: string): string[] {
  const problems: string[] = []
  const ls = lines(body)
  for (const h of REQUIRED_HEADINGS) if (!ls.includes(h)) problems.push(`missing the section "${h}"`)
  // The header line and the key block carry ids by design, and Sources names the logs by filename.
  const sources = ls.indexOf('## Sources')
  const prose = ls.filter((l, i) => !KEY_RE.test(l) && !l.startsWith('🤖') && (sources < 0 || i < sources))
  if (prose.some((l) => SESSION_ID_RE.test(l))) problems.push('names a session id outside Sources: say its date and what it was doing')
  if (title !== undefined && !title.startsWith('Seedling:')) problems.push('title must start with "Seedling:"')
  for (const [field, text] of [['title', title], ['body', body]] as const) {
    const span = text === undefined ? null : bareAngleBracketSpan(text)
    if (span) problems.push(`bare angle-bracket span ${span} in the ${field}: wrap it in a fenced block, or GitHub drops it`)
  }
  if (body.length > BODY_LIMIT) problems.push(`body is ${body.length} characters, over ${BODY_LIMIT}`)
  for (const l of ls) if (l.startsWith('Harvested:') && !KEY_RE.test(l)) problems.push(`malformed key line: ${l}`)
  const keyIdx = ls.flatMap((l, i) => (KEY_RE.test(l) ? [i] : []))
  if (!keyIdx.length) problems.push('no Harvested: key line')
  const keys = parseKeys(body)
  const retro = keys.filter((k) => k.endsWith(' retro'))
  if (retro.length && keys.length > 1) problems.push('a retro Seedling carries its retro key alone')
  if (retro.length && !/^Seedling: retro\b/.test(title ?? '')) problems.push('a retro Seedling needs --title starting "Seedling: retro"')
  for (const key of keys) if (!emitted.has(key) && !retro.includes(key)) problems.push(`key not emitted by this run's extract: ${key}`)
  // Unfilled template placeholders (#4181); a retro has no session logs to name. Sources is the last section, so scan to the end.
  if (/\bb\d+\.md\d*\b/.test(body)) problems.push('names a placeholder file like b1.md: name the real file')
  if (!retro.length && sources >= 0 && !ls.slice(sources).some((l) => /\.yml\b/.test(l))) problems.push('Sources names no session log (.yml file)')
  const note = ls.indexOf(NOTE)
  if (note < 0) problems.push(`missing the line "${NOTE}"`)
  else {
    if (!ls.slice(0, note).some((l) => /^Agent seedling\b/.test(l))) problems.push('no banner line starting "Agent seedling" above the key block')
    const block = ls.slice(note + 1).findIndex((l) => !KEY_RE.test(l))
    const blockEnd = block < 0 ? ls.length : note + 1 + block
    if (keyIdx.some((i) => i <= note || i >= blockEnd)) problems.push('key lines must sit in one block directly under the note')
  }
  return problems
}

/** What differs between the keys of the file that passed `checkBody` and the keys GitHub stored. */
export function comparePosted(stored: string, file: string): string[] {
  const want = new Set(parseKeys(file))
  const got = new Set(parseKeys(stored))
  return [
    ...[...want].filter((k) => !got.has(k)).map((k) => `stored body lacks key: ${k}`),
    ...[...got].filter((k) => !want.has(k)).map((k) => `stored body has unexpected key: ${k}`),
  ]
}

// ── IO shell ──────────────────────────────────────────────────────────────────

interface RawIssue extends DigestIssue {
  pull_request?: unknown
}

function listIssueBodies(): RawIssue[] {
  const access = resolveAccess(root)
  return listAll<RawIssue>(access, 'issues', { state: 'all' }).filter((i) => i.pull_request === undefined)
}

/** The conversation comments since `since`, each under its issue's number: a run adds a
 *  near-copy to an open Seedling as a comment. Older ones only key entries already out of
 *  the window. */
function listRecentComments(since: number): IssueBody[] {
  return listAll<{ issue_url: string; body: string | null }>(resolveAccess(root), 'issues/comments', { since: new Date(since).toISOString() })
    .map((c) => ({ number: Number(c.issue_url.split('/').pop()), body: c.body }))
}

const DEFAULT_OUT = join(tmpdir(), 'harvest-extract.json')

// A Map, not an object: `--kind constructor` must not find an inherited member.
const KIND_BY_FLAG = new Map<string, Kind>([
  ['ideas', 'idea'],
  ['learnings', 'learning'],
])

/** The kinds `--kind` names; undefined (no flag) means both. */
function parseKinds(argv: string[]): Kind[] | undefined {
  if (!argv.includes('--kind')) return undefined
  const kind = KIND_BY_FLAG.get(flagValue(argv, '--kind') ?? '')
  return kind ? [kind] : fail('--kind must be ideas or learnings')
}

function cmdExtract(argv: string[]): void {
  const since = Date.now() - WINDOW_DAYS * 86_400_000
  const kinds = parseKinds(argv)
  const issues = listIssueBodies()
  const state = harvestedState([...issues, ...listRecentComments(since)])
  const { entries, skippedHarvested } = buildEntries(readSessionLogs(root, { archived: true }), state, since, kinds)
  const out = flagValue(argv, '--out') ?? DEFAULT_OUT
  const count = (k: Kind) => entries.filter((e) => e.kind === k).length
  // `digest` reads this instead of refetching the tracker (about 34 s per call).
  writeFileSync(issuesPath(out), JSON.stringify(issues))
  writeFileSync(out, JSON.stringify({ since: new Date(since).toISOString(), days: WINDOW_DAYS, skippedHarvested, entries }, null, 2) + '\n')
  console.log(`harvest: window ${new Date(since).toISOString()} .. now (${WINDOW_DAYS} days)`)
  console.log(`harvest: ${count('idea')} ideas and ${count('learning')} learnings unharvested; ${skippedHarvested} already harvested`)
  console.log(`harvest: ${entries.length} entries, ordered, written to ${out}`)
}

/** The rulings files `digest` reads: `.out-of-scope/`, the visitor-loop and Glass Box decision
 *  lists, and each Tenant glossary (cut to its product decisions when read). */
export function rulingFiles(dir: string): string[] {
  const glossaries = readdirSync(join(dir, 'layers')).map((t) => `layers/${t}/GLOSSARY.md`)
  return [
    ...readdirSync(join(dir, '.out-of-scope')).map((f) => `.out-of-scope/${f}`),
    '.agents/skills/visitor-loop/decisions.md',
    '.agents/skills/glassbox-lesson/owner-decisions.md',
    ...glossaries,
  ]
}

function cmdDigest(argv: string[]): void {
  const issues = loadIssues(flagValue(argv, '--extract'), listIssueBodies)
  const rulings = rulingFiles(root).map((file) => {
    const text = readFileSync(join(root, file), 'utf8')
    return { file, text: file.endsWith('/GLOSSARY.md') ? productDecisions(text) : text }
  })
  const ledger = 'layers/journal/content/current/frictions'
  const frictions = readdirSync(join(root, ledger)).map((f) => ({ file: `${ledger}/${f}`, summary: summaryOf(readFileSync(join(root, ledger, f), 'utf8')) }))
  const since = argv.includes('--all') ? undefined : Date.now() - DIGEST_COMPLETED_DAYS * 86_400_000
  const runs = pastRuns(readSessionLogs(root, { archived: true }), Date.now() - WINDOW_DAYS * 86_400_000)
  console.log(digestReport({ rulings, issues, frictions, pastRuns: runs }, since))
}

function readExtract(path: string): { entries: Entry[] } {
  return JSON.parse(readFileSync(path, 'utf8')) as { entries: Entry[] }
}

function main(): void {
  const [cmd, ...argv] = process.argv.slice(2)
  if (cmd === 'extract') return cmdExtract(argv)
  if (cmd === 'list') {
    const [path] = argv
    if (!path) fail('usage: list <extract.json>')
    console.log(renderList(readExtract(path).entries))
    console.log(`\nMore on an entry or a session: jq '.entries[] | select(.n == 13)' ${path}`)
    console.log(`  jq -r '.entries[] | select(.session == "SESSION_ID") | .text' ${path}`)
    return
  }
  if (cmd === 'block') {
    const [path, ...ns] = argv
    if (!path || !ns.length) fail('usage: block <extract.json> <n> [n...]')
    const entries = readExtract(path).entries
    const picked = ns.map((n) => entries.find((e) => e.n === Number(n)) ?? fail(`no entry ${n} in ${path}`))
    const { out, err } = blockOutput(picked, (file) => readFileSync(join(root, file), 'utf8'))
    if (err) console.error(err)
    return console.log(out)
  }
  if (cmd === 'digest') return cmdDigest(argv)
  if (cmd === 'check-clusters') {
    const [file] = argv
    const extract = flagValue(argv, '--extract')
    if (!file || !extract) fail('usage: check-clusters <harvest-checks.md> --extract <extract.json>')
    const text = readFileSync(file, 'utf8')
    const problems = checkClusters(text, new Map(readExtract(extract).entries.map((e) => [e.n, e.session] as const)))
    if (problems.length) fail(problems.join('\n'))
    return console.log(['check-clusters: ok', clusterCounts(text), ...droppedList(text)].join('\n'))
  }
  if (cmd === 'check-body') {
    const [file] = argv
    const extract = flagValue(argv, '--extract')
    if (!file || !extract) fail('usage: check-body <body-file> --extract <extract.json> [--title T]')
    const problems = checkBody(readFileSync(file, 'utf8'), new Set(readExtract(extract).entries.map((e) => e.key)), flagValue(argv, '--title'))
    if (problems.length) fail(problems.join('\n'))
    return console.log('check-body: ok')
  }
  if (cmd === 'check-posted') {
    const [number, file] = argv
    if (!number || !file) fail('usage: check-posted <issue-number> <body-file>')
    const issue = getJson<IssueBody>(resolveAccess(root), `issues/${Number(number)}`)
    const problems = comparePosted(issue.body ?? '', readFileSync(file, 'utf8'))
    if (problems.length) fail(problems.join('\n'))
    return console.log(`check-posted: #${number} stores the checked keys`)
  }
  fail('unknown command; expected extract | list | block | digest | check-clusters | check-body | check-posted')
}

runIfMain(import.meta.url, main)
