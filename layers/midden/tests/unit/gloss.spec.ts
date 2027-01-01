// Unit tests for the Midden's first-use gloss matching (layers/midden/app/utils/gloss.ts, issue #1463).
import { describe, expect, it } from 'vitest'
import { middenGlossBody, middenGlossParts, type MiddenGlossKey } from '../../app/utils/gloss.ts'

describe('middenGlossParts', () => {
  it('marks only the first use of each term, keeping the authored text exact', () => {
    const text = 'A Tenant and its Space; another Tenant, and ADR-0008 ruled.'
    const parts = middenGlossParts(text, new Set())
    expect(parts).toEqual([
      'A ', { key: 'tenant', text: 'Tenant' }, ' and its ', { key: 'space', text: 'Space' },
      '; another Tenant, and ', { key: 'adr', text: 'ADR-0008' }, ' ruled.',
    ])
    expect(parts.map((p) => (typeof p === 'string' ? p : p.text)).join('')).toBe(text)
  })

  it('skips terms already seen and records the ones it marks', () => {
    const seen = new Set<MiddenGlossKey>(['tenant'])
    expect(middenGlossParts('Tenants keep isolation.', seen)).toEqual([
      'Tenants keep ', { key: 'isolation', text: 'isolation' }, '.',
    ])
    expect(seen).toEqual(new Set(['tenant', 'isolation']))
  })

  it('glosses drift once, as the whole word only', () => {
    expect(middenGlossParts('The drift gate; more drift, and drifts.', new Set())).toEqual([
      'The ', { key: 'drift', text: 'drift' }, ' ', { key: 'gate', text: 'gate' }, '; more drift, and drifts.',
    ])
  })

  // #4604: a cut code span would show its backticks.
  it('takes the whole code span around a glossed word', () => {
    expect(middenGlossParts('Run `pnpm gate:drift` first.', new Set())).toEqual([
      'Run ', { key: 'gate', text: '`pnpm gate:drift`' }, ' first.',
    ])
  })

  it('leaves code spans without a glossed word in place', () => {
    expect(middenGlossParts('`a` then the Gate `b`, a gate.', new Set())).toEqual([
      '`a` then the Gate `b`, a ', { key: 'gate', text: 'gate' }, '.',
    ])
  })

  it('keeps a possessive on the term, so the definition follows it', () => {
    for (const term of ['Platform\'s', 'Platform’s', 'Tenants\'', 'Tenants’']) {
      const [, hit] = middenGlossParts(`The ${term} own.`, new Set())
      expect(hit).toMatchObject({ text: term })
    }
    expect(middenGlossParts('`sync`\'s end', new Set())[0]).toEqual({ key: 'job', text: '`sync`\'s' })
  })

  // Known limit (see issue-ref.ts): a find note is glossed before its links are
  // parsed, so a term in link text cuts the link in two.
  it('cuts a [link](/path) whose text holds a term', () => {
    expect(middenGlossParts('[the Skill](/x)', new Set())).toEqual(['[the ', { key: 'skill', text: 'Skill' }, '](/x)'])
  })

  it('leaves ordinary lowercase words alone', () => {
    expect(middenGlossParts('a space in the platform', new Set())).toEqual(['a space in the platform'])
  })
})

describe('middenGlossBody', () => {
  it('shares first use across prose and the embedded finds, in document order', () => {
    const body: Parameters<typeof middenGlossBody>[0] = [
      ['p', {}, 'The Tenant held; ', ['code', {}, 'sync'], ' too.'],
      ['midden-artifact', { slug: 'a' }],
      ['p', {}, ['a', { href: '/x' }, 'Space link'], ' then Space.'],
    ]
    const { nodes, notes } = middenGlossBody(body, { a: 'A Tenant in a Space.' })
    expect(nodes).toEqual([
      ['p', {}, 'The ', ['midden-gloss', { term: 'tenant' }, 'Tenant'], ' held; ',
        ['code', {}, ['midden-gloss', { term: 'job' }, 'sync']], ' too.'],
      ['midden-artifact', { slug: 'a' }],
      ['p', {}, ['a', { href: '/x' }, 'Space link'], ' then Space.'],
    ])
    expect(notes.a).toEqual(['A Tenant in a ', { key: 'space', text: 'Space' }, '.'])
  })

  it('links #N in Site prose, but not inside code or a link (issue #2719)', () => {
    const body: Parameters<typeof middenGlossBody>[0] = [
      ['p', {}, 'First.'],
      ['p', {}, 'Closed in #1637. ', ['code', {}, '#5'], ' ', ['a', { href: '/x' }, '#6']],
    ]
    expect(middenGlossBody(body, {}).nodes).toEqual([
      ['p', {}, 'First.'],
      ['p', {}, 'Closed in ',
        ['a', { href: 'https://github.com/feffef/terrarium/issues/1637', target: '_blank', rel: 'noopener noreferrer' }, '#1637'],
        '. ', ['code', {}, '#5'], ' ', ['a', { href: '/x' }, '#6']],
    ])
  })

  it('links [words](/path) in Site prose as a same-tab anchor', () => {
    const body: Parameters<typeof middenGlossBody>[0] = [['p', {}, 'Read [the obituary](/t/blog/a/b) now.']]
    expect(middenGlossBody(body, {}).nodes).toEqual([
      ['p', {}, 'Read ', ['a', { href: '/t/blog/a/b' }, 'the obituary'], ' now.'],
    ])
  })
})
