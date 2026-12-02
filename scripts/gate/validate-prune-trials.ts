// Gate check for the trial files in `.agents/prune-trials/` (ADR-0027, issues
// #1222, #3868): one strictly parsed YAML mapping per trial, named
// `<date>-<slug>.yml`. A lenient parse once let two merged entries ship with
// duplicate keys; `yaml`'s `parse()` rejects a duplicate key in any mapping by
// default, so one clean strict parse answers that. The old shared
// `.agents/prune-trials.yml` is gone; a branch that brings it back fails here.
//
// Usage: pnpm validate:content (see package.json). Exits 0 when every file
//   is valid, 1 with the errors otherwise.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { root, runIfMain } from '../lib/cli.ts'

export const TRIAL_DIR = '.agents/prune-trials'
export const OLD_LEDGER_PATH = '.agents/prune-trials.yml'
const FILE_NAME = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*\.yml$/

export interface PruneTrialsValidation {
  ok: boolean
  error?: string
}

/** Checks one trial file's name and text. Pure, so it is testable against a
 *  fixture string. */
export function validatePruneTrialFile(fileName: string, yamlText: string): PruneTrialsValidation {
  if (!FILE_NAME.test(fileName)) return { ok: false, error: `file name must look like 2026-12-01-slug.yml` }
  let doc: unknown
  try {
    doc = parseYaml(yamlText)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) {
    return { ok: false, error: 'must hold one trial as a mapping' }
  }
  const trial = doc as { problem?: unknown; opened?: unknown; trials?: unknown; territory?: Record<string, unknown> }
  if (trial.trials !== undefined) return { ok: false, error: 'a file holds one trial, not a "trials:" list' }
  if (typeof trial.problem !== 'string' || !trial.problem.trim()) return { ok: false, error: '"problem" must be text' }
  if (trial.opened === undefined) return { ok: false, error: '"opened" is missing' }
  // An unquoted `- Reviewed:` list item parses as the mapping `{Reviewed: null}`,
  // not a string (issue #2288).
  for (const key of ['paths', 'keywords']) {
    const list = trial.territory?.[key]
    if (!Array.isArray(list)) return { ok: false, error: `territory.${key} must be a list` }
    const at = list.findIndex((item) => typeof item !== 'string')
    if (at >= 0) return { ok: false, error: `territory.${key} holds a non-string item ${JSON.stringify(list[at])}` }
  }
  return { ok: true }
}

// ── CLI ─────────────────────────────────────────────────────────────────────

/** Every error for the trial folder: its files by name (text), and whether the
 *  old shared ledger has come back. Pure, so the CLI's checks are testable. */
export function validateTrialFolder(files: Record<string, string>, oldLedgerExists: boolean): string[] {
  const errors: string[] = []
  if (oldLedgerExists) {
    errors.push(`${OLD_LEDGER_PATH}: trials live one per file in ${TRIAL_DIR}/; move each entry there`)
  }
  for (const [name, text] of Object.entries(files)) {
    const result = validatePruneTrialFile(name, text)
    if (!result.ok) errors.push(`${TRIAL_DIR}/${name}: ${result.error}`)
  }
  return errors
}

function main(): void {
  const dir = join(root, TRIAL_DIR)
  const files: Record<string, string> = {}
  for (const name of existsSync(dir) ? readdirSync(dir).sort() : []) files[name] = readFileSync(join(dir, name), 'utf8')
  const errors = validateTrialFolder(files, existsSync(join(root, OLD_LEDGER_PATH)))
  for (const error of errors) console.error(`\n${error}`)
  console.log(`\nvalidate-prune-trials: ${errors.length ? 'FAIL' : 'PASS'}`)
  if (errors.length) process.exit(1)
}

runIfMain(import.meta.url, main)
