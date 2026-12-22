// mergePrWhenGreen refuses with `no-close` before any merge call (#4164).
import { afterAll, describe, expect, it, vi } from 'vitest'

const transcript = vi.hoisted(() => ({ text: '' }))
vi.mock('../../scripts/lib/github-client.ts', async (orig) => ({
  ...(await orig<object>()),
  resolveAccess: () => ({ owner: 'o', repo: 'r' }),
  getJson: () => ({
    head: { sha: 'a'.repeat(40), repo: { full_name: 'o/r' } },
    body: '',
    user: { login: 'me' },
    author_association: 'OWNER',
    labels: [],
  }),
  listAll: () => [],
  requestJson: () => {
    throw new Error('merged')
  },
}))
vi.mock('../../scripts/session/commit-trailer.ts', async (orig) => ({
  ...(await orig<object>()),
  findTranscriptPath: () => '/t.jsonl',
  readOrNull: () => transcript.text,
}))
vi.mock('../../scripts/lib/git.ts', () => ({
  git: () => '---\nadr: x\npaths:\n  - "docs/adr/**"\n---\nbody\n',
}))

// The mocked modules stay loaded for the worker's next spec (isolate: false), where
// review-proof.spec.ts then read a fake transcript.
afterAll(() => vi.resetModules())

const opened = JSON.stringify({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', id: 'x', name: 'mcp__github__create_pull_request', input: { title: 't' } }] },
})

describe('mergePrWhenGreen() close-session guard', () => {
  it('returns the no-close verdict, unmerged, when the session opened a PR and has not closed', async () => {
    // The unit project shares modules across files (isolate: false); a fresh
    // import makes the mocks apply even if merge-pr.ts was loaded already.
    vi.resetModules()
    const { mergePrWhenGreen } = await import('../../scripts/github/merge-pr.ts')
    transcript.text = opened
    const r = await mergePrWhenGreen(5, { mergeMethod: 'squash' } as never)
    expect(r).toMatchObject({ verdict: 'no-close', merged: false })
    expect(r.message).toMatch(/close-session/)
  })
})
