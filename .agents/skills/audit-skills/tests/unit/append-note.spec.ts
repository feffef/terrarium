import { describe, expect, it } from 'vitest'
import { parseDocument } from 'yaml'
import { appendNote, checkNoteLength, fold } from '../../scripts/append-note.ts'

const entry = `name: x
category: platform-operation
importance: supporting
role: >-
  A role.
auditSummary:
  date: "2026-10-01"
  text: >-
    Old summary.
observations:
  - date: "2026-10-01"
    note: >-
      First note, folded
      across lines.
`

const today = '2026-10-24'
const noteOf = (text: string, i: number) => (parseDocument(text).toJS() as { observations: { note: string }[] }).observations[i]!.note

describe('fold', () => {
  it('wraps within 80 columns and never ends a line in a hyphen after an alphanumeric', () => {
    const text = `${'word '.repeat(14)}pre- and post-processing well-known ${'x '.repeat(30)}`
    const lines = fold(text, 6).trimEnd().split('\n')
    expect(lines.every((l) => l.length <= 80 && l.startsWith('      '))).toBe(true)
    expect(lines.some((l) => /[A-Za-z0-9]-$/.test(l))).toBe(false)
    expect(lines.join(' ').replace(/\s+/g, ' ').trim()).toBe(text.trim().replace(/\s+/g, ' '))
  })

  it('keeps a hyphenated word whole at the wrap point', () => {
    const lead = 'a '.repeat(36) // 72 chars of text plus 6 of indent: "well-known" crosses column 80
    const lines = fold(`${lead}well-known end`, 6).trimEnd().split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toBe('      well-known end')
  })

  it('joins a chain of hyphen tokens and refuses text ending in one', () => {
    expect(fold('a- b- c d', 2)).toBe('  a- b- c d\n')
    expect(() => fold('see pre-', 2)).toThrow(/hyphen/)
  })
})

describe('appendNote', () => {
  it('appends an entry and leaves every earlier line byte-identical', () => {
    const out = appendNote(entry, { today, note: 'Second note.' })
    expect(out.startsWith(entry)).toBe(true)
    expect(out.slice(entry.length)).toBe('  - date: "2026-10-24"\n    note: >-\n      Second note.\n')
    expect(noteOf(out, 1)).toBe('Second note.')
  })

  it('replaces auditSummary and role in place and keeps the rest', () => {
    const out = appendNote(entry, { today, note: 'n', summary: 'New summary.', role: 'New role.' })
    expect(out).toBe(`name: x
category: platform-operation
importance: supporting
role: >-
  New role.
auditSummary:
  date: "2026-10-24"
  text: >-
    New summary.
observations:
  - date: "2026-10-01"
    note: >-
      First note, folded
      across lines.
  - date: "2026-10-24"
    note: >-
      n
`)
  })

  it('fills an empty `observations: []`', () => {
    const out = appendNote(entry.replace(/observations:[\s\S]*/, 'observations: []\n'), { today, note: 'n' })
    expect(noteOf(out, 0)).toBe('n')
  })

  it('replaces only the summary or only the role, and throws when the key is absent', () => {
    expect(appendNote(entry, { today, note: 'n', role: 'R.' })).toContain('role: >-\n  R.\nauditSummary:\n  date: "2026-10-01"')
    expect(appendNote(entry, { today, note: 'n', summary: 'S.' })).toContain('role: >-\n  A role.')
    expect(() => appendNote(entry.replace(/role: >-\n {2}A role.\n/, ''), { today, note: 'n', role: 'R.' })).toThrow(/no `role`/)
  })

  it('creates a missing auditSummary', () => {
    const bare = entry.replace(/auditSummary:[\s\S]*(?=observations:)/, '')
    const out = appendNote(bare, { today, note: 'n', summary: 'Costs $& more.' })
    expect(out).toContain('  A role.\nauditSummary:\n  date: "2026-10-24"\n  text: >-\n    Costs $& more.\nobservations:\n')
  })

  it('refuses a result the schema rejects', () => {
    expect(() => appendNote(entry, { today, note: 'see session_01ABC for details' })).toThrow(/schema refuses/)
    expect(() => appendNote(entry, { today: 'soon', note: 'n' })).toThrow(/YYYY-MM-DD/)
  })

  it('refuses wording that restates a Routine schedule', () => {
    expect(() => appendNote(entry, { today, note: 'The Routine runs daily.' })).toThrow(/daily/)
    expect(() => appendNote(entry, { today, note: 'n', role: 'A weekly Routine.' })).toThrow(/weekly/)
  })
})

describe('checkNoteLength', () => {
  it('accepts 300-500 words and rejects outside', () => {
    expect(() => checkNoteLength('w '.repeat(300))).not.toThrow()
    expect(() => checkNoteLength('w '.repeat(299))).toThrow('299 words')
    expect(() => checkNoteLength('w '.repeat(501))).toThrow('501 words')
  })
})
