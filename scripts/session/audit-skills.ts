// The audit-skills helper (ADR-0015): the facts the `audit-skills` Skill starts
// from, as compact JSON: our own Skills (never installed ones) with the date each
// was last observed, the sessions no audit has read yet, the Routine runs
// without a recorded cost, and the closure-completeness signals. Every
// judgement stays with the Skill's session.
//
// Usage:  tsx scripts/session/audit-skills.ts
//         tsx scripts/session/audit-skills.ts --doc-reads   (how many of the last 7 days' sessions opened each doc)
//         tsx scripts/session/audit-skills.ts --skill NAME --since ISO   (one Skill's usage)
//         tsx scripts/session/audit-skills.ts --adr-reads --since ISO [--until ISO]   (governing ADRs read in full)
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, matchesGlob } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { isContentPath } from './transcript-trace.ts'
import { adrHint, isExternalSession, type AdrHint } from '../../shared/schemas/session.ts'
import { git, SESSION_TRAILER } from '../lib/git.ts'
import { listAll, resolveAccess, type Access } from '../lib/github-client.ts'
import { readProvenanceHeader } from '../lib/provenance-header.ts'
import { toOpenIssue, type OpenIssue, type RawIssueApiRecord } from '../github/list-open-issues.ts'
import { ROUTINES_DIR } from './prune-routine-runs.ts'
import { ARCHIVED_SESSIONS_DIR, readSessionLogs, SESSIONS_DIR } from './journal-files.ts'
import { fail, flagValue, root, runIfMain } from '../lib/cli.ts'
import { adrDocNumber, loadRules, RULES_DIR, ruleAdr, rulePaths, type RuleFile } from '../lib/adr-rules.ts'

/** The Routine whose last completed run marks what is still unread. */
const AUDIT = 'audit-skills'
/** Days the closure signals and `--doc-reads` look back, and how far the unread
 *  sessions reach when no completed audit is on record. */
export const DEFAULT_WINDOW_DAYS = 7
/** A log lands on `main` shortly after its session's `endedAt`, so the last audit
 *  may have missed one that ended just before it started. */
export const LANDING_SLACK_MS = 10 * 60_000

/** Calendar window bounding the work-commit scan behind `manuallyRescuedClosures`
 *  ONLY. The orphan check looks back `DEFAULT_WINDOW_DAYS` instead, and reports its
 *  cutoff in `orphanScan.since` so a short window can't pass as a clean sweep
 *  (issue #738). A rescue is a *timing* signal about a recent close, so a short
 *  window costs it nothing. */
export const WORK_COMMIT_SCAN_DAYS = 4
/** The exact keyword a session records — in a friction's `description` — when a
 *  human, not the session's own judgement, prompted its closure (`close-session`
 *  SKILL.md is the single home for the rule). Grepping for it turns the
 *  otherwise-invisible manual nudge into a counted signal. */
export const HUMAN_PROMPTED_CLOSURE = 'HUMAN-PROMPTED-CLOSURE'
/** Gap (hours) between a session's last work commit and its own closure beyond
 *  which the closure reads as manually rescued rather than self-judged. Grounded
 *  in observed data: healthy sessions close within minutes-to-~½h of their last
 *  work commit, while the motivating rescue (session_019pNrz, #397) idled ~16h.
 *  Tunable — set well above the healthy tail, well below a genuine rescue. */
export const RESCUED_GAP_HOURS = 6
/** Session id → resolving issue/PR reference, for an `orphanedSessions` entry
 *  already triaged: it stays visible with a `resolvedBy` cutoff rather than
 *  resurfacing as fresh evidence (issue #447 item 4). */
export const RESOLVED_ORPHANED_SESSIONS: ReadonlyMap<string, string> = new Map([
  ['session_019aeaoPHYWMJVekmUvTMhQ9', '#736'],
  ['session_01QdPGeF2hNwJLtnvzv1Rsi1', '#1063'],
  ['session_013zxzeRSWoXMFrjotsqrUF9', '#3766'],
])

/** Paths this helper reads. */
export const INVENTORY_DIR = 'layers/journal/content/current/skills'
export const SKILLS_DIR = '.agents/skills'
/** The installed Skills' lockfile — a Skill named here is not ours to edit (ADR-0015). */
export const SKILLS_LOCK = 'skills-lock.json'

// Exported so the unit tests can build synthetic `git log` output with them.
export const SEP = '\x1f' // field separator
export const REC = '\x1e' // record separator

// ── Types ───────────────────────────────────────────────────────────────────

/** One parsed, internal (non-external) session log. */
export interface Session {
  session: string
  /** Repo-relative path of the log. */
  file: string
  kind: string
  goal: string
  /** Brackets the run against `SkillRow.changes`: a change landed after this
   *  instant is one the run never saw. */
  startedAt: string
  endedAt: string
  /** Skill names only, filtered to real Skills on disk (issue #545). */
  skillsUsed: string[]
  /** A friction `description` carries `HUMAN_PROMPTED_CLOSURE` (`close-session`). */
  humanPromptedClosure: boolean
  /** `docsRead` paths, feeding `buildDocReadCounts`. */
  docsRead: string[]
  /** `docsReadBySubagents` paths (a subset of `docsRead`), feeding `skillQuery`. */
  docsReadBySubagents: string[]
  filesEdited: string[]
  adrHints: AdrHint[]
  /** The Routine that fired it (`entrypoint: remote_trigger`), else null. */
  trigger: string | null
  /** The log's `status` is `completed`. */
  completed: boolean
}
/** An unread session as printed. */
export type UnreadSession = Omit<Session, 'humanPromptedClosure' | 'docsRead' | 'docsReadBySubagents' | 'completed' | 'trigger' | 'filesEdited' | 'adrHints'>
export interface OwnSkill {
  /** `scripts/` paths (any depth) its SKILL.md names — its resources, watched for
   *  changes alongside its own folder. */
  scripts: string[]
}
/** One first-parent `origin/main` commit and the paths it touched; `landedAt`
 *  is its committer date in UTC — when runs started seeing the change. */
export interface Landing {
  sha: string
  landedAt: string
  paths: string[]
}
/** One `observations` entry (ADR-0015). */
export interface Observation {
  date: string
  note: string
}
export interface InventoryEntry {
  /** The owner's goals for each run (ADR-0015). */
  watchFor: string[]
  observations: Observation[]
}
/** One of our own Skills; installed ones are never audited (ADR-0015). */
export interface SkillRow {
  name: string
  /** Date of its newest observation; `null` when it has none. */
  lastObserved: string | null
  /** Ids of the unread `sessions` that used it. */
  usedIn: string[]
  watchFor: string[]
  observations: Observation[]
  /** What landed touching this Skill's folder or a script it names since the
   *  earliest `usedIn` run started, newest first. A run whose `startedAt`
   *  precedes a landing answers to the text before it (`git show <sha>^:<path>`):
   *  untested by it, not broken (#1479, #1515). */
  changes: Landing[]
}
/** One Routine's runs whose cost is not recorded yet; the agent looks up each id's
 *  usage (issue #2239). */
export interface RoutineRuns {
  routine: string
  runs: { session: string; startedAt: string; durationSeconds: number }[]
}

/** issue #349's orphaned-session signal. */
export interface OrphanedSession {
  session: string
  commits: string[]
  date: string
  /** Set when `RESOLVED_ORPHANED_SESSIONS` names this session — see that
   *  constant for what the annotation means. */
  resolvedBy?: string
}
/** Why an orphan candidate was suppressed — the two levers are attributed
 *  separately so a reader can tell an automatic rule from a hand-written
 *  annotation (issue #754). */
export type OrphanSuppressionReason = 'misfile-cleanup' | 'resolved-annotation'
/** One line of the orphan suppression log: a candidate one of the levers acted
 *  on, reported rather than silently dropped (issue #754). A rule that moves
 *  the orphan count, which tells whether `close-session` alone keeps sessions
 *  logging (ADR-0009), must leave an audit trail, or a false suppression is indistinguishable from a healthy denominator.
 *  The two reasons are **asymmetric**, which is why this is a log and not a list
 *  of removals: a `misfile-cleanup` entry is *removed from* `orphanedSessions`;
 *  a `resolved-annotation` entry is *still listed* there, annotated with its
 *  `resolvedBy` cutoff (issue #447 item 4). */
export interface OrphanSuppressionEntry {
  session: string
  commits: string[]
  date: string
  reason: OrphanSuppressionReason
  /** The added-then-removed session-log path `resolvedMisfilePath` matched on —
   *  `misfile-cleanup` only. */
  path?: string
  /** `RESOLVED_ORPHANED_SESSIONS`' reference — `resolved-annotation` only. */
  resolvedBy?: string
}
/** A session that logged but flagged its own closure as human-prompted (the
 *  `HUMAN_PROMPTED_CLOSURE` friction keyword). */
export interface HumanPromptedClosure {
  session: string
  endedAt: string
}
/** A session whose closure landed a long time after its last work commit — the
 *  timing counterpart to `HumanPromptedClosure`, catching a manual rescue even
 *  when the session didn't log the keyword. `gapHours` is that delay. */
export interface ManuallyRescuedClosure {
  session: string
  endedAt: string
  /** ISO date of the session's most recent work commit on `origin/main`. */
  lastWorkCommit: string
  gapHours: number
}

export interface Scorecard {
  /** `LANDING_SLACK_MS` before the last completed audit started. `sessions` ended
   *  at or after it, so a missed or failed audit loses none; a few come up twice
   *  (one that ended near that start, or that a hand-run audit read). */
  since: string
  /** Our own Skills, longest unobserved first. */
  skills: SkillRow[]
  /** The unread sessions, newest first. */
  sessions: UnreadSession[]
  routineRuns: RoutineRuns[]
  orphanedSessions: OrphanedSession[]
  /** Read before trusting an empty `orphanedSessions`: `scanned: false` means
   *  nothing was looked at (issue #738). */
  orphanScan: OrphanScanStatus
  /** Every orphan candidate a suppression lever acted on (issue #754). Only
   *  `misfile-cleanup` removes one from `orphanedSessions`; a
   *  `resolved-annotation` stays listed there with its `resolvedBy`. */
  orphanSuppressionLog: OrphanSuppressionEntry[]
  humanPromptedClosures: HumanPromptedClosure[]
  manuallyRescuedClosures: ManuallyRescuedClosure[]
}

// ── Pure core (unit-tested) ───────────────────────────────────────────────────

/** The sessions that ended at or after `since`, newest first (ties by id). */
export function pickWindow(sessions: readonly Session[], since: string): Session[] {
  const from = Date.parse(since)
  return sessions
    .filter((s) => Date.parse(s.endedAt) >= from)
    .sort((a, b) => b.endedAt.localeCompare(a.endedAt) || b.session.localeCompare(a.session))
}

/** The sessions that STARTED at or after `since`: one that began before a Skill
 *  landed couldn't use it, so an end-time window misleads (#2384). */
export function startedWindow(sessions: readonly Session[], since: string): Session[] {
  const from = Date.parse(since)
  return sessions.filter((s) => Date.parse(s.startedAt) >= from)
}

export interface SkillQuerySession {
  session: string
  /** `docs/adr/` paths the main agent read; `docsRead` also holds the subagents' reads. */
  adrsRead: string[]
  adrsReadBySubagents: string[]
}
export interface SkillQuery {
  used: Record<string, SkillQuerySession[]>
  notUsed: Record<string, SkillQuerySession[]>
}

/** `sessions` split by whether they used `skill`, each side grouped by kind. */
export function skillQuery(sessions: readonly Session[], skill: string): SkillQuery {
  const adrs = (paths: readonly string[]) => paths.filter((p) => p.startsWith('docs/adr/'))
  const out: SkillQuery = { used: {}, notUsed: {} }
  for (const s of sessions) {
    const side = s.skillsUsed.includes(skill) ? out.used : out.notUsed
    ;(side[s.kind] ??= []).push({ session: s.session, adrsRead: adrs(s.docsRead).filter((p) => !s.docsReadBySubagents.includes(p)), adrsReadBySubagents: adrs(s.docsReadBySubagents) })
  }
  return out
}

export interface AdrReads {
  sessions: number
  /** Sessions with at least one governing ADR. */
  governed: number
  /** Session–ADR pairs where a rule's `paths` match a file the session edited. */
  pairs: number
  readInFull: number
  readInFullPct: number | null
  /** Governed sessions that read every governing ADR in full, or none. */
  readAll: number
  readNone: number
}

/** Per session kind and overall: how many governing ADRs each session read in
 *  full, by its own or a subagent's read (`docsRead` holds both). Measures the
 *  write-time hint, `scripts/hooks/adr-read-hint.ts`. */
export function adrReadReport(sessions: readonly Session[], rules: readonly RuleFile[]): Record<string, AdrReads> {
  const globs = rules.flatMap((r) => rulePaths(r.text).map((g) => [ruleAdr(r.file), g] as const)).filter(([n]) => n)
  const out: Record<string, AdrReads> = {}
  for (const s of sessions) {
    const governing = new Set(globs.filter(([, g]) => s.filesEdited.some((f) => matchesGlob(f, g))).map(([n]) => n!))
    // A log records a partial Read like a full one, so this is an upper bound.
    const read = [...governing].filter((n) => s.docsRead.some((p) => adrDocNumber(p) === n)).length
    for (const key of ['all', s.kind]) {
      const a = (out[key] ??= { sessions: 0, governed: 0, pairs: 0, readInFull: 0, readInFullPct: null, readAll: 0, readNone: 0 })
      a.sessions++
      if (!governing.size) continue
      a.governed++
      a.pairs += governing.size
      a.readInFull += read
      if (read === governing.size) a.readAll++
      if (read === 0) a.readNone++
      a.readInFullPct = Math.round((100 * a.readInFull) / a.pairs)
    }
  }
  return out
}

/** Per ADR and how it matched: the `adrHints` entries, so each session counts
 *  once for its main agent and once for all its subagents together, and how
 *  many of those read the ADR in full afterwards. */
export function adrHintReport(sessions: readonly Session[]): Record<string, { contextsHinted: number; readAfter: number; readAfterPct: number }> {
  const out: Record<string, { contextsHinted: number; readAfter: number; readAfterPct: number }> = {}
  for (const h of sessions.flatMap((s) => s.adrHints)) {
    const a = (out[`ADR-${String(h.adr).padStart(4, '0')} ${h.via}`] ??= { contextsHinted: 0, readAfter: 0, readAfterPct: 0 })
    a.contextsHinted++
    if (h.readAfter) a.readAfter++
    a.readAfterPct = Math.round((100 * a.readAfter) / a.contextsHinted)
  }
  return out
}

export type IssueRecord = RawIssueApiRecord & { body?: string | null }

/** Open issues whose title or body names `skill` as a whole token. */
export function issuesNamingSkill(records: readonly IssueRecord[], skill: string): OpenIssue[] {
  return records.filter((r) => namesSkill(`${r.title}\n${r.body ?? ''}`, skill)).flatMap((r) => toOpenIssue(r) ?? [])
}

/** When the newest completed audit started, else `fallback`. A hand-run audit
 *  doesn't count: at worst its sessions are read again. */
export function lastAuditStart(sessions: readonly Session[], fallback: string): string {
  const starts = sessions.filter((s) => s.trigger === AUDIT && s.completed).map((s) => s.startedAt)
  return starts.reduce((a, b) => (a > b ? a : b), '') || fallback
}

/** What an audit still has to read, and the runs whose cost it may still have to
 *  record: a week of them, or more when the last audit is further back. */
export function auditWindows(sessions: readonly Session[], weekAgo: string): { since: string; unread: Session[]; costed: Session[] } {
  const since = new Date(Date.parse(lastAuditStart(sessions, weekAgo)) - LANDING_SLACK_MS).toISOString()
  return { since, unread: pickWindow(sessions, since), costed: pickWindow(sessions, since < weekAgo ? since : weekAgo) }
}

/** One row per Skill in `own`, the longest unobserved first (never observed
 *  leads), ties by name. */
export function buildSkillRows(
  own: ReadonlyMap<string, OwnSkill>,
  inventory: ReadonlyMap<string, InventoryEntry>,
  unread: readonly Session[],
  landings: readonly Landing[] = [],
): SkillRow[] {
  return [...own].map(([name, { scripts }]) => {
    const { watchFor = [], observations = [] } = inventory.get(name) ?? {}
    const usedIn = unread.filter((s) => s.skillsUsed.includes(name)).map((s) => s.session)
    return {
      name,
      lastObserved: observations.map((o) => o.date).sort().at(-1) ?? null,
      usedIn,
      watchFor,
      observations,
      changes: pickSkillChanges(landings, name, scripts, earliestStart(unread, usedIn)),
    }
  }).sort((a, b) => (a.lastObserved ?? '').localeCompare(b.lastObserved ?? '') || a.name.localeCompare(b.name))
}

// The `scripts/**/*.ts` and `.agents/skills/<name>/scripts/**/*.ts` paths a
// SKILL.md names, whole, deduplicated, in order of first mention.
export function scriptsNamedIn(skillMd: string): string[] {
  return [...new Set(skillMd.match(/(?<![\w./-])(?:\.agents\/skills\/[\w-]+\/)?scripts\/(?:[\w-]+\/)*[\w.-]+\.ts\b/g) ?? [])]
}

/** Expects `readLandings`' `git log --name-only` format: a header line (`sha`
 *  SEP `committer date`) then one path per line. Dates are normalised to UTC so
 *  they compare against a log's `startedAt` as plain strings. */
export function parseLandings(raw: string): Landing[] {
  const out: Landing[] = []
  for (const block of raw.split(REC).map((b) => b.trim()).filter(Boolean)) {
    const [header, ...paths] = block.split('\n')
    const [sha, date] = (header ?? '').split(SEP)
    const epoch = Date.parse(date ?? '')
    if (!sha || !Number.isFinite(epoch)) continue
    out.push({ sha, landedAt: new Date(epoch).toISOString(), paths: paths.map((p) => p.trim()).filter(Boolean) })
  }
  return out
}

/** The earliest `startedAt` among `ids`' sessions, or `null` when none started. */
export function earliestStart(sessions: readonly Session[], ids: readonly string[]): string | null {
  const starts = sessions.filter((s) => ids.includes(s.session) && s.startedAt).map((s) => s.startedAt)
  return starts.length ? starts.reduce((a, b) => (a < b ? a : b)) : null
}

/** The landings since `from` that touched `.agents/skills/<name>/` or one of
 *  `scripts`, each narrowed to those paths; none when no run started. */
export function pickSkillChanges(landings: readonly Landing[], name: string, scripts: readonly string[], from: string | null): Landing[] {
  if (from === null) return []
  const own = `${SKILLS_DIR}/${name}/`
  return landings.flatMap((l) => {
    const paths = l.paths.filter((p) => p.startsWith(own) || scripts.includes(p))
    return paths.length && l.landedAt >= from ? [{ ...l, paths }] : []
  })
}

/** Routine-fired sessions not in `recorded`, grouped by Routine, sorted by name,
 *  keeping input order within one. */
export function pickRoutineRuns(sessions: readonly Session[], recorded: ReadonlySet<string> = new Set()): RoutineRuns[] {
  const byRoutine = new Map<string, RoutineRuns['runs']>()
  for (const s of sessions) {
    if (!s.trigger || recorded.has(s.session)) continue
    const durationSeconds = Math.round((Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 1000)
    byRoutine.set(s.trigger, [...(byRoutine.get(s.trigger) ?? []), { session: s.session, startedAt: s.startedAt, durationSeconds }])
  }
  return [...byRoutine].sort(([a], [b]) => a.localeCompare(b)).map(([routine, runs]) => ({ routine, runs }))
}

/** Path → how many sessions opened it; a session reading a path twice counts once.
 *
 *  **This docstring is the single home for how to read a doc-read count** (read
 *  by `frictions-to-fixes`). A doc a Skill tells you to read, sitting at 0, is
 *  evidence the pointer isn't landing — but only ever *corroborating* evidence,
 *  for three independent reasons: a topic-scoped doc reads 0 because that work
 *  didn't come up; a shell read is credited only when its output shows the doc
 *  (`shell-reads.ts`' header lists the gaps); and since subagent reads are folded
 *  into the parent's list (`transcript-trace.ts`'s `foldSubagentTrace`), "opened"
 *  can mean a subagent opened it, not the session that hit the friction. Never a
 *  finding alone. */
export function buildDocReadCounts(sessions: readonly Session[]): Record<string, number> {
  const counts = new Map<string, number>()
  for (const s of sessions) {
    for (const path of new Set(s.docsRead)) counts.set(path, (counts.get(path) ?? 0) + 1)
  }
  return Object.fromEntries([...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])))
}

/** Whether `text` names `skill` as a whole token — `grilling` never matches inside
 *  `grill-with-docs`, and `/code-review` matches. */
export function namesSkill(text: string, skill: string): boolean {
  return new RegExp(`(?<![\\w-])${skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(text)
}

/** One parsed log as a `Session`, or `null` for an EXTERNAL log — excluded from
 *  the self-improvement corpus entirely (ADR-0009). `skillNames` drops
 *  a `skillsUsed` entry that isn't a real Skill, e.g. "model" (issue #545). */
export function toSession(raw: Record<string, unknown>, file: string, skillNames: ReadonlySet<string>): Session | null {
  if (isExternalSession(raw)) return null
  const used = (Array.isArray(raw.skillsUsed) ? raw.skillsUsed : [])
    .filter((u: Record<string, unknown>) => skillNames.has(String(u.name ?? '')))
  const frictions = Array.isArray(raw.frictions) ? raw.frictions : []
  return {
    session: String(raw.session ?? ''),
    file,
    kind: String(raw.kind ?? ''),
    goal: String(raw.goal ?? ''),
    startedAt: String(raw.startedAt ?? ''),
    endedAt: String(raw.endedAt ?? ''),
    skillsUsed: used.map((u: Record<string, unknown>) => String(u.name)),
    humanPromptedClosure: hasHumanPromptedClosure(frictions.map((fr: Record<string, unknown>) => String(fr.description ?? ''))),
    // transcript-trace.ts's noise rule, reapplied on read to clean older logs.
    docsRead: (Array.isArray(raw.docsRead) ? raw.docsRead : [])
      .map((d: Record<string, unknown>) => String(d.path ?? ''))
      .filter(isContentPath),
    docsReadBySubagents: (Array.isArray(raw.docsReadBySubagents) ? raw.docsReadBySubagents : []).map(String),
    filesEdited: (Array.isArray(raw.filesEdited) ? raw.filesEdited : []).map(String),
    adrHints: adrHint.array().catch([]).parse(raw.adrHints ?? []),
    trigger: raw.entrypoint === 'remote_trigger' && raw.trigger ? String(raw.trigger) : null,
    completed: raw.status === 'completed',
  }
}

export interface SessionTrailerRef {
  sha: string
  date: string // commit author date, UTC ISO-8601 (git %aI)
  session: string
}

/** One raw record as read off the GitHub REST `pulls` list endpoint, trimmed to
 *  what the orphan check reads. */
export interface RawPullRequestApiRecord {
  number: number
  body: string | null
  merged_at: string | null
  merge_commit_sha: string | null
  updated_at?: string
}

/** One raw record of the REST `issues` list endpoint (which also lists pull
 *  requests, told apart by `pull_request`). */
export interface RawIssueBodyRecord {
  number: number
  body: string | null
  created_at: string
  pull_request?: unknown
}

/** Whether the orphan check's candidate source could be read at all, and how
 *  much of it there was. The failure arm is the whole point of issue #738: a
 *  source that could not be read must stay distinguishable from one that was
 *  read and found nothing, because the silent version of that difference is
 *  what let a real orphan pass as a clean sweep. Reported on the scorecard;
 *  carries no candidate data, so it stays cheap to include on every run. */
export type OrphanScanStatus =
  | { scanned: true; since: string; mergedPullRequests: number; issues: number; withSession: number }
  | { scanned: false; reason: string }

/** `OrphanScanStatus` plus the candidates themselves — the reader's own return
 *  shape, kept separate so the scorecard reports the status without carrying one
 *  entry per merged pull request. */
export type OrphanCandidateScan = { status: OrphanScanStatus; refs: SessionTrailerRef[] }

/** One commit's added/removed file paths (`git log --name-status`) along
 *  `origin/main`'s first-parent line — the raw material `resolvedMisfilePath`
 *  diffs against to catch a same-run mis-file cleanup (issue #574). First-parent
 *  because an orphan candidate is now keyed on its pull request's MERGE commit
 *  (issue #738), and a merge only carries a file list on that line. */
export interface CommitFileChange {
  sha: string
  date: string // commit author date, UTC ISO-8601 (git %aI)
  added: string[]
  removed: string[]
}

/** Expects `readSessionTrailers`'s `git log` format. */
export function parseSessionTrailers(raw: string): SessionTrailerRef[] {
  const out: SessionTrailerRef[] = []
  for (const block of raw.split(REC).map((b) => b.trim()).filter(Boolean)) {
    const nl = block.indexOf('\n')
    const header = nl >= 0 ? block.slice(0, nl) : block
    const body = nl >= 0 ? block.slice(nl + 1) : ''
    const [sha, date] = header.split(SEP)
    if (!sha || !date) continue
    const m = body.match(SESSION_TRAILER)
    if (!m) continue
    out.push({ sha, date, session: m[1] as string })
  }
  return out
}

/** The legacy `Claude-Session:` footer's id, in genuine TRAILER POSITION — its
 *  own line, not mid-sentence. The anchor and the id-shape check are both
 *  load-bearing, not tidying: PR #120's body explains the trailer format inline
 *  (`… (\`Claude-Session: https://claude.ai/code/session_01…\`) …`) and the
 *  unanchored `SESSION_TRAILER` matched it, inventing an orphan for the elided
 *  id `session_01…\`)`. That is issue #692's class of bug — a quoted marker read
 *  as authorship — and `SESSION_TRAILER` stays as-is because other readers
 *  (`commit-trailer.ts`, `github-provenance-guard.ts`) want its looser reach. */
function legacyTrailerSession(body: string): string | undefined {
  for (const line of body.split('\n')) {
    if (!/^Claude-Session:/.test(line)) continue
    const id = line.match(SESSION_TRAILER)?.[1]
    if (id && /^[A-Za-z0-9_-]+$/.test(id)) return id
  }
  return undefined
}

/** The session a PR or issue body names as its origin: ADR-0017's header, else
 *  the legacy footer (never a quoted URL; see `pullRequestSessionRef`). */
function originSession(body: string | null): string | undefined {
  return readProvenanceHeader(body ?? '')?.sessionId ?? legacyTrailerSession(body ?? '')
}

/** The session a merged pull request records as its origin, shaped as the same
 *  `SessionTrailerRef` the comparison already consumes so only the *source*
 *  changes (issue #738). `null` for a closed-unmerged pull request, or a merged
 *  one whose body carries no session marker at all — a body predating #737's
 *  fix can lack one, and contributing no candidate is the honest outcome there.
 *
 *  Only the two DELIBERATE authorship markers count: ADR-0017's header (anchored
 *  at the body's start) and the legacy `Claude-Session:` footer (anchored to its
 *  own line — see `legacyTrailerSession`). `sessionIdsIn` is deliberately NOT
 *  used: it reads any session URL wherever it appears, so a body quoting another
 *  session would be attributed to it (issue #692's class of bug), and a
 *  mis-attributed candidate is a fabricated orphan.
 *
 *  Keyed on the merge commit so `resolvedMisfilePath` can still match this
 *  candidate against `readCommitFileChanges`; `pr-<number>` is the fallback for
 *  a merged pull request GitHub reports without one, since dropping the
 *  candidate to preserve a tidy sha is the silent truncation this issue exists
 *  to remove. */
export function pullRequestSessionRef(record: RawPullRequestApiRecord): SessionTrailerRef | null {
  if (!record.merged_at) return null
  const session = originSession(record.body)
  if (!session) return null
  return { sha: record.merge_commit_sha || `pr-${record.number}`, date: record.merged_at, session }
}

/** The session an issue records as its origin, keyed `issue-<number>` (an issue
 *  has no merge commit). Catches a session that only filed issues. `null` for a
 *  pull request in the issues listing or a body with no deliberate marker. */
export function issueSessionRef(record: RawIssueBodyRecord): SessionTrailerRef | null {
  if (record.pull_request) return null
  const session = originSession(record.body)
  if (!session) return null
  return { sha: `issue-${record.number}`, date: record.created_at, session }
}

/** Every merged pull request's originating session, as the candidate set the
 *  orphan comparison runs against (issue #738). Ordering and per-session
 *  grouping are `groupSessionReferences`' job, not this one's. */
export function parseMergedPullRequests(records: RawPullRequestApiRecord[]): SessionTrailerRef[] {
  return records.map(pullRequestSessionRef).filter((ref): ref is SessionTrailerRef => ref !== null)
}

/** Expects `readCommitFileChanges`'s `git log --name-status` format: a header
 *  line (`sha` SEP `date`) followed by `STATUS\tpath` lines. A rename
 *  (`R100\told\tnew`, only emitted when git's rename detection fires) counts
 *  as removing `old` and adding `new`. */
export function parseCommitFileChanges(raw: string): CommitFileChange[] {
  const out: CommitFileChange[] = []
  for (const block of raw.split(REC).map((b) => b.trim()).filter(Boolean)) {
    const lines = block.split('\n')
    const header = lines[0] ?? ''
    const [sha, date] = header.split(SEP)
    if (!sha || !date) continue
    const added: string[] = []
    const removed: string[] = []
    for (const line of lines.slice(1)) {
      const m = line.match(/^([AMDRC])\d*\t([^\t]+)(?:\t(.+))?$/)
      if (!m) continue
      const [, status, path, renamedTo] = m
      if (status === 'A') added.push(path as string)
      else if (status === 'D') removed.push(path as string)
      else if (status === 'R') {
        removed.push(path as string)
        if (renamedTo) added.push(renamedTo)
      }
    }
    out.push({ sha, date, added, removed })
  }
  return out
}

/** `date` is the earliest, not latest, commit referencing the session —
 *  matches an orphan's own actual age. Compares by parsed epoch, not raw
 *  string — see `findManuallyRescuedClosures`'s inline comment for why
 *  (mixed `git %aI` UTC offsets defeat a lexicographic compare). */
export function groupSessionReferences(
  refs: SessionTrailerRef[],
): Map<string, { commits: string[]; date: string }> {
  const out = new Map<string, { commits: string[]; date: string }>()
  for (const { sha, date, session } of refs) {
    const entry = out.get(session) ?? { commits: [], date }
    entry.commits.push(sha)
    if (Date.parse(date) < Date.parse(entry.date)) entry.date = date
    out.set(session, entry)
  }
  return out
}

/** True when a path is one a session log could have been mis-filed to — the
 *  scope of the mis-file this check suppresses. Deliberately does NOT require
 *  the candidate session's own id: a mis-file is by definition filed under the
 *  *wrong* id (issue #574), so matching on the candidate's id would never fire. */
export function isSessionLogPath(path: string): boolean {
  return (
    path.endsWith('.yml') && (path.startsWith(`${SESSIONS_DIR}/`) || path.startsWith(`${ARCHIVED_SESSIONS_DIR}/`))
  )
}

/** The SESSION LOG path a commit referencing the orphan-candidate session added
 *  and some other commit in `changes` later removed — a same-run mis-file (e.g.
 *  a CLI-transcript-id session log filed under the wrong id) cleaned up before
 *  it became a genuine orphan, not a real gap (issue #574) — or `null` when no
 *  such path exists. Returns the path rather than a bare boolean so the
 *  suppression it drives can name what triggered it (issue #754). Matches on
 *  the exact path only; a rename that changes the path doesn't count as a
 *  removal of the original.
 *
 *  The `isSessionLogPath` scope is load-bearing, not a tidy-up: without it any
 *  added-then-deleted file suppressed the whole session, so a session that
 *  folded a doc into its single home and deleted the standalone file went
 *  unreported across four consecutive daily sweeps (issue #747). */
export function resolvedMisfilePath(commits: string[], changes: CommitFileChange[]): string | null {
  const bySha = new Map(changes.map((c) => [c.sha, c]))
  for (const sha of commits) {
    const change = bySha.get(sha)
    if (!change) continue
    for (const path of change.added) {
      if (!isSessionLogPath(path)) continue
      // Epoch, not string compare — the same mixed-offset hazard
      // `groupSessionReferences` guards against (issue #747).
      const addedAt = Date.parse(change.date)
      if (changes.some((c) => c.sha !== sha && Date.parse(c.date) > addedAt && c.removed.includes(path))) return path
    }
  }
  return null
}

/** Both halves of the orphan check, so no suppression is invisible: `orphaned`
 *  is issue #349's signal, `suppressed` is the orphan suppression log — every
 *  candidate a lever acted on (issue #754). Both sorted oldest-first — the most
 *  actionable triage order (issue #349). `fileChanges` (default `[]`, backward
 *  compatible) feeds `resolvedMisfilePath` to drop a resolved same-run mis-file
 *  rather than surface it as a fresh orphan (issue #574) — that candidate is
 *  removed from `orphaned`. `resolved` (default `RESOLVED_ORPHANED_SESSIONS`)
 *  is asymmetric to the mis-file lever: an annotated candidate
 *  stays listed in `orphaned` *and* is attributed in `suppressed`. */
export function findOrphanedSessions(
  refs: SessionTrailerRef[],
  knownSessionIds: Set<string>,
  fileChanges: CommitFileChange[] = [],
  resolved: ReadonlyMap<string, string> = RESOLVED_ORPHANED_SESSIONS,
): { orphaned: OrphanedSession[]; suppressed: OrphanSuppressionEntry[] } {
  const grouped = groupSessionReferences(refs)
  const orphaned: OrphanedSession[] = []
  const suppressed: OrphanSuppressionEntry[] = []
  for (const [session, { commits, date }] of grouped) {
    if (knownSessionIds.has(session)) continue
    const misfilePath = resolvedMisfilePath(commits, fileChanges)
    if (misfilePath) {
      suppressed.push({ session, commits, date, reason: 'misfile-cleanup', path: misfilePath })
      continue
    }
    const resolvedBy = resolved.get(session)
    if (resolvedBy) suppressed.push({ session, commits, date, reason: 'resolved-annotation', resolvedBy })
    orphaned.push(resolvedBy ? { session, commits, date, resolvedBy } : { session, commits, date })
  }
  // Epoch, not string compare — same mixed-offset hazard groupSessionReferences
  // guards against, one level up: two different sessions' dates can carry
  // different `git %aI` offsets, and a lexicographic compare can misorder them.
  const oldestFirst = (a: { date: string }, b: { date: string }) => Date.parse(a.date) - Date.parse(b.date)
  return { orphaned: orphaned.sort(oldestFirst), suppressed: suppressed.sort(oldestFirst) }
}

const NEGATED_KEYWORD = new RegExp(
  `(?:\\b(?:not|no)\\b|n't)\\s+(?:(?:a|an|the|instance|case|of)\\s+){0,4}${HUMAN_PROMPTED_CLOSURE}`,
  'gi',
)

/** True when any friction `description` carries the keyword un-negated ("so not
 *  KEYWORD" says the case does not qualify). Only descriptions are passed in —
 *  `close-session` mandates the keyword there, and scanning `solution`/summary
 *  text would flag a session that merely *discusses* the regression (e.g. the PR
 *  that introduced the keyword). */
export function hasHumanPromptedClosure(frictionDescriptions: string[]): boolean {
  return frictionDescriptions.some((d) => d.replace(NEGATED_KEYWORD, '').includes(HUMAN_PROMPTED_CLOSURE))
}

/** The sessions that flagged a human-prompted closure, oldest first. */
export function findHumanPromptedClosures(sessions: readonly Session[]): HumanPromptedClosure[] {
  return sessions
    .filter((s) => s.humanPromptedClosure)
    .map((s) => ({ session: s.session, endedAt: s.endedAt }))
    .sort((a, b) => a.endedAt.localeCompare(b.endedAt) || a.session.localeCompare(b.session))
}

/** Sessions whose closure landed at least `minGapHours` after their last work
 *  commit — a manual rescue the orphan check misses because the log now exists.
 *  `refs` supplies each session's work commits (the log-landing commit carries no
 *  `Claude-Session` trailer, so it never counts as work). Largest gap first. */
export function findManuallyRescuedClosures(
  refs: SessionTrailerRef[],
  sessions: readonly Session[],
  minGapHours = RESCUED_GAP_HOURS,
): ManuallyRescuedClosure[] {
  // Compare by parsed epoch, not string: `git %aI` stamps carry the committer's
  // local offset (both `Z` and `+02:00` appear in practice), and a `+02:00`
  // string can sort after a real-time-later `Z` string.
  const latestWork = new Map<string, string>()
  for (const { session, date } of refs) {
    const cur = latestWork.get(session)
    if (!cur || Date.parse(date) > Date.parse(cur)) latestWork.set(session, date)
  }
  const out: ManuallyRescuedClosure[] = []
  for (const s of sessions) {
    const last = latestWork.get(s.session)
    if (!last || !s.endedAt) continue
    const gapHours = (Date.parse(s.endedAt) - Date.parse(last)) / 3_600_000
    if (!Number.isFinite(gapHours) || gapHours < minGapHours) continue
    out.push({ session: s.session, endedAt: s.endedAt, lastWorkCommit: last, gapHours: Math.round(gapHours * 10) / 10 })
  }
  return out.sort((a, b) => b.gapHours - a.gapHours || a.session.localeCompare(b.session))
}

// ── FS IO (thin shell) ────────────────────────────────────────────────────────

/** Every internal session log, current and archived. */
function readSessions(cwd: string, skillNames: ReadonlySet<string>): Session[] {
  return readSessionLogs(cwd, { archived: true }).flatMap(({ file, data }) => toSession(data, file, skillNames) ?? [])
}

/** An archived session is still a valid log, not an orphan. */
function readKnownSessionIds(cwd = root): Set<string> {
  return new Set(readSessionLogs(cwd, { archived: true }).map(({ data }) => String(data.session ?? '')).filter(Boolean))
}

/** Scoped to `origin/main` per CLAUDE.md's git-log guidance, not `--all`. Feeds
 *  `manuallyRescuedClosures` only — see `WORK_COMMIT_SCAN_DAYS` for why the
 *  orphan check no longer reads from here (issue #738). */
export function readSessionTrailers(cwd = root, days = WORK_COMMIT_SCAN_DAYS): SessionTrailerRef[] {
  let raw: string
  try {
    raw = git(['log', 'origin/main', `--since=${days} days ago`, `--pretty=format:${REC}%H${SEP}%aI%n%B`], cwd)
  } catch {
    return []
  }
  return parseSessionTrailers(raw)
}

/** Unwindowed, and along `origin/main`'s first-parent line — see
 *  `CommitFileChange` for why both (issue #738). Scoped to `origin/main`, not
 *  `--all`, per CLAUDE.md's git-log guidance. History this can't see (a shallow
 *  clone) only costs a suppression, so a candidate surfaces as a visible orphan
 *  rather than disappearing — the safe direction for issue #747's lesson. */
export function readCommitFileChanges(cwd = root): CommitFileChange[] {
  let raw: string
  try {
    raw = git(['log', 'origin/main', '--first-parent', '--name-status', `--pretty=format:${REC}%H${SEP}%aI`], cwd)
  } catch {
    return []
  }
  return parseCommitFileChanges(raw)
}

/** Along `origin/main`'s first-parent line, so a change's date is when it
 *  landed, not when its branch commit was authored. Scoped to `origin/main`, not
 *  `--all`, per CLAUDE.md's git-log guidance. */
export function readLandings(cwd = root, since: string): Landing[] {
  let raw: string
  try {
    raw = git(['log', 'origin/main', '--first-parent', `--since=${since}`, '--name-only', `--pretty=format:${REC}%H${SEP}%cI`, '--', SKILLS_DIR, 'scripts'], cwd)
  } catch {
    return []
  }
  return parseLandings(raw)
}

/** Real Skill directory names under `.agents/skills/` — those containing a
 *  SKILL.md. The single read `filterSkillsUsed` cross-checks `skillsUsed`
 *  entries against (issue #545); also backs `readOwnSkills` below so the
 *  directory listing logic isn't duplicated. */
function readSkillNames(cwd = root): Set<string> {
  const dir = join(cwd, SKILLS_DIR)
  const out = new Set<string>()
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    if (existsSync(join(dir, name, 'SKILL.md'))) out.add(name)
  }
  return out
}

/** Our own Skills: on disk and not in the installed Skills' lockfile. */
export function readOwnSkills(cwd: string, skillNames: ReadonlySet<string>): Map<string, OwnSkill> {
  const installed = readLock(cwd)
  return new Map([...skillNames].filter((name) => !installed.has(name)).map((name) =>
    [name, { scripts: scriptsNamedIn(readFileSync(join(cwd, SKILLS_DIR, name, 'SKILL.md'), 'utf8')) }]))
}

function readInventory(cwd = root): Map<string, InventoryEntry> {
  const dir = join(cwd, INVENTORY_DIR)
  const out = new Map<string, InventoryEntry>()
  if (!existsSync(dir)) return out
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.yml'))) {
    const raw = parseYaml(readFileSync(join(dir, f), 'utf8')) as Record<string, unknown>
    if (!raw || typeof raw !== 'object' || !raw.name) continue
    const observations = Array.isArray(raw.observations) ? raw.observations : []
    out.set(String(raw.name), {
      watchFor: Array.isArray(raw.watchFor) ? raw.watchFor.map((w) => String(w).replace(/\s+/g, ' ').trim()) : [],
      observations: observations.map((o: Record<string, unknown>) => ({
        date: String(o.date ?? ''),
        note: String(o.note ?? '').replace(/\s+/g, ' ').trim(),
      })),
    })
  }
  return out
}

/** The names of installed Skills (keys of `skills-lock.json` → `skills`). */
function readLock(cwd = root): Set<string> {
  const file = join(cwd, SKILLS_LOCK)
  if (!existsSync(file)) return new Set()
  const lock = JSON.parse(readFileSync(file, 'utf8')) as { skills?: Record<string, unknown> }
  return new Set(Object.keys(lock.skills ?? {}))
}

/** Every session id a Routine file already holds a cost for. */
function readRecordedRuns(cwd: string): Set<string> {
  const dir = join(cwd, ROUTINES_DIR)
  return new Set(readdirSync(dir).filter((f) => f.endsWith('.yml')).flatMap((f) => {
    const { runs } = parseYaml(readFileSync(join(dir, f), 'utf8')) as { runs?: { session: string }[] }
    return (runs ?? []).map((r) => r.session)
  }))
}

// ── GitHub IO (thin shell) ───────────────────────────────────────────────────
//
// The orphan check's candidate source (issue #738). It sits behind the same
// boundary as the git readers above — everything below returns raw records, and
// every judgement is made by the pure `parseMergedPullRequests`/
// `findOrphanedSessions` pair, so the comparison stays testable with no network.

/** Newest-updated first, stopping at the first page wholly older than `since`:
 *  `updated_at` is never earlier than `merged_at`, so no PR merged in the window
 *  is cut off, and the scan costs a page or two instead of the whole history. */
function readRecentClosedPullRequests(access: Access, since: string): RawPullRequestApiRecord[] {
  const stale = (r: RawPullRequestApiRecord) => (r.updated_at ?? '') < since
  return listAll<RawPullRequestApiRecord>(
    access,
    'pulls',
    { state: 'closed', sort: 'updated', direction: 'desc' },
    { until: (page) => page.every(stale) },
  ).filter((r) => !stale(r))
}

function readRecentIssues(access: Access, since: string): RawIssueBodyRecord[] {
  return listAll<RawIssueBodyRecord>(access, 'issues', { state: 'all', since, sort: 'updated', direction: 'desc' })
}

/** The orphan check's candidate set: the originating session of every pull
 *  request merged, and every issue filed, that was updated since `since`. An
 *  orphan stays on the scorecard only while the audit runs inside that window,
 *  so the audit must run more often than the window is long. Every failure to
 *  reach a source returns `scanned: false` with the reason rather than an empty
 *  set: an empty set is a claim that nothing is orphaned, and this reader is not
 *  entitled to make that claim when it could not look (issue #738). */
export function readOrphanCandidates(since: string, cwd = root): OrphanCandidateScan {
  try {
    const access = resolveAccess(cwd)
    const merged = readRecentClosedPullRequests(access, since).filter((r) => r.merged_at !== null)
    const issues = readRecentIssues(access, since).filter((r) => !r.pull_request)
    const refs = [...parseMergedPullRequests(merged), ...issues.map(issueSessionRef).filter((r): r is SessionTrailerRef => r !== null)]
    return { status: { scanned: true, since, mergedPullRequests: merged.length, issues: issues.length, withSession: refs.length }, refs }
  } catch (err) {
    return { status: { scanned: false, reason: err instanceof Error ? err.message : String(err) }, refs: [] }
  }
}

// ── Command ─────────────────────────────────────────────────────────────────

const daysBefore = (now: number, days: number) => new Date(now - days * 86_400_000).toISOString()

export function scorecard(cwd = root, now = Date.now()): Scorecard {
  const skillNames = readSkillNames(cwd)
  const all = readSessions(cwd, skillNames)
  const weekAgo = daysBefore(now, DEFAULT_WINDOW_DAYS)
  const week = pickWindow(all, weekAgo)
  const { since, unread, costed } = auditWindows(all, weekAgo)
  const started = earliestStart(unread, unread.map((s) => s.session)) ?? since
  const scan = readOrphanCandidates(weekAgo, cwd)
  const orphans = findOrphanedSessions(scan.refs, readKnownSessionIds(cwd), readCommitFileChanges(cwd))
  return {
    since,
    skills: buildSkillRows(readOwnSkills(cwd, skillNames), readInventory(cwd), unread, readLandings(cwd, started)),
    sessions: unread.map(({ session, file, kind, goal, startedAt, endedAt, skillsUsed }) => ({ session, file, kind, goal, startedAt, endedAt, skillsUsed })),
    routineRuns: pickRoutineRuns(costed, readRecordedRuns(cwd)),
    orphanedSessions: orphans.orphaned,
    orphanScan: scan.status,
    orphanSuppressionLog: orphans.suppressed,
    humanPromptedClosures: findHumanPromptedClosures(week),
    manuallyRescuedClosures: findManuallyRescuedClosures(readSessionTrailers(cwd), week),
  }
}

/** The one-Skill query: windowed usage plus live open issues naming the Skill
 *  (GitHub stays the only home for whether an issue is open); a failed fetch is
 *  reported in the output, not thrown. */
export function skillReport(skill: string, since: string, cwd = root) {
  const skillNames = readSkillNames(cwd)
  if (!skillNames.has(skill)) fail(`unknown Skill: ${skill}`)
  if (!Number.isFinite(Date.parse(since))) fail(`--since is not a timestamp: ${since}`)
  let issues: { openIssues: OpenIssue[] } | { openIssuesError: string }
  try {
    issues = { openIssues: issuesNamingSkill(listAll<IssueRecord>(resolveAccess(cwd), 'issues', { state: 'open' }), skill) }
  } catch (err) {
    issues = { openIssuesError: err instanceof Error ? err.message : String(err) }
  }
  return { skill, since, ...issues, ...skillQuery(startedWindow(readSessions(cwd, skillNames), since), skill) }
}

// ── CLI ───────────────────────────────────────────────────────────────────────

function main(): void {
  const argv = process.argv.slice(2)
  if (argv.includes('--adr-reads')) {
    const since = flagValue(argv, '--since')
    const until = flagValue(argv, '--until') ?? new Date().toISOString()
    if (!since || ![since, until].every((t) => Number.isFinite(Date.parse(t)))) fail('--adr-reads needs --since ISO, and --until ISO if given')
    const sessions = startedWindow(readSessions(root, readSkillNames()), since).filter((s) => Date.parse(s.startedAt) < Date.parse(until))
    const report = { since, until, ...adrReadReport(sessions, loadRules(join(root, RULES_DIR))), hints: adrHintReport(sessions) }
    process.stdout.write(JSON.stringify(report, null, 2) + '\n')
    return
  }
  const skill = flagValue(argv, '--skill')
  if (argv.includes('--skill')) {
    const since = flagValue(argv, '--since')
    if (!skill || skill.startsWith('--')) fail('--skill needs a Skill name')
    if (!since) fail('--skill needs --since ISO')
    process.stdout.write(JSON.stringify(skillReport(skill, since)) + '\n')
    return
  }
  if (argv.includes('--doc-reads')) {
    const week = pickWindow(readSessions(root, readSkillNames()), daysBefore(Date.now(), DEFAULT_WINDOW_DAYS))
    process.stdout.write(JSON.stringify(buildDocReadCounts(week), null, 2) + '\n')
    return
  }
  if (argv.length) fail(`unknown arguments: ${argv.join(' ')}`)
  process.stdout.write(JSON.stringify(scorecard(), null, 2) + '\n')
}

runIfMain(import.meta.url, main)
