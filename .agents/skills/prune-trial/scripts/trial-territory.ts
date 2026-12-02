// Says which open Prune Trial covers a file or word (ADR-0027), so a session
// edits no text an open trial owns. Reads every trial under .agents/prune-trials/ from
// origin/main so a stale branch does not hide a newly merged trial.
//   tsx .agents/skills/prune-trial/scripts/trial-territory.ts <path-or-word>...
import { runIfMain } from '../../../../scripts/lib/cli.ts'
import { readOpenTrials, type Trial } from './find-trial-window.ts'

export interface Hit {
  problem: string
  entry: string
  opened: string
}

export function matchTerritory(trials: Trial[], input: string): Hit[] {
  const hits: Hit[] = []
  const word = input.toLowerCase()
  input = input.replace(/^\.\//, '')
  for (const t of trials) {
    const territory = (t.territory ?? {}) as { paths?: string[]; keywords?: string[] }
    const found =
      (territory.paths ?? []).find((entry) => {
        const path = entry.split(':')[0]!.trim()
        return input === path || input.startsWith(path.replace(/\/?$/, '/'))
      }) ?? (territory.keywords ?? []).find((k) => word.includes(k.toLowerCase()))
    if (found) hits.push({ problem: t.problem, entry: found, opened: t.opened })
  }
  return hits
}

/** Every open trial on origin/main. The parsed folded problem is one long
 *  string; the search key (raw first line) is the short label. */
export function loadTrials(cwd?: string): Trial[] {
  return readOpenTrials(cwd).map(({ trial, searchKey }) => ({ ...trial, problem: searchKey }))
}

function main(): void {
  const trials = loadTrials()
  for (const input of process.argv.slice(2)) {
    const hits = matchTerritory(trials, input)
    console.log(hits.length ? `${input}:` : `${input}: none`)
    for (const h of hits) console.log(`  ${h.problem}\n  covers: ${h.entry} (opened ${h.opened})`)
  }
}

runIfMain(import.meta.url, main)
