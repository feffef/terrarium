// Unit tests for the guest-build pre-filter's pure core: the Public/Trusted
// screen (ADR-0020's `authorAssociation` split), the PR-record filter, and
// the "already has an open or merged closing PR" timeline check.
import { describe, expect, it } from 'vitest'
import {
  hasOpenOrMergedClosingPr,
  isPublicAuthor,
  toGuestReadyIssue,
  type RawReadyIssueApiRecord,
  type RawTimelineEventRecord,
} from '../../scripts/poll-guest-tickets.ts'

describe('isPublicAuthor()', () => {
  it('is true for every ADR-0020 Public association', () => {
    for (const assoc of ['CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', 'FIRST_TIMER', 'MANNEQUIN', 'NONE']) {
      expect(isPublicAuthor(assoc)).toBe(true)
    }
  })
  it('is false for every ADR-0020 Trusted association', () => {
    for (const assoc of ['OWNER', 'MEMBER', 'COLLABORATOR']) {
      expect(isPublicAuthor(assoc)).toBe(false)
    }
  })
})

describe('toGuestReadyIssue()', () => {
  const base: RawReadyIssueApiRecord = {
    number: 600,
    title: 'Add a widget &amp; a gadget',
    labels: ['ready-for-agent'],
    updated_at: '2026-07-17T00:00:00Z',
    author_association: 'NONE',
    html_url: 'https://github.com/feffef/terrarium/issues/600',
  }

  it('maps a Public-authored issue, decoding the title', () => {
    expect(toGuestReadyIssue(base)).toEqual({
      number: 600,
      title: 'Add a widget & a gadget',
      authorAssociation: 'NONE',
      htmlUrl: 'https://github.com/feffef/terrarium/issues/600',
    })
  })
  it('returns null for an OWNER-authored issue (Trusted, not a guest)', () => {
    expect(toGuestReadyIssue({ ...base, author_association: 'OWNER' })).toBeNull()
  })
  it('returns null for a COLLABORATOR-authored issue (Trusted, not a guest)', () => {
    expect(toGuestReadyIssue({ ...base, author_association: 'COLLABORATOR' })).toBeNull()
  })
  it('returns null for a record that is actually a pull request', () => {
    expect(
      toGuestReadyIssue({
        ...base,
        pull_request: { url: 'https://api.github.com/repos/feffef/terrarium/pulls/600' },
      }),
    ).toBeNull()
  })
})

describe('hasOpenOrMergedClosingPr()', () => {
  const xref = (body: string | null, state: string, mergedAt: string | null = null): RawTimelineEventRecord => ({
    event: 'cross-referenced',
    source: { issue: { pull_request: { merged_at: mergedAt }, state, body } },
  })
  const skips = (...events: RawTimelineEventRecord[]) => hasOpenOrMergedClosingPr(events, 600)
  const MERGED = '2026-07-17T01:00:00Z'

  it('is true for an open PR that closes the issue', () => {
    expect(skips({ event: 'labeled' }, xref('Closes #600', 'open'))).toBe(true)
  })
  it('is true for a merged PR that closes the issue', () => {
    expect(skips(xref('Closes #600', 'closed', MERGED))).toBe(true)
  })
  it('is false for an open or merged PR that only mentions the issue', () => {
    expect(skips(xref('Follow-up to #600', 'open'), xref('See #600', 'closed', MERGED))).toBe(false)
  })
  it('is false for a closing keyword naming another issue', () => {
    expect(skips(xref('Closes #6000. Unlike #600.', 'open'))).toBe(false)
  })
  it('is false for a closed, unmerged PR (abandoned)', () => {
    expect(skips(xref('Closes #600', 'closed'))).toBe(false)
  })
  it('is false for a PR with a null body', () => {
    expect(skips(xref(null, 'open'))).toBe(false)
  })
  it('is false for a source that is not a pull request', () => {
    expect(skips({ event: 'cross-referenced', source: { issue: { state: 'open', body: 'Closes #600' } } })).toBe(false)
  })
  it('is false for an empty event list', () => {
    expect(skips()).toBe(false)
  })
})
