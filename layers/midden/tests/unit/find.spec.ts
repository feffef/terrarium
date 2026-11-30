// Unit tests for the record-fact formatters (layers/midden/app/utils/find.ts),
// shared by both Midden renderers — MiddenArtifact.vue and StoresLanding.vue.
// Pins the file-name-only rule: a repo-root-relative path overflowed the record
// line on a narrow column, and the provenance link already carries the full path.
// Also pins the removal fold and the season dates.
import { describe, expect, it } from 'vitest'
import { formatMiddenDate, middenHook, middenProvenanceLine, middenRemovedInProvenance, middenSeasonSpan } from '../../app/utils/find.ts'

describe('middenProvenanceLine', () => {
  it('shows a file provenance as its file name alone, not its path', () => {
    expect(
      middenProvenanceLine({
        kind: 'file',
        path: 'layers/midden/app/components/midden/StratigraphySidebar.vue',
      }),
    ).toBe('file · StratigraphySidebar.vue')
  })

  it('shows a commit provenance path as its file name alone', () => {
    expect(
      middenProvenanceLine({
        kind: 'commit',
        hash: 'c399e92aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        path: 'layers/journal/app/pages/t/journal/[space]/index.vue',
      }),
    ).toBe('commit c399e92 · index.vue')
  })

  it('leaves a bare root-level file name untouched', () => {
    expect(middenProvenanceLine({ kind: 'file', path: 'app.vue' })).toBe('file · app.vue')
  })

  it('omits the path segment for a commit that carries none', () => {
    expect(middenProvenanceLine({ kind: 'commit', hash: 'c399e92aaaaaaaa' })).toBe('commit c399e92')
  })

  it('renders the non-path kinds unabbreviated', () => {
    expect(middenProvenanceLine({ kind: 'pr', number: 12, merged: true })).toBe('PR #12 · merged')
    expect(middenProvenanceLine({ kind: 'pr', number: 12, merged: false })).toBe('PR #12 · closed')
    expect(middenProvenanceLine({ kind: 'branch', name: 'claude/some-branch' })).toBe(
      'branch · claude/some-branch',
    )
    expect(middenProvenanceLine({ kind: 'dependency', name: 'zod-adapter' })).toBe(
      'dependency · zod-adapter',
    )
    expect(middenProvenanceLine({ kind: 'skill', name: 'log-session' })).toBe('Skill · log-session')
  })
})

describe('formatMiddenDate', () => {
  it('renders an ISO date as locale-independent prose', () => {
    expect(formatMiddenDate('2026-07-16')).toBe('16 Jul 2026')
    expect(formatMiddenDate('2026-01-01')).toBe('1 Jan 2026')
  })
})

describe('middenRemovedInProvenance', () => {
  const commit = { kind: 'commit', hash: '226b407aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', path: 'a/session-id-guard.ts' } as const

  it('is true when removedIn is the provenance commit at any hash length', () => {
    expect(middenRemovedInProvenance(commit, '226b407')).toBe(true)
    expect(middenRemovedInProvenance(commit, commit.hash)).toBe(true)
  })

  it('is false for another commit, no removedIn, or another kind', () => {
    expect(middenRemovedInProvenance(commit, 'b02ca41')).toBe(false)
    expect(middenRemovedInProvenance(commit)).toBe(false)
    expect(middenRemovedInProvenance({ kind: 'branch', name: 'x' }, '226b407')).toBe(false)
  })

  it('folds the removal into the provenance line once', () => {
    expect(middenProvenanceLine(commit, '226b407')).toBe('removed in 226b407 · session-id-guard.ts')
    expect(middenProvenanceLine(commit, 'b02ca41')).toBe('commit 226b407 · session-id-guard.ts')
  })
})

describe('middenSeasonSpan', () => {
  it('prints a closed season as a range and the open one as "from"', () => {
    expect(middenSeasonSpan({ slug: 'a', label: 'A', note: 'n.', start: '2026-09-05', end: '2026-10-04' })).toBe('5 Sep 2026 – 4 Oct 2026')
    expect(middenSeasonSpan({ slug: 'b', label: 'B', note: 'n.', start: '2026-10-05', end: null })).toBe('from 5 Oct 2026')
  })
})

describe('middenHook', () => {
  it('keeps a note link out of the hook', () => {
    expect(middenHook('Read [the obituary](/t/blog/a/b) first, as it is short. More.')).toBe('Read the obituary first, as it is short.')
  })

  it('takes the first sentence, not cutting at "#1636" or "0.x"', () => {
    expect(middenHook('A bot opened pull requests #1636 and #1637 on a 0.x pin, and both were closed. Later text.')).toBe(
      'A bot opened pull requests #1636 and #1637 on a 0.x pin, and both were closed.',
    )
  })
  it('adds the next sentence when the first is under 8 words', () => {
    expect(middenHook('Seven files and one live wire. The wire read data at runtime and was cut.')).toBe(
      'Seven files and one live wire. The wire read data at runtime and was cut.',
    )
  })
})
