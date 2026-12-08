// The `qa` Space's fixtures (issue #3957): the e2e tests rely on each case below.
// The Ledger page pins its "today" to the newest occurrence, so no date here ages.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { frictionClusterSchema, skillSchema } from '../../tenant.config'
import { ledgerFixState } from '../../app/utils/ledger'

const qa = join(import.meta.dirname, '../../content/qa')
const read = (dir: string) => readdirSync(join(qa, dir)).map((f) => parse(readFileSync(join(qa, dir, f), 'utf8')))

describe('journal qa fixtures', () => {
  const clusters = read('frictions').map((c) => frictionClusterSchema.parse(c))
  const skills = read('skills').map((s) => skillSchema.parse(s))

  it('holds only frictions and skills, so the Catalog sees nothing of it', () => {
    expect(readdirSync(qa).sort()).toEqual(['frictions', 'skills'])
  })

  it('has a cluster with a merged PR and an occurrence after it', () => {
    const fixed = clusters.find((c) => c.fixes.length)!
    const state = ledgerFixState(fixed.status, fixed.fixes, fixed.occurrences.map((o) => o.date), '2026-01-14')
    expect(state?.state).toBe('still recurring')
  })

  it('has an accepted cluster with no occurrence above its severity', () => {
    const accepted = clusters.find((c) => c.status === 'accepted')!
    expect(accepted.acceptedSeverity).toBe('minor')
    expect(accepted.occurrences.map((o) => o.severity)).toEqual(['nit'])
  })

  it('lists related clusters that exist and list it back', () => {
    for (const c of clusters) {
      for (const r of c.related) {
        expect(clusters.find((o) => o.name === r.entry)?.related.some((b) => b.entry === c.name)).toBe(true)
      }
    }
  })

  it('counts a session once across the fixtures', () => {
    const ids = clusters.flatMap((c) => c.occurrences.map((o) => o.session))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('has a Skill with an unbreakable token and one with inline code in a note', () => {
    const notes = skills.flatMap((s) => s.observations.map((o) => o.note))
    expect(notes.some((n) => /\S{150}/.test(n))).toBe(true)
    expect(notes.some((n) => /`[^`]+`/.test(n))).toBe(true)
  })
})
