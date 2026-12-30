// Unit tests for the Atlas layer's pure logic (layers/atlas/app/utils/atlas.ts).
// The correctness-sensitive parts are the food-web reverse-edge derivation (both
// directions from one authored fact, #71) and the wrap-past-midnight rhythm math
// (#73) — a bug in either is invisible in a screenshot, so it's pinned here.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import {
  specimenActiveAt,
  rarityMeta,
  relationLabel,
  relationsFor,
  rhythmCells,
  signatureVars,
  specimenByCommonName,
  type Edge,
} from '../../app/utils/atlas.ts'

describe('relationLabel()', () => {
  it('reads forward from the actor and reverse from the acted-upon', () => {
    expect(relationLabel('preys-on', 'out')).toBe('preys on')
    expect(relationLabel('preys-on', 'in')).toBe('preyed on by')
    expect(relationLabel('fears', 'in')).toBe('feared by')
    expect(relationLabel('pollinates', 'in')).toBe('pollinated by')
    expect(relationLabel('mimics', 'in')).toBe('mimicked by')
    expect(relationLabel('shelters', 'in')).toBe('sheltered by')
  })
})

describe('relationsFor()', () => {
  const edges: Edge[] = [
    { from: 'lumina-fabulae', to: 'mycora-susurrans', kind: 'pollinates', note: 'tends it at dusk' },
    { from: 'aranea-patiens', to: 'lumina-fabulae', kind: 'preys-on', note: 'the light goes out' },
  ]

  it('surfaces a specimen as the actor with the forward label', () => {
    const rels = relationsFor('lumina-fabulae', edges)
    const pollinate = rels.find((r) => r.other === 'mycora-susurrans')
    expect(pollinate).toMatchObject({ dir: 'out', label: 'pollinates', note: 'tends it at dusk' })
  })

  it('surfaces the same specimen as the acted-upon with the reverse label — one fact, both sides', () => {
    const rels = relationsFor('lumina-fabulae', edges)
    const preyed = rels.find((r) => r.other === 'aranea-patiens')
    expect(preyed).toMatchObject({ dir: 'in', label: 'preyed on by' })
  })

  it('returns nothing for a specimen no edge names', () => {
    expect(relationsFor('folium-mendax', edges)).toEqual([])
  })

  it('is deterministically ordered (by label, then counterpart)', () => {
    const a = relationsFor('lumina-fabulae', edges).map((r) => r.label)
    const b = relationsFor('lumina-fabulae', [...edges].reverse()).map((r) => r.label)
    expect(a).toEqual(b)
  })
})

describe('specimenActiveAt() / rhythmCells()', () => {
  it('matches a simple daytime band', () => {
    expect(specimenActiveAt(10, [[8, 17]])).toBe(true)
    expect(specimenActiveAt(17, [[8, 17]])).toBe(false) // end is exclusive
    expect(specimenActiveAt(7, [[8, 17]])).toBe(false)
  })

  it('handles a band that wraps past midnight', () => {
    const bands: [number, number][] = [[20, 4]]
    expect(specimenActiveAt(22, bands)).toBe(true)
    expect(specimenActiveAt(2, bands)).toBe(true)
    expect(specimenActiveAt(12, bands)).toBe(false)
  })

  it('renders 24 cells and counts an ever-waking creature as always on', () => {
    const cells = rhythmCells([[0, 24]])
    expect(cells).toHaveLength(24)
    expect(cells.every(Boolean)).toBe(true)
  })
})

describe('rarityMeta()', () => {
  it('grades the ladder and gives mythic its lone star', () => {
    expect(rarityMeta('abundant').dots).toBe(5)
    expect(rarityMeta('rare').dots).toBe(2)
    expect(rarityMeta('mythic').mark).toBe('✦')
    expect(rarityMeta('mythic').gloss).toBe('reported, and never confirmed')
  })
  it('falls back to common for an unknown grade', () => {
    expect(rarityMeta(undefined).grade).toBe('common')
  })
})

describe('signatureVars()', () => {
  it('maps up to three colours to --sig-1..3', () => {
    const vars = signatureVars([
      { name: 'a', hex: '#111111' },
      { name: 'b', hex: '#222222' },
      { name: 'c', hex: '#333333' },
      { name: 'd', hex: '#444444' },
    ])
    expect(vars).toEqual({ '--sig-1': '#111111', '--sig-1-keep': '55%', '--sig-2': '#222222', '--sig-3': '#333333' })
  })
  it('is empty for no signature', () => {
    expect(signatureVars(undefined)).toEqual({})
  })
})

describe('specimenByCommonName()', () => {
  const canopy = [
    { path: '/lumina-fabulae', title: 'Lumina fabulae', commonName: 'the lantern moth' },
    { path: '/aranea-patiens', title: 'Aranea patiens', commonName: 'the patient weaver' },
    { path: '/quiet-one', title: 'Unnamed one', description: 'the quiet one' },
  ]

  it('matches the common name minus "the", hyphenated', () => {
    expect(specimenByCommonName('lantern-moth', canopy)).toEqual({
      slug: 'lumina-fabulae',
      binomial: 'Lumina fabulae',
      commonName: 'the lantern moth',
    })
  })

  it('finds nothing for a binomial slug or a word that is not a last word', () => {
    expect(specimenByCommonName('lumina-fabulae', canopy)).toBeNull()
    expect(specimenByCommonName('patient', canopy)).toBeNull()
  })

  it('matches the last word of one Specimen\'s common name', () => {
    expect(specimenByCommonName('weaver', canopy)).toEqual({
      slug: 'aranea-patiens',
      binomial: 'Aranea patiens',
      commonName: 'the patient weaver',
    })
  })

  it('prefers a full common-name match over a last word', () => {
    const docs = [
      { path: '/a', title: 'A a', commonName: 'the moth' },
      { path: '/b', title: 'B b', commonName: 'the lantern moth' },
    ]
    expect(specimenByCommonName('moth', docs)?.slug).toBe('a')
  })

  it('finds nothing when two Specimens share the last word', () => {
    const docs = [
      { path: '/a', title: 'A a', commonName: 'the lantern moth' },
      { path: '/b', title: 'B b', commonName: 'the dusk moth' },
    ]
    expect(specimenByCommonName('moth', docs)).toBeNull()
  })

  it('does not split a hyphenated name', () => {
    const docs = [{ path: '/a', title: 'A a', commonName: 'the weaver-ant' }]
    expect(specimenByCommonName('ant', docs)).toBeNull()
    expect(specimenByCommonName('weaver', docs)).toBeNull()
    expect(specimenByCommonName('weaver-ant', docs)?.slug).toBe('a')
  })

  it('does not fall back to the description', () => {
    expect(specimenByCommonName('quiet-one', canopy)).toBeNull()
  })

  it('finds nothing in a Biome with no common names', () => {
    expect(specimenByCommonName('lantern-moth', [{ path: '/x', title: 'X' }])).toBeNull()
  })

  it('finds nothing when two Specimens match', () => {
    const twins = [
      { path: '/a', title: 'A a', commonName: 'the lantern moth' },
      { path: '/b', title: 'B b', commonName: 'The Lantern  Moth' },
    ]
    expect(specimenByCommonName('lantern-moth', twins)).toBeNull()
  })
})

// The homepage card shows a specimen's description in place of its common name (#3972).
describe('specimen descriptions', () => {
  const content = join(import.meta.dirname, '../../content')
  const specimens = readdirSync(content, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.md') && !f.endsWith('index.md'))
    .map((f) => ({ f, ...parse(readFileSync(join(content, f), 'utf8').split('---')[1]!) }))

  it('open with the common name and continue', () => {
    expect(specimens.length).toBeGreaterThan(0)
    const bad = specimens.filter(
      (s) => !s.description?.startsWith(s.commonName) || s.description.length <= s.commonName.length,
    )
    expect(bad.map((s) => s.f)).toEqual([])
  })
})
