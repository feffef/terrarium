// Ground truth for a Prune Trial's judging window (ADR-0027). §1 of the
// `prune-trial` Skill requires dating a trial's window from when its prune
// *landed on `main`* — never from `opened:`, which records when the trial
// entry was written and is always earlier. That step was previously freehand
// prose ("run this git log command, read the date"): PR #1061 shows the
// failure mode — it judged the guards.md consolidation trial a day before its
// real landing-plus-three-days window closed, citing a landing commit
// (`d4c08f6`) that does not exist in this repository's history at all. This
// script makes the one fact that matters — the real landing commit and its
// timestamp — a single command's output to quote, not a date to derive by
// hand.
//
// "Landed" means: the NEWEST first-parent `origin/main` `git log -S` match for
// the entry's text, which ships the prune too (SKILL.md §5). First-parent,
// because a merged branch commit's own time predates its arrival on main
// (#1856). That commit set up the entry's current presence. A later edit or a
// same-keyed entry can only make it later, and a later floor is the safe
// direction (a trial is judged only after its window); the oldest match judged too early (issue #1285).
//
// The reported window is a FLOOR, not a deadline: the earliest instant a
// judgment is valid, never a time a judgment is due. `/prune-trial` runs on a
// scheduled Routine, and a Routine's fire time carries no exact-timing
// guarantee — judging a trial some hours (or a day) after its window closes
// is normal and fine; judging it before is the one thing that's wrong. Don't
// read `judgeable from:` below as something to hit precisely.
//
// Each open trial is one file in `.agents/prune-trials/` (issue #3868). Trials
// opened before that lived as entries in `.agents/prune-trials.yml`; both
// places are read while that file exists on origin/main, and the landing
// lookup checks its history first so a migrated trial keeps its original
// landing commit.
//
// Usage:
//   tsx .agents/skills/prune-trial/scripts/find-trial-window.ts
//     every open trial on origin/main
//   tsx .agents/skills/prune-trial/scripts/find-trial-window.ts <problem-substr>
//     just the trial(s) whose problem text contains this
import { fetchOriginMain, git } from '../../../../scripts/lib/git.ts'
import { root, runIfMain } from '../../../../scripts/lib/cli.ts'
import { OLD_LEDGER_PATH, TRIAL_DIR } from '../../../../scripts/gate/validate-prune-trials.ts'
import { parse as parseYaml } from 'yaml'

const WINDOW_MS = 3 * 24 * 60 * 60 * 1000 // the trial window (ADR-0027); this constant is its home
// The Routine that opens a trial also judges it three days later, so a trial
// lands a few minutes after a run starts while the judging run starts at a
// fixed lag: whenever the opening run took longer than that lag, the floor
// fell minutes after the judging run and the verdict slipped a day. Moving the
// schedule cannot fix it (both times move together); a grace can (issue #1677).
const GRACE_MS = 60 * 60 * 1000

// ── Types ───────────────────────────────────────────────────────────────────

export interface Trial {
  problem: string
  opened: string
  [key: string]: unknown
}

export interface LandingCommit {
  hash: string
  isoCommitTime: string // UTC, "...Z"
}

export interface TrialWindow {
  trial: Trial
  /** null when no commit on origin/main ever introduced this exact text — the
   *  trial is not judged: missing evidence never counts as a pass (ADR-0027). */
  landing: LandingCommit | null
  /** The earliest instant this trial may be judged — a floor, not a deadline.
   *  No scheduled Routine fires at a guaranteed exact time, so being judged
   *  any amount of time after this is expected and fine; only *before* it is
   *  the failure this whole script exists to prevent (PR #1061). */
  earliestJudgeableAtUtc: string | null
  judgeableNow: boolean
}

// ── Pure core (unit-tested) ────────────────────────────────────────────────

/** Parses one trial file (a single mapping), or the old ledger's `trials:` list. */
export function parseTrials(yamlText: string): Trial[] {
  const doc = parseYaml(yamlText) as ({ trials?: Trial[] } & Partial<Trial>) | null
  if (doc?.trials) return doc.trials
  return doc?.problem ? [doc as Trial] : []
}

/** `git log -S` matches literal bytes in the file, but YAML's `>` folded
 *  scalar joins every wrapped line with a single space when parsed — so a
 *  parsed `problem` string is *not* a substring of the raw file the moment it
 *  crosses a line wrap, and a `-S` search built from it silently finds
 *  nothing. Each entry's raw first content line (up to its own line break) is
 *  never wrapped, so it always IS a literal substring — use that as the
 *  search key instead. Returned in document order, matched to `parseTrials`'
 *  output by position (both walk the same `problem: >` occurrences); if
 *  that pairing were ever to drift, the failure mode is a `-S` miss, i.e.
 *  "NOT FOUND" — which leaves the trial unjudged: missing evidence
 *  never counts as a pass (ADR-0027). */
export function rawProblemFirstLines(yamlText: string): string[] {
  const lines: string[] = []
  const re = /^[ \t]*(?:-[ \t]*)?problem:[ \t]*>[ \t]*\n[ \t]+(.+)\n/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(yamlText))) lines.push(m[1]!.trimEnd())
  return lines
}

/** True once `now` is at or past the floor (`landing + WINDOW_MS - GRACE_MS`)
 *  — never earlier. There's no matching upper bound to test: arriving late is not a
 *  failure this function needs to detect, since nothing guarantees a
 *  judging Routine runs at any particular time. Exported so the floor
 *  itself (exactly three days from landing, not "the third calendar date")
 *  is independently testable. */
export function isJudgeable(landingIsoUtc: string, now: Date): boolean {
  return now.getTime() >= Date.parse(landingIsoUtc) + WINDOW_MS - GRACE_MS
}

/** The floor from `isJudgeable`, as a timestamp to report — not a deadline a
 *  judging Routine needs to hit. */
export function earliestJudgeableAtUtc(landingIsoUtc: string): string {
  return new Date(Date.parse(landingIsoUtc) + WINDOW_MS - GRACE_MS).toISOString()
}

/** One trial paired with the literal raw-file text `findLandingCommit` will
 *  actually search for (see `rawProblemFirstLines`). */
export interface TrialWithSearchKey {
  trial: Trial
  searchKey: string
}

/** Picks which trials `buildWindows` should report on: every trial when
 *  `filterSubstr` is empty, otherwise only those whose `problem` contains it
 *  — case-sensitive, since `-S` search below is exact-text too. */
export function selectTrials(pairs: TrialWithSearchKey[], filterSubstr: string): TrialWithSearchKey[] {
  if (!filterSubstr) return pairs
  return pairs.filter((p) => p.trial.problem.includes(filterSubstr))
}

// ── Git shell (thin) ────────────────────────────────────────────────────────

const FIELD_SEP = '\x1f'

function newestMatch(problemText: string, cwd: string, extra: string[], path: string): LandingCommit | null {
  const out = git(
    ['log', 'origin/main', '--first-parent', '-1', `--format=%H${FIELD_SEP}%cI`, ...extra, `-S${problemText}`, '--', path],
    cwd,
  ).trim()
  const [hash = '', isoCommitTime = ''] = out.split(FIELD_SEP)
  if (!hash || !isoCommitTime) return null
  return { hash, isoCommitTime: new Date(isoCommitTime).toISOString() }
}

/** The newest first-parent `origin/main` commit that changed how often
 *  `problemText` appears in the trial files (see the header). `null` when none.
 *  The old ledger is searched first and without its deletion: the commit that
 *  moved a trial into its own file must not restart that trial's window. */
export function findLandingCommit(problemText: string, cwd = root): LandingCommit | null {
  return newestMatch(problemText, cwd, ['--diff-filter=AM'], OLD_LEDGER_PATH) ?? newestMatch(problemText, cwd, [], TRIAL_DIR)
}

/** Every open trial on origin/main with its search key: one per file in the
 *  trial folder, plus the entries of the old ledger while it still exists. */
export function readOpenTrials(cwd = root): TrialWithSearchKey[] {
  const paths = git(['ls-tree', '-r', '--name-only', 'origin/main', '--', OLD_LEDGER_PATH, TRIAL_DIR], cwd)
    .split('\n')
    .filter((p) => p.endsWith('.yml'))
  return paths.flatMap((path) => {
    const text = git(['show', `origin/main:${path}`], cwd)
    const keys = rawProblemFirstLines(text)
    return parseTrials(text).map((trial, i) => ({ trial, searchKey: keys[i] ?? trial.problem }))
  })
}

export function buildWindows(pairs: TrialWithSearchKey[], now = new Date(), cwd = root): TrialWindow[] {
  return pairs.map(({ trial, searchKey }) => {
    const landing = findLandingCommit(searchKey, cwd)
    return {
      trial,
      landing,
      earliestJudgeableAtUtc: landing ? earliestJudgeableAtUtc(landing.isoCommitTime) : null,
      judgeableNow: landing ? isJudgeable(landing.isoCommitTime, now) : false,
    }
  })
}

// ── CLI ─────────────────────────────────────────────────────────────────────

function firstLine(text: string): string {
  return text.trim().split('\n')[0]!.slice(0, 72)
}

function formatWindow(w: TrialWindow): string {
  const label = `"${firstLine(w.trial.problem)}…" (opened: ${w.trial.opened})`
  if (!w.landing) {
    return `${label}\n  NOT FOUND on origin/main — do not judge; leave the entry alone.`
  }
  const verdict = w.judgeableNow ? 'JUDGEABLE' : 'not yet judgeable'
  return (
    `${label}\n` +
    `  landed:         ${w.landing.isoCommitTime}  (commit ${w.landing.hash})\n` +
    `  judgeable from: ${w.earliestJudgeableAtUtc}  (a floor — judging later than this is fine)\n` +
    `  ${verdict}`
  )
}

function main(): void {
  const filterSubstr = process.argv.slice(2).join(' ')
  fetchOriginMain(root)
  const selected = selectTrials(readOpenTrials(), filterSubstr)
  if (selected.length === 0) {
    console.log(filterSubstr ? 'No open trial matches that text.' : 'No open trials.')
    return
  }
  for (const w of buildWindows(selected)) console.log(formatWindow(w) + '\n')
}

runIfMain(import.meta.url, main)
