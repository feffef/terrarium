// Unit tests for `validatePruneTrialFile()` (issues #1222, #3868): the strict
// per-file check for `.agents/prune-trials/`. Exercised against fixture
// strings, never the repo's own trial files.
import { describe, expect, it } from 'vitest'
import { validatePruneTrialFile, validateTrialFolder } from '../../scripts/gate/validate-prune-trials.ts'

const NAME = '2026-08-23-pkill.yml'
const TRIAL = `problem: >
  A wall of prose about pkill teardown.
territory:
  paths:
    - CLAUDE.md
  keywords:
    - "pkill"
opened: 2026-08-23
proven: true
check: >
  how you'd tell.
`

// The corruption shape from issue #1222: two trials merged into one mapping
// repeat every key.
const CORRUPTED = `${TRIAL}${TRIAL}`

const withTerritory = (territory: string) => `problem: >\n  Wall of prose.\n${territory}opened: 2026-08-23\n`

describe('validateTrialFolder()', () => {
  it('passes a folder of clean files', () => {
    expect(validateTrialFolder({ [NAME]: TRIAL }, false)).toEqual([])
  })

  it('fails when the old shared ledger reappears', () => {
    const [error] = validateTrialFolder({ [NAME]: TRIAL }, true)
    expect(error).toContain('.agents/prune-trials.yml')
  })

  it('names the bad file in the folder', () => {
    const errors = validateTrialFolder({ [NAME]: TRIAL, 'bad.yml': TRIAL }, false)
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('.agents/prune-trials/bad.yml')
  })
})

describe('validatePruneTrialFile()', () => {
  it('accepts a clean trial file', () => {
    expect(validatePruneTrialFile(NAME, TRIAL)).toEqual({ ok: true })
  })

  it('accepts a trial file with several waivers (ADR-0027)', () => {
    const items = ['"#1, abc1234, 2026-08-24, a"', '"#2, def5678, 2026-08-25, b"']
    const waived = `${TRIAL}waived:\n${items.map(i => `  - ${i}`).join('\n')}\n`
    expect(validatePruneTrialFile(NAME, waived)).toEqual({ ok: true })
  })

  it('rejects a merged, duplicate-keyed trial', () => {
    const result = validatePruneTrialFile(NAME, CORRUPTED)
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/[Dd]uplicate|unique/)
  })

  it('rejects text that is not valid YAML at all', () => {
    const result = validatePruneTrialFile(NAME, 'problem: >\n  broken indentation\n- [')
    expect(result.ok).toBe(false)
    expect(result.error).toBeTruthy()
  })

  it('rejects a file name without a date and slug', () => {
    for (const name of ['pkill.yml', '2026-8-23-pkill.yml', '2026-08-23-Pkill.yml', '2026-08-23-pkill.yaml']) {
      expect(validatePruneTrialFile(name, TRIAL).ok, name).toBe(false)
    }
  })

  it('rejects the old shared ledger shape', () => {
    expect(validatePruneTrialFile(NAME, `trials:\n  - problem: >\n      x\n`).ok).toBe(false)
    expect(validatePruneTrialFile(NAME, '- problem: x\n').ok).toBe(false)
  })

  it('rejects a trial with no problem or no opened date', () => {
    expect(validatePruneTrialFile(NAME, TRIAL.replace(/problem: >\n.*\n/, '')).error).toContain('problem')
    expect(validatePruneTrialFile(NAME, TRIAL.replace('opened: 2026-08-23\n', '')).error).toContain('opened')
  })

  describe('territory shape', () => {
    it('rejects an unquoted trailing-colon keyword, naming the item', () => {
      const result = validatePruneTrialFile(
        NAME,
        withTerritory('territory:\n  paths:\n    - CLAUDE.md\n  keywords:\n    - Reviewed:\n'),
      )
      expect(result.ok).toBe(false)
      expect(result.error).toContain('{"Reviewed":null}')
    })

    it('rejects a trial with no territory', () => {
      const result = validatePruneTrialFile(NAME, withTerritory(''))
      expect(result.ok).toBe(false)
      expect(result.error).toContain('territory.paths')
    })

    it('rejects a territory with no paths', () => {
      const result = validatePruneTrialFile(NAME, withTerritory('territory:\n  keywords:\n    - a\n'))
      expect(result.error).toContain('territory.paths')
    })

    it('rejects a territory with no keywords', () => {
      const result = validatePruneTrialFile(NAME, withTerritory('territory:\n  paths:\n    - a\n'))
      expect(result.error).toContain('territory.keywords')
    })
  })
})
