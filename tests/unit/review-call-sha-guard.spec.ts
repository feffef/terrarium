// Coverage for the review-call sha guard (issue #3580; contract in
// `scripts/hooks/review-call-sha-guard.ts`).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { denyReason, GUARD_MESSAGE, lacksReviewSha } from '../../scripts/hooks/review-call-sha-guard.ts'
import { git } from '../../scripts/lib/git.ts'
import { runTsx } from '../support/run-script.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const SCRIPT = join(root, 'scripts', 'hooks', 'review-call-sha-guard.ts')
const SHA = '0123456789abcdef0123456789abcdef01234567'

const tmp = () => mkdtempSync(join(tmpdir(), 'review-sha-guard-'))
const repo = tmp()
git(['init', '-q'], repo)
git(['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 't'], repo)
const HEAD = git(['rev-parse', 'HEAD'], repo).trim()
const TREE = git(['rev-parse', 'HEAD^{tree}'], repo).trim()
const notARepo = tmp()
afterAll(() => [repo, notARepo].forEach((d) => rmSync(d, { recursive: true, force: true })))

describe('lacksReviewSha()', () => {
  it('DENIES a code-review call with bare origin/main args', () => {
    expect(lacksReviewSha({ skill: 'code-review', args: 'origin/main' })).toBe(true)
    expect(lacksReviewSha({ skill: 'code-review' })).toBe(true)
  })

  it('DENIES a plugin-prefixed code-review call with bare args, as merge-pr counts it', () => {
    expect(lacksReviewSha({ skill: 'x:code-review', args: 'origin/main' })).toBe(true)
  })

  it('ALLOWS the --review-call form, which names the head sha', () => {
    expect(lacksReviewSha({ skill: 'code-review', args: `origin/main (reviewing head ${SHA})` })).toBe(false)
  })

  it('ALLOWS other Skills and calls naming no skill', () => {
    expect(lacksReviewSha({ skill: 'tdd', args: 'origin/main' })).toBe(false)
    expect(lacksReviewSha({})).toBe(false)
    expect(lacksReviewSha(null)).toBe(false)
  })
})

describe('denyReason()', () => {
  const review = (args: string) => ({ skill: 'code-review', args })

  it('DENIES a 40-hex sha that is no commit, naming it and the command', () => {
    // The incident (#4408): a mistyped head beside another sha.
    const reason = denyReason(review(`${HEAD} (reviewing head 92f3df28fdcf2c3bd8b60ef4e7087d8cd5c2bfa0)`), repo)
    expect(reason).toContain('92f3df28fdcf2c3bd8b60ef4e7087d8cd5c2bfa0')
    expect(reason).not.toContain(HEAD)
    expect(reason).toContain('pnpm exec tsx scripts/github/verdict-line.ts --review-call')
  })

  it('DENIES the sha of a tree, which is no commit', () => {
    expect(denyReason(review(TREE), repo)).toContain(TREE)
  })

  it('ALLOWS an existing commit in either case, and a short sha it does not check', () => {
    expect(denyReason(review(`origin/main (reviewing head ${HEAD})`), repo)).toBeNull()
    expect(denyReason(review(HEAD.toUpperCase()), repo)).toBeNull()
    expect(denyReason(review('0123abc'), repo)).toBeNull()
  })

  it('still DENIES args with no sha', () => {
    expect(denyReason(review('origin/main'), repo)).toBe(GUARD_MESSAGE)
  })

  it('ALLOWS when cwd is no repository or git cannot run there', () => {
    expect(denyReason(review(SHA), notARepo)).toBeNull()
    expect(denyReason(review(SHA), join(notARepo, 'missing'))).toBeNull()
  })

  it('ALLOWS another Skill naming an unknown sha', () => {
    expect(denyReason({ skill: 'tdd', args: SHA }, repo)).toBeNull()
  })
})

describe('the deny message', () => {
  it('names the verdict-line command and says to paste its args whole', () => {
    expect(GUARD_MESSAGE).toContain('pnpm exec tsx scripts/github/verdict-line.ts --review-call')
    expect(GUARD_MESSAGE).toMatch(/paste the printed args whole/)
  })
})

describe('the CLI as the PreToolUse hook', () => {
  const run = (args: string): string =>
    runTsx(SCRIPT, {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Skill', cwd: repo, tool_input: { skill: 'code-review', args } }),
    }).trim()

  it('END TO END: denies bare args, stays silent with a sha', () => {
    const deny = JSON.parse(run('origin/main')).hookSpecificOutput
    expect(deny.permissionDecision).toBe('deny')
    expect(deny.permissionDecisionReason).toContain('verdict-line.ts --review-call')
    expect(run(`origin/main (reviewing head ${HEAD})`)).toBe('')
  })

  it("END TO END: denies a sha the payload's cwd does not hold", () => {
    expect(JSON.parse(run(SHA)).hookSpecificOutput.permissionDecisionReason).toContain(SHA)
  })
})
