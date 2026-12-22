// Pure ranking for the Friction Ledger page (`frictions.vue`). Same rules as
// dashboard.ts: no Vue, relative type imports, distinctive export names.
import type { FrictionClusterDoc, Severity } from '../types/journal'
import { REPO_URL } from '../../../../app/utils/repo'
import { sessionAnchor } from './dashboard'

const SEVERITY_RANK: Record<Severity, number> = { nit: 0, minor: 1, moderate: 2, major: 3, blocker: 4 }

/** The worst of `severities`, or `undefined` for none. */
export function ledgerWorstSeverity(severities: Severity[]): Severity | undefined {
  return severities.reduce<Severity | undefined>((w, s) => (w === undefined || SEVERITY_RANK[s] > SEVERITY_RANK[w] ? s : w), undefined)
}

/** Whether `severity` is worse than `ceiling`: an `accepted` cluster's occurrence above its `acceptedSeverity` breaks the acceptance. */
export function ledgerSeverityExceeds(severity: Severity, ceiling: Severity): boolean {
  return SEVERITY_RANK[severity] > SEVERITY_RANK[ceiling]
}

/** A cluster with merged PRs shows one of these, derived from its `fixes` and
 *  occurrences so nobody has to maintain it; one without, or one `accepted`
 *  (the owner accepts the cause as a cost, issue #2148), shows its stored status. */
export type FixState = 'fix landed' | 'likely fixed' | 'still recurring'
export type LedgerState = FixState | 'open' | 'tracked' | 'on trial' | 'accepted'

/** Occurrences older than this many days are dropped, except from an accepted, tracked or on-trial entry left with no newer one (`prune-friction-ledger.ts`). */
export const LEDGER_HORIZON_DAYS = 14

/** The window the page opens on: the last week, not the whole horizon. */
export const LEDGER_DEFAULT_DAYS = 7

/** The windows a visitor can narrow the page to, in days. */
export const LEDGER_WINDOWS = [2, 3, 5, LEDGER_DEFAULT_DAYS, 10, LEDGER_HORIZON_DAYS] as const

/** The first date of the last `days` dates, `today` included: 2 days is yesterday and today. */
export function ledgerWindowStart(today: string, days: number): string {
  return new Date(Date.parse(`${today}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10)
}

/** One cell per day from `from` to `to`, both included: how many occurrences fell on it
 *  and whether a fix merged that day. Dates are UTC days, like the ledger's own. */
export function ledgerDayStrip(
  occurrenceDates: string[],
  fixDates: string[],
  from: string,
  to: string,
): { date: string; count: number; fix: boolean }[] {
  const days: { date: string; count: number; fix: boolean }[] = []
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10)
    days.push({ date, count: occurrenceDates.filter((d) => d === date).length, fix: fixDates.includes(date) })
  }
  return days
}

/** The newest merged PRs the page lists, in the pill and the list alike. */
export const LEDGER_MAX_PRS = 5

/** Days without a new occurrence after the latest PR before it reads "likely fixed". */
export const LEDGER_QUIET_DAYS = 3

/** Every state a chip can show, in the legend's order. */
export const LEDGER_STATES: LedgerState[] = ['open', 'tracked', 'on trial', 'fix landed', 'likely fixed', 'still recurring', 'accepted']

// A merge is an attempt: the states say what happened after it, not that it worked.
// The legend passes only a state, so `since` and the severity are optional.
export function ledgerStateHint(e: { state: LedgerState; since?: number; acceptedSeverity?: string }): string {
  if (e.state === 'open') return 'No fix merged and none in progress'
  if (e.state === 'tracked') return 'An issue or fix is in progress; nothing merged yet'
  if (e.state === 'on trial') return 'A Prune Trial is testing whether the cut text mattered'
  if (e.state === 'still recurring') return `${e.since === undefined ? 'Occurrences' : `${e.since} occurrence(s)`} dated after the latest merged PR`
  if (e.state === 'likely fixed') return `Merged PR(s) and no occurrence for ${LEDGER_QUIET_DAYS}+ days`
  if (e.state === 'fix landed') return `Merged PR(s), no occurrence yet, under ${LEDGER_QUIET_DAYS} days old`
  return `The owner accepts this cost up to ${e.acceptedSeverity ?? 'a chosen severity'}; occurrences are still counted, and one above it reopens the cluster`
}

/** The fix state of a cluster with merged PRs, or `undefined` without any or
 *  when `status` is `accepted`, which overrides it.
 *  `since` counts occurrences dated after the latest PR; "now" is `asOf`, the
 *  newest occurrence date in the ledger, so the result needs no clock. A date
 *  has day precision: an occurrence on the PR's own day does not count. */
export function ledgerFixState(
  status: string | undefined,
  fixes: { date: string }[],
  occurrenceDates: string[],
  asOf: string,
): { state: FixState; since: number } | undefined {
  const latest = fixes.map((f) => f.date).sort().at(-1)
  if (!latest || status === 'accepted') return undefined
  const since = occurrenceDates.filter((d) => d > latest).length
  if (since) return { state: 'still recurring', since }
  const quietDays = (Date.parse(asOf) - Date.parse(latest)) / 86_400_000
  return { state: quietDays >= LEDGER_QUIET_DAYS ? 'likely fixed' : 'fix landed', since: 0 }
}

export interface LedgerOccurrence {
  date: string
  severity: Severity
  to: string
  goal?: string
  /** What the session's agent logged and proposed. */
  description: string
  solution: string
}

export interface LedgerEntry {
  name: string
  summary: string
  cause: string
  state: LedgerState
  /** Occurrences dated after the latest PR; only a "still recurring" state has any. */
  since: number
  ref?: string
  /** The worst severity the owner accepted; set only when `state` is `accepted`. */
  acceptedSeverity?: Severity
  notes?: string
  /** Newest first. */
  fixes: { pr: number; url: string; date: string; summary: string }[]
  /** Every merged-PR date, not just the newest `LEDGER_MAX_PRS` that `fixes` lists. */
  fixDates: string[]
  worst: Severity
  worstCount: number
  count: number
  occurrences: LedgerOccurrence[]
}


/** The severity levels the `severe` list covers: the highest that exist and the next. */
const SEVERE_LEVELS = 2

/** Every cluster exactly once, in the list where it ranks higher. `severe`
 *  ranks the clusters whose worst severity is one of the two highest that exist
 *  (by worst severity, then how often it hit that, then total); `frequent`
 *  ranks all clusters by total. A tie goes to `severe`. `ownSessions` holds this Space's session ids; an occurrence
 *  missing from it links to `otherSpace`, where archiving moved it. `goals`
 *  maps session ids to their goal line. Occurrences dated before `from` are left
 *  out, and a cluster left with none is dropped; its fix state still reads every
 *  occurrence, since a fix merged before the window explains why it went quiet. */
export function ledgerPanels(
  clusters: FrictionClusterDoc[],
  space: string,
  ownSessions: Set<string>,
  otherSpace: string,
  goals: Record<string, string> = {},
  from = '',
): { severe: LedgerEntry[]; frequent: LedgerEntry[] } {
  const asOf = clusters.flatMap((c) => c.occurrences.map((o) => o.date)).sort().at(-1) ?? ''
  const entries = clusters.map((c): LedgerEntry => {
    const inWindow = c.occurrences.filter((o) => o.date >= from)
    const worst = ledgerWorstSeverity(inWindow.map((o) => o.severity)) ?? 'nit'
    const occurrences = inWindow
      .map((o) => ({
        date: o.date,
        severity: o.severity,
        goal: goals[o.session],
        description: o.description,
        solution: o.solution,
        to: `/t/journal/${ownSessions.has(o.session) ? space : otherSpace}#${sessionAnchor(o.session)}`,
      }))
      .sort((a, b) => b.date.localeCompare(a.date))
    const fixes = [...(c.fixes ?? [])]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((f) => ({ ...f, url: `${REPO_URL}/pull/${f.pr}` }))
    const derived = ledgerFixState(c.status, fixes, c.occurrences.map((o) => o.date), asOf)
    return {
      name: c.name,
      summary: c.summary,
      cause: c.cause,
      ...(derived ? { state: derived.state, since: derived.since } : { state: c.status.replace('-', ' ') as LedgerState, since: 0 }),
      ref: c.ref,
      acceptedSeverity: c.acceptedSeverity,
      notes: c.notes,
      fixes: fixes.slice(0, LEDGER_MAX_PRS),
      fixDates: fixes.map((f) => f.date),
      worst,
      worstCount: inWindow.filter((o) => o.severity === worst).length,
      count: inWindow.length,
      occurrences,
    }
  }).filter((e) => e.count)
  const bySeverity = (a: LedgerEntry, b: LedgerEntry) =>
    SEVERITY_RANK[b.worst] - SEVERITY_RANK[a.worst] || b.worstCount - a.worstCount || b.count - a.count || a.name.localeCompare(b.name)
  const byCount = (a: LedgerEntry, b: LedgerEntry) =>
    b.count - a.count || SEVERITY_RANK[b.worst] - SEVERITY_RANK[a.worst] || a.name.localeCompare(b.name)
  const topLevels = [...new Set(entries.map((e) => SEVERITY_RANK[e.worst]))].sort((a, b) => b - a).slice(0, SEVERE_LEVELS)
  const bySevere = entries.filter((e) => topLevels.includes(SEVERITY_RANK[e.worst])).sort(bySeverity)
  const byFrequency = [...entries].sort(byCount)
  const severeRank = new Map(bySevere.map((e, i) => [e.name, i]))
  const frequentRank = new Map(byFrequency.map((e, i) => [e.name, i]))
  const isSevere = (e: LedgerEntry) => (severeRank.get(e.name) ?? Infinity) <= frequentRank.get(e.name)!
  return { severe: bySevere.filter(isSevere), frequent: byFrequency.filter((e) => !isSevere(e)) }
}
