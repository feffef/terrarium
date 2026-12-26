import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { candidateLabels, horizonStart, ledgerReport, lostOccurrences, moveInLedger, moveOccurrence, pruneEntry, pruneLedger, regressionCheck, routeReport, sharedFrictions, summarizeLedger } from '../../scripts/prune-friction-ledger.ts'
import { LEDGER_DIR } from '../../../../../scripts/session/extract-frictions.ts'
import { OUTPUT_FILE_THRESHOLD } from '../../../../../scripts/lib/cli.ts'

const entry = (...occ: [session: string, date: string][]) => `name: x
# kept comment
cause: >-
  A cause.
status: open
occurrences:
${occ.map(([s, d]) => `  - session: ${s}\n    date: "${d}"\n    severity: nit\n`).join('')}`

describe('horizonStart()', () => {
  it('is 14 days before today', () => {
    expect(horizonStart('2026-10-13')).toBe('2026-09-29')
  })
})

describe('pruneEntry()', () => {
  it('drops occurrences before the horizon and keeps the rest of the file as written', () => {
    const { text, dropped } = pruneEntry(entry(['a', '2026-09-28'], ['b', '2026-09-29']), '2026-09-29')
    expect(dropped).toBe(1)
    expect(text).toBe(entry(['b', '2026-09-29']))
  })
  it('returns the text untouched when nothing is old', () => {
    const text = entry(['a', '2026-10-01'])
    expect(pruneEntry(text, '2026-09-29')).toEqual({ text, dropped: 0 })
  })
  it('returns null when no occurrence is left', () => {
    expect(pruneEntry(entry(['a', '2026-09-01']), '2026-09-29')).toEqual({ text: null, dropped: 1 })
  })
})

describe('pruneLedger()', () => {
  let cwd: string
  afterEach(() => rmSync(cwd, { recursive: true, force: true }))
  it('rewrites pruned entries and deletes emptied ones', () => {
    cwd = mkdtempSync(join(tmpdir(), 'ledger-'))
    const dir = join(cwd, LEDGER_DIR)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'old.yml'), entry(['a', '2026-09-01']))
    writeFileSync(join(dir, 'mixed.yml'), entry(['a', '2026-09-01'], ['b', '2026-10-01']))
    expect(pruneLedger('2026-10-13', cwd)).toEqual([
      'mixed.yml: dropped 1 occurrence(s) before 2026-09-29',
      'old.yml: deleted (no occurrence since 2026-09-29)',
    ])
    expect(existsSync(join(dir, 'old.yml'))).toBe(false)
    expect(readFileSync(join(dir, 'mixed.yml'), 'utf8')).not.toContain('2026-09-01')
  })
})

describe('pruneLedger() entries that outlive the horizon', () => {
  let cwd: string
  let dir: string
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'ledger-'))
    dir = join(cwd, LEDGER_DIR)
    mkdirSync(dir, { recursive: true })
  })
  afterEach(() => rmSync(cwd, { recursive: true, force: true }))

  it.each(['accepted', 'tracked', 'on-trial'])('leaves a %s entry with only old occurrences, and links to it, as they are', (status) => {
    const old = `${entry(['a', '2026-09-01']).replace('status: open', `status: ${status}`)}related:\n  - entry: live\n    rule: r\n`
    const live = `${entry(['b', '2026-10-01'])}related:\n  - entry: old\n    rule: r\n`
    writeFileSync(join(dir, 'old.yml'), old)
    writeFileSync(join(dir, 'live.yml'), live)
    expect(pruneLedger('2026-10-13', cwd)).toEqual([`old.yml: kept (${status}, no occurrence since 2026-09-29)`])
    expect(readFileSync(join(dir, 'old.yml'), 'utf8')).toBe(old)
    expect(readFileSync(join(dir, 'live.yml'), 'utf8')).toBe(live)
  })

  it("names each entry whose own text still points at a deleted one, not a longer name or an occurrence's copied text", () => {
    writeFileSync(join(dir, 'old-entry.yml'), entry(['a', '2026-09-01']))
    writeFileSync(join(dir, 'names-it.yml'), entry(['b', '2026-10-01']).replace('A cause.', 'A cause; see: old-entry.'))
    writeFileSync(join(dir, 'names-it-on-a-new-line.yml'), entry(['b', '2026-10-01']).replace('status: open', 'status: open\nnotes: |-\n  see:\n  old-entry'))
    writeFileSync(join(dir, 'longer.yml'), entry(['b', '2026-10-01']).replace('A cause.', 'A cause; see: old-entry-two.'))
    writeFileSync(join(dir, 'quotes-it.yml'), entry(['b', '2026-10-01']).replace('severity: nit', 'severity: nit\n    description: old-entry was deleted'))
    expect(pruneLedger('2026-10-13', cwd)).toEqual([
      'old-entry.yml: deleted (no occurrence since 2026-09-29)',
      'names-it-on-a-new-line.yml: still names deleted old-entry; reword it',
      'names-it.yml: still names deleted old-entry; reword it',
    ])
  })
})

describe('pruneLedger() related links', () => {
  let cwd: string
  afterEach(() => rmSync(cwd, { recursive: true, force: true }))
  it('removes related items naming a deleted entry, and the key when none are left', () => {
    cwd = mkdtempSync(join(tmpdir(), 'ledger-'))
    const dir = join(cwd, LEDGER_DIR)
    mkdirSync(dir, { recursive: true })
    const rel = (e: string) => `related:\n  - entry: ${e}\n    rule: r\n`
    writeFileSync(join(dir, 'old.yml'), `${entry(['a', '2026-09-01'])}${rel('keep')}`)
    writeFileSync(join(dir, 'keep.yml'), `${entry(['b', '2026-10-01'])}${rel('old')}`)
    pruneLedger('2026-10-13', cwd)
    expect(readFileSync(join(dir, 'keep.yml'), 'utf8')).toBe(entry(['b', '2026-10-01']))
  })
})

describe('summarizeLedger()', () => {
  let cwd: string
  afterEach(() => rmSync(cwd, { recursive: true, force: true }))
  const fixes = (...prs: [pr: number, date: string][]) => `fixes:\n${prs.map(([p, d]) => `  - pr: ${p}\n    date: "${d}"\n    summary: s\n`).join('')}`
  const withFixes = (fixesText: string, ...occ: [string, string][]) => entry(...occ).replace('status: open', `status: open\n${fixesText}`)
  const setup = () => {
    cwd = mkdtempSync(join(tmpdir(), 'ledger-'))
    const dir = join(cwd, LEDGER_DIR)
    mkdirSync(dir, { recursive: true })
    return dir
  }

  it('lists name, state, ref, in-horizon count, max severity and the latest fix', () => {
    const dir = setup()
    writeFileSync(join(dir, 'x.yml'), withFixes(fixes([1, '2026-10-02'], [7, '2026-10-12']), ['a', '2026-09-01'], ['b', '2026-10-01']).replace('status: open', 'ref: "issue #5"\nstatus: open'))
    writeFileSync(join(dir, 'y.yml'), entry(['a', '2026-10-01']))
    expect(summarizeLedger('2026-10-13', cwd)).toEqual([
      'x | fix landed | issue #5 | 1 in horizon | nit | 2 fixes, latest #7 2026-10-12, since: none',
      'x | open | - | 1 in horizon | nit | no fixes',
    ])
  })
  it('ends with the newest note in full, only when the entry has notes', () => {
    const dir = setup()
    const newest = `2026-10-20 design: ${'x'.repeat(90)} dropped: costs more than it saves`
    writeFileSync(join(dir, 'a.yml'), entry(['a', '2026-10-01']).replace('status: open', `status: open\nnotes: |-\n  2026-10-10 design: old dropped: why\n  ${newest}`))
    writeFileSync(join(dir, 'b.yml'), entry(['a', '2026-10-01']))
    const [a, b] = summarizeLedger('2026-10-13', cwd)
    expect(a!.endsWith(` | note: ${newest}`)).toBe(true)
    expect(b).toBe('x | open | - | 1 in horizon | nit | no fixes')
  })
  it('takes the latest fix by date whatever their order, and says "fix" for one', () => {
    const dir = setup()
    writeFileSync(join(dir, 'a.yml'), withFixes(fixes([7, '2026-10-12'], [1, '2026-10-02']), ['a', '2026-10-01']))
    writeFileSync(join(dir, 'b.yml'), withFixes(fixes([7, '2026-10-12']), ['a', '2026-10-01']))
    const [a2, b2] = summarizeLedger('2026-10-13', cwd)
    expect(a2).toContain('2 fixes, latest #7 2026-10-12')
    expect(b2).toContain('1 fix, latest #7 2026-10-12')
  })
  it('derives still recurring with the count, likely fixed after a quiet spell, and fix landed before it', () => {
    const dir = setup()
    writeFileSync(join(dir, 'pad.yml'), entry(['a', '2026-10-20']))
    writeFileSync(join(dir, 'recurring.yml'), withFixes(fixes([1, '2026-10-02']), ['a', '2026-10-01'], ['b', '2026-10-07'], ['c', '2026-10-08']))
    writeFileSync(join(dir, 'refixed.yml'), withFixes(fixes([1, '2026-10-02'], [2, '2026-10-06']), ['a', '2026-10-01'], ['b', '2026-10-05']))
    writeFileSync(join(dir, 'sameday.yml'), withFixes(fixes([1, '2026-10-05']), ['a', '2026-10-01'], ['b', '2026-10-05']))
    writeFileSync(join(dir, 'young.yml'), withFixes(fixes([1, '2026-10-19']), ['a', '2026-10-01']))
    const [, recurring, refixed, sameday, young] = summarizeLedger('2026-10-21', cwd)
    expect(recurring).toContain('| still recurring (2 since #1) |')
    expect(refixed).toContain('| likely fixed |')
    expect(sameday).toContain('| likely fixed |')
    expect(young).toContain('| fix landed |')
  })
  it('ends a fixed entry with its highest severity and its count since the latest fix, "none" when nothing came after', () => {
    const dir = setup()
    const sev = (text: string, ...levels: string[]) => levels.reduce((t, l) => t.replace('severity: nit', `severity: ${l}`), text)
    writeFileSync(join(dir, 'a.yml'), sev(withFixes(fixes([1, '2026-10-02']), ['a', '2026-10-01'], ['b', '2026-10-05'], ['c', '2026-10-06']), 'blocker', 'minor', 'major'))
    writeFileSync(join(dir, 'b.yml'), withFixes(fixes([1, '2026-10-02']), ['a', '2026-10-01']))
    const [a, b] = summarizeLedger('2026-10-13', cwd)
    expect(a).toContain('latest #1 2026-10-02, since: major x1')
    expect(b).toContain('latest #1 2026-10-02, since: none')
    writeFileSync(join(dir, 'a.yml'), sev(withFixes(fixes([1, '2026-10-02']), ['a', '2026-10-01'], ['b', '2026-10-05'], ['c', '2026-10-06'], ['d', '2026-10-07']), 'moderate', 'moderate', 'minor', 'moderate'))
    expect(summarizeLedger('2026-10-13', cwd)[0]).toContain('since: moderate x2')
  })
  it('shows accepted over the derived state', () => {
    const dir = setup()
    writeFileSync(join(dir, 'x.yml'), withFixes(fixes([1, '2026-10-02']), ['a', '2026-10-01'], ['b', '2026-10-05']).replace('status: open', 'status: accepted'))
    expect(summarizeLedger('2026-10-13', cwd)).toEqual(['x | accepted | - | 2 in horizon | nit | 1 fix, latest #1 2026-10-02, since: nit x1'])
  })
})

describe('same-day occurrences and --candidates', () => {
  let cwd: string
  afterEach(() => rmSync(cwd, { recursive: true, force: true }))
  const fixed = (...occ: [string, string][]) => entry(...occ).replace('status: open', 'status: open\nfixes:\n  - pr: 1\n    date: "2026-10-05"\n    summary: s')
  const setup = (files: Record<string, string>, starts: Record<string, string> = {}) => {
    cwd = mkdtempSync(join(tmpdir(), 'ledger-'))
    const dir = join(cwd, LEDGER_DIR)
    mkdirSync(dir, { recursive: true })
    for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text)
    const sessions = join(cwd, 'layers/journal/content/archived/sessions')
    mkdirSync(sessions, { recursive: true })
    for (const [s, t] of Object.entries(starts)) writeFileSync(join(sessions, `${t.slice(0, 10)}-${s}.yml`), `id: ${s}\nstartedAt: ${t}\n`)
  }
  const merges = new Map([[1, '2026-10-05T12:00:00Z']])

  it('counts a same-day occurrence whose session started after the fix merged, and not one before', () => {
    setup(
      { 'after.yml': fixed(['early', '2026-10-01'], ['late', '2026-10-05']), 'before.yml': fixed(['early', '2026-10-01'], ['morning', '2026-10-05']) },
      { late: '2026-10-05T13:00:00Z', morning: '2026-10-05T11:00:00Z' },
    )
    const check = regressionCheck(cwd, merges)
    const [after, before] = summarizeLedger('2026-10-06', cwd, check)
    expect(after).toContain('| still recurring (1 since #1) |')
    expect(before).toContain('| fix landed |')
    expect(check.fallbacks).toEqual([])
  })
  it('falls back to the date and says so when a time is missing', () => {
    setup({ 'x.yml': fixed(['nolog', '2026-10-05']) })
    const check = regressionCheck(cwd, new Map())
    expect(summarizeLedger('2026-10-06', cwd, check)[0]).toContain('| fix landed |')
    expect(check.fallbacks).toEqual(['nolog on #1\'s merge day: compared by date (no merge commit for #1 on origin/main, no session log startedAt)'])
  })
  it('labels each entry never-fixed, regression, open-already or drop', () => {
    setup(
      {
        'a.yml': entry(['s', '2026-10-01']),
        'b.yml': fixed(['late', '2026-10-05']),
        'c.yml': entry(['s', '2026-10-01']).replace('status: open', 'ref: "issue #9"\nstatus: tracked'),
        'd.yml': fixed(['early', '2026-10-01']),
        'e.yml': fixed(['late', '2026-10-05']).replace('status: open', 'status: accepted'),
        'f.yml': fixed(['late', '2026-10-05']).replace('status: open', 'ref: "issue #8 (closed)"\nstatus: open'),
      },
      { late: '2026-10-05T13:00:00Z' },
    )
    expect(candidateLabels('2026-10-06', cwd, regressionCheck(cwd, merges))).toEqual([
      'x | never-fixed | nit | 1 in horizon | -',
      'x | regression of #1 (1 since) | nit | 1 in horizon | -',
      'x | open-already? (ref names #9; check it is open) | nit | 1 in horizon | issue #9',
      'x | drop (fixed by #1, none since) | nit | 1 in horizon | -',
      'x | drop (accepted) | nit | 1 in horizon | -',
      'x | regression of #1 (1 since) | nit | 1 in horizon | issue #8 (closed)',
    ])
  })
  it('counts only in-horizon occurrences since the fix', () => {
    setup({ 'x.yml': fixed(['old', '2026-10-06']) })
    const check = regressionCheck(cwd, merges)
    expect(candidateLabels('2026-10-30', cwd, check)).toEqual(['x | drop (fixed by #1, none since) | - | 0 in horizon | -'])
    expect(summarizeLedger('2026-10-30', cwd, check)).toEqual(['x | fix landed | - | 0 in horizon | - | 1 fix, latest #1 2026-10-05, since: none'])
  })
})

describe('sharedFrictions()', () => {
  it('lists a friction two clusters both hold, by session and description', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'ledger-'))
    const dir = join(cwd, LEDGER_DIR)
    mkdirSync(dir, { recursive: true })
    const occ = (d: string) => `occurrences:\n  - session: s1\n    date: "2026-10-01"\n    severity: nit\n    description: "${d}"\n`
    writeFileSync(join(dir, 'a.yml'), `name: a\n${occ('both guards denied')}`)
    writeFileSync(join(dir, 'b.yml'), `name: b\n${occ('both guards denied')}`)
    writeFileSync(join(dir, 'c.yml'), `name: c\n${occ('something else')}`)
    expect(sharedFrictions(cwd)).toEqual(['a, b: s1 "both guards denied"'])
    rmSync(cwd, { recursive: true, force: true })
  })
})

describe('ledgerReport() and routeReport()', () => {
  let cwd: string
  afterEach(() => rmSync(cwd, { recursive: true, force: true }))
  // Two entries share s1's friction; each has a fix merged the day s1 ran, with no merge time known.
  const setup = (noteLength: number) => {
    cwd = mkdtempSync(join(tmpdir(), 'ledger-'))
    const dir = join(cwd, LEDGER_DIR)
    mkdirSync(dir, { recursive: true })
    for (const n of ['a', 'b']) {
      writeFileSync(join(dir, `${n}.yml`), `name: ${n}\nstatus: open\nnotes: "${'n'.repeat(noteLength)}"\nfixes:\n  - pr: 1\n    date: "2026-10-05"\n    summary: s\noccurrences:\n  - session: s1\n    date: "2026-10-05"\n    severity: nit\n    description: "shared"\n`)
    }
  }
  const report = () => ledgerReport('summary', '2026-10-06', cwd, regressionCheck(cwd, new Map()))
  const trailer = '\nfrictions in two clusters (keep only when the text names both causes):\na, b: s1 "shared"\n'
    + '\nmerge-day occurrences compared by date (check by hand):\n'
    + 's1 on #1\'s merge day: compared by date (no merge commit for #1 on origin/main, no session log startedAt)\n'
    + 's1 on #1\'s merge day: compared by date (no merge commit for #1 on origin/main, no session log startedAt)\n'

  it('prints a report below the threshold to stdout as before', () => {
    setup(1)
    const r = report()
    expect(r.text).toBe('a | fix landed | - | 1 in horizon | nit | 1 fix, latest #1 2026-10-05, since: none | note: n\n'
      + 'b | fix landed | - | 1 in horizon | nit | 1 fix, latest #1 2026-10-05, since: none | note: n\n' + trailer)
    expect(routeReport([], 'summary', r, join(cwd, 'out.txt'))).toBe(r.text)
    expect(existsSync(join(cwd, 'out.txt'))).toBe(false)
  })
  it('writes a report over the threshold, trailing sections included, to a file and prints only a notice', () => {
    setup(OUTPUT_FILE_THRESHOLD / 2)
    const r = report()
    const path = join(cwd, 'out.txt')
    const bytes = Buffer.byteLength(r.text)
    expect(bytes).toBeGreaterThan(OUTPUT_FILE_THRESHOLD)
    expect(routeReport([], 'summary', r, path)).toBe(`prune-friction-ledger --summary: 2 entries, ${bytes} bytes, written to ${path}\n`)
    expect(readFileSync(path, 'utf8')).toBe(r.text)
    expect(r.text.endsWith(trailer)).toBe(true)
  })
  it('writes to --out whatever the size', () => {
    setup(1)
    const r = report()
    const path = join(cwd, 'chosen.txt')
    expect(routeReport(['--out', path], 'candidates', r, join(cwd, 'default.txt'))).toContain(`prune-friction-ledger --candidates: 2 entries, ${Buffer.byteLength(r.text)} bytes, written to ${path}`)
    expect(readFileSync(path, 'utf8')).toBe(r.text)
  })
})

describe('command line', () => {
  const script = fileURLToPath(new URL('../../scripts/prune-friction-ledger.ts', import.meta.url))
  const ledgerDir = join(fileURLToPath(new URL('../../../../../', import.meta.url)), LEDGER_DIR)
  const snapshot = () => readdirSync(ledgerDir).sort().map((f) => [f, readFileSync(join(ledgerDir, f), 'utf8')])
  const cli = (...args: string[]) => spawnSync(process.execPath, ['--import', 'tsx', script, ...args], { encoding: 'utf8' })

  it('rejects an unknown flag and edits nothing', () => {
    const before = snapshot()
    const r = cli('--sumary')
    expect(r.status).not.toBe(0)
    expect(r.stderr).toContain('unknown flag --sumary')
    expect(snapshot()).toEqual(before)
  })
  it('prints usage for --help and -h and edits nothing', () => {
    const before = snapshot()
    for (const flag of ['--help', '-h']) {
      const r = cli(flag)
      expect(r.status).toBe(0)
      expect(r.stdout).toContain('usage: prune-friction-ledger.ts')
    }
    expect(snapshot()).toEqual(before)
  })
  it('still runs a recognised mode', () => {
    const before = snapshot()
    const dir = mkdtempSync(join(tmpdir(), 'prune-cli-'))
    const out = join(dir, 'report.txt')
    const r = cli('--candidates', '--today', '2026-10-06', '--out', out)
    const written = readFileSync(out, 'utf8')
    rmSync(dir, { recursive: true, force: true })
    expect(r.status).toBe(0)
    expect(written).not.toBe('')
    expect(snapshot()).toEqual(before)
  })
})

describe('moveOccurrence()', () => {
  const block = (s: string, d: string) => `  - session: ${s}\n    date: "2026-10-01"\n    severity: nit\n    description: "${d}"\n    solution: "fix"\n`
  const file = (name: string, ...blocks: string[]) => `name: ${name}\n# kept comment\nstatus: open\noccurrences:\n${blocks.join('')}`

  it('moves the session block from one entry to the other', () => {
    const moved = moveOccurrence('s1', file('a', block('s1', 'one'), block('s2', 'two')), file('b', block('s3', 'three')))
    expect(moved).toEqual({ from: file('a', block('s2', 'two')), to: file('b', block('s3', 'three'), block('s1', 'one')) })
  })
  it('writes a block list into an entry ledger-set.ts just created with `occurrences: []`', () => {
    const moved = moveOccurrence('s1', file('a', block('s1', 'one'), block('s2', 'two')), 'name: b\n# kept comment\nstatus: open\noccurrences: []\n')
    expect(moved.to).toBe(file('b', block('s1', 'one')))
  })
  it('reopens an accepted target when the moved occurrence is above its ceiling', () => {
    const major = block('s1', 'one').replace('nit', 'major')
    const accepted = file('b', block('s3', 'three')).replace('status: open', 'status: accepted\nacceptedSeverity: minor')
    const to = moveOccurrence('s1', file('a', major), accepted).to
    expect(to).toContain('status: open\n')
    expect(to).toMatch(/\d{4}-\d\d-\d\d: reopened, a major occurrence is above the accepted minor\./)
  })
  it('refuses when the target already holds the same friction from that session', () => {
    expect(() => moveOccurrence('s1', file('a', block('s1', 'one')), file('b', block('s1', 'one'))))
      .toThrow('duplicate session: the target already holds s1 with the same text')
  })
  it('reports a text conflict instead of dropping either text', () => {
    expect(() => moveOccurrence('s1', file('a', block('s1', 'one')), file('b', block('s1', 'other'))))
      .toThrow('text conflict: the target already holds s1 (one per entry)\n  moving: "one"\n  target: "other"')
  })

  describe('lostOccurrences()', () => {
    it('names each occurrence text present before and missing after', () => {
      const before = [file('a', block('s1', 'one'), block('s2', 'two')), file('b', block('s3', 'three'))]
      const after = [file('a', block('s2', 'two')), file('b', block('s3', 'three'))]
      expect(lostOccurrences(before, after)).toEqual(['s1 "one"'])
    })
    it('is empty when every text survived, even when a file is gone', () => {
      const before = [file('a', block('s1', 'one')), file('b', block('s3', 'three'))]
      expect(lostOccurrences(before, [null, file('b', block('s3', 'three'), block('s1', 'one'))])).toEqual([])
    })
  })

  describe('moveInLedger()', () => {
    let cwd: string
    afterEach(() => rmSync(cwd, { recursive: true, force: true }))
    const setup = (a: string, b: string) => {
      cwd = mkdtempSync(join(tmpdir(), 'ledger-'))
      const dir = join(cwd, LEDGER_DIR)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'a.yml'), a)
      writeFileSync(join(dir, 'b.yml'), b)
      return dir
    }
    it('writes both entries and deletes a source left with no occurrence', () => {
      const dir = setup(file('a', block('s1', 'one')), file('b', block('s3', 'three')))
      expect(moveInLedger('s1', 'a', 'b', cwd)).toEqual(['moved s1 from a to b', 'a.yml: deleted (no occurrence left; carry its fixes and notes over by hand)'])
      expect(existsSync(join(dir, 'a.yml'))).toBe(false)
      expect(readFileSync(join(dir, 'b.yml'), 'utf8')).toBe(file('b', block('s3', 'three'), block('s1', 'one')))
    })
    it('writes nothing on a refusal', () => {
      const dir = setup(file('a', block('s1', 'one')), file('b', block('s1', 'other')))
      expect(() => moveInLedger('s1', 'a', 'b', cwd)).toThrow('text conflict')
      expect(readFileSync(join(dir, 'a.yml'), 'utf8')).toBe(file('a', block('s1', 'one')))
    })
  })
})
