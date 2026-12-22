// Unit tests for the context script's pure core (issue #3767): what the pages
// section of a visit's context file lists for a focus. The FS shell is
// exercised by running the script.
import { describe, expect, it } from 'vitest'
import { contextPages } from '../../scripts/context.ts'

describe('contextPages()', () => {
  it('prints / and each Tenant\'s first Space for the homepage', () => {
    const tenants = { atlas: 'pool', glassbox: 'guide' }
    expect(contextPages('homepage', { spaces: {}, routes: [], tenants })).toEqual([
      '/',
      '/t/atlas/pool',
      '/t/glassbox/guide',
    ])
  })

  it('prints each Space, then its pages with NN. prefixes and .md dropped', () => {
    const lines = contextPages('atlas', {
      spaces: { pool: ['index.md', 'otter.md'], floor: ['fauna/10.moth.md'] },
      routes: [],
    })
    expect(lines).toEqual([
      '/t/atlas/pool',
      '/t/atlas/pool/otter',
      '/t/atlas/floor',
      '/t/atlas/floor/fauna/moth',
    ])
  })

  it('prints a Space root once even when index.md and a route both give it', () => {
    const lines = contextPages('midden', {
      spaces: { trench: ['index.md', 'the-buried.md'] },
      routes: ['[space]/index.vue'],
    })
    expect(lines.filter((l) => l === '/t/midden/trench')).toHaveLength(1)
  })

  it('prints no folder root for a folder without index.md', () => {
    const lines = contextPages('journal', {
      spaces: { current: ['index.md', 'digests/2026-11-01.md'] },
      routes: [],
    })
    expect(lines).toContain('/t/journal/current/digests/2026-11-01')
    expect(lines.map((l) => l.replace(/ .*/, ''))).not.toContain('/t/journal/current/digests')
  })

  it('leaves out the glassbox drafts Space', () => {
    const lines = contextPages('glassbox', {
      spaces: { guide: ['index.md'], drafts: ['index.md', 'x.md'] },
      routes: [],
    })
    expect(lines.filter((l) => !l.startsWith('note:'))).toEqual(['/t/glassbox/guide'])
  })

  it('adds one URL per layer route pattern, marking pages that only list others', () => {
    const lines = contextPages('tinkerfund', {
      spaces: { prod: ['index.md'], qa: ['index.md'] },
      routes: [
        'index.vue',
        '[space]/index.vue',
        '[space]/[...slug].vue',
        '[space]/discover.vue',
        '[space]/category/[category].vue',
        '[space]/gallery/[section].vue',
        '[space]/inventors/index.vue',
        '[space]/inventors/[inventor].vue',
      ],
    })
    expect(lines).toEqual(expect.arrayContaining([
      '/t/tinkerfund',
      '/t/tinkerfund/prod/discover',
      '/t/tinkerfund/prod/category/<category>',
      '/t/tinkerfund/qa/gallery/<section>',
      '/t/tinkerfund/prod/inventors (listing-only)',
      '/t/tinkerfund/prod/inventors/<inventor>',
    ]))
    expect(lines.some((l) => l.includes('slug'))).toBe(false)
  })

  it('prints per-focus notes on their own lines, never on a URL line', () => {
    const lines = contextPages('blog', { spaces: { karen: ['index.md'] }, routes: [] })
    const notes = lines.filter((l) => l.startsWith('note:'))
    expect(notes.join('\n')).toContain('?view=threads')
    expect(lines.filter((l) => l.startsWith('/')).every((l) => !l.includes('view='))).toBe(true)
  })

  it('marks the journal skills index listing-only', () => {
    const lines = contextPages('journal', {
      spaces: { current: ['index.md'] },
      routes: ['[space]/skills/index.vue', '[space]/skills/[name].vue'],
    })
    expect(lines).toContain('/t/journal/current/skills (listing-only)')
    expect(lines).toContain('/t/journal/current/skills/<name>')
  })

  it('does not mark a real page with a dynamic child as listing-only', () => {
    const lines = contextPages('tinkerfund', {
      spaces: { prod: ['index.md'] },
      routes: ['[space]/account/index.vue', '[space]/account/pledges/[ref].vue'],
    })
    expect(lines).toContain('/t/tinkerfund/prod/account')
    expect(lines).toContain('/t/tinkerfund/prod/account/pledges/<ref>')
  })

  it('collapses a folder past 10 pages into one count line', () => {
    const files = Array.from({ length: 12 }, (_, i) => `digests/d${String(i).padStart(2, '0')}.md`)
    const lines = contextPages('journal', { spaces: { archived: files }, routes: [] })
    expect(lines.filter((l) => l.startsWith('/t/journal/archived/digests/d'))).toHaveLength(10)
    expect(lines).toContain('/t/journal/archived/digests/… (+2 more pages)')
  })

  it('lists a dated folder newest first, so the ten kept are the newest', () => {
    const days = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']
    const files = days.map((d) => `digests/2026-11-${d}.md`)
    const lines = contextPages('journal', { spaces: { archived: files }, routes: [] })
    expect(lines.filter((l) => l.startsWith('/t/journal/archived/digests/2026'))).toEqual(
      ['12', '11', '10', '09', '08', '07', '06', '05', '04', '03'].map(
        (d) => `/t/journal/archived/digests/2026-11-${d}`,
      ),
    )
  })

  it('keeps the order of a folder that is not dated', () => {
    const lines = contextPages('atlas', {
      spaces: { pool: ['fauna/20.b.md', 'fauna/10.a.md', 'fauna/index.md'] },
      routes: [],
    })
    expect(lines).toEqual([
      '/t/atlas/pool',
      '/t/atlas/pool/fauna/a',
      '/t/atlas/pool/fauna/b',
      '/t/atlas/pool/fauna',
    ])
  })
})
