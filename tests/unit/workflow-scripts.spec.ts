// A workflow script is no ES module (top-level `return`), so ESLint skips it
// and this spec checks it instead (#1870).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { root } from '../../shared/expand.ts'
import { REVIEWER_LABEL_RE } from '../../scripts/session/review-proof.ts'

const DIR = join(root, '.claude/workflows')
const GLOBALS = ['agent', 'pipeline', 'parallel', 'phase', 'log', 'args', 'budget', 'workflow']
const AsyncFunction = (async () => {}).constructor as new (...args: string[]) => (...a: unknown[]) => Promise<unknown>

/** Compiles the whole body, then runs only up to `meta`, which becomes a `return`. */
async function workflowMeta(source: string): Promise<{ name?: unknown }> {
  const body = source.replace(/^export const meta\s*=/m, 'return ')
  if (body === source) throw new Error('no `export const meta =` line')
  const stub = () => { throw new Error('a workflow global ran before meta') }
  return new AsyncFunction(...GLOBALS, body)(...GLOBALS.map(() => stub)) as Promise<{ name?: unknown }>
}

describe('workflowMeta()', () => {
  const ok = "export const meta = { name: 'x', description: 'y' }\nconst r = await agent('hi')\nreturn r\n"

  it('reads meta from a valid script without running its body', async () => {
    expect(await workflowMeta(ok)).toEqual({ name: 'x', description: 'y' })
  })

  it('rejects a script that does not compile', async () => {
    await expect(workflowMeta(ok.replace("agent('hi')", "agent('hi'"))).rejects.toThrow(SyntaxError)
  })

  it('rejects a script without meta', async () => {
    await expect(workflowMeta("return await agent('hi')\n")).rejects.toThrow(/meta/)
  })
})

it('every .claude/workflows/*.js compiles, and its meta.name is its basename', async () => {
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.js')) : []
  for (const file of files) {
    expect((await workflowMeta(readFileSync(join(DIR, file), 'utf8'))).name, file).toBe(basename(file, '.js'))
  }
})

describe('clear-backlog-build (#3110)', () => {
  const source = readFileSync(join(DIR, 'clear-backlog-build.js'), 'utf8').replace(/^export const meta/m, 'const meta')
  const built = { status: 'done', worktree: '/wt', commits: ['a'] }
  const review = (kind: string) => ({ findings: [{ kind, title: 't', detail: 'x' }], summary: '' })

  /** Runs the script on one branch; the build returns `build`, and each reviewer its axis's entry of `reviews`. */
  async function run(branch: object, build: unknown = built, reviews: Record<string, unknown> = { Standards: review('nit'), Spec: review('defect') }) {
    const calls: { label: string; prompt: string; model?: string; isolation?: string }[] = []
    const globals: Record<string, unknown> = {
      agent: async (prompt: string, o: { label: string; model?: string; isolation?: string }) => {
        calls.push({ label: o.label, prompt, model: o.model, isolation: o.isolation })
        return o.label.startsWith('build') ? build : reviews[o.label.split(' ')[0]!]
      },
      pipeline: (items: unknown[], ...stages: ((x: unknown, i: unknown) => unknown)[]) =>
        Promise.all(items.map(async (i) => { let x = i; for (const s of stages) x = await s(x, i); return x })),
      parallel: (fns: (() => unknown)[]) => Promise.all(fns.map((f) => f())),
      log: () => {},
      args: { session: 'session_x', dir: '/d', branches: [{ name: 'fix/1-x', issues: [1], brief: 'b', ...branch }] },
    }
    const [r] = await new AsyncFunction(...GLOBALS, source)(...GLOBALS.map((g) => globals[g])) as unknown[]
    return { r, calls }
  }

  it('builds, then returns one fresh review round per axis, labelled so the orchestrator can resume each agent', async () => {
    const { r, calls } = await run({})
    expect(calls.map((c) => c.label)).toEqual(['build fix/1-x', 'Standards fix/1-x r1', 'Spec fix/1-x r1'])
    expect(r).toMatchObject({ status: 'reviewed', round: 1, dir: '/d/fix-1-x', worktree: '/wt', commits: ['a'], reviews: { Standards: review('nit'), Spec: review('defect') } })
  })

  it('tells the build agent to skip gate:scoped until asked, and gives the gate its log and timeout', async () => {
    const { calls } = await run({})
    expect(calls[0]!.prompt).toMatch(/Do not run `pnpm gate:scoped` now/)
    expect(calls[0]!.prompt).toContain('pnpm gate:scoped > /d/fix-1-x/gate.log 2>&1; echo EXIT=$? >> /d/fix-1-x/gate.log` with Bash timeout 600000')
  })

  it('has the builder run a changed e2e spec under one lock for the whole run (#3465)', async () => {
    const { calls } = await run({})
    const p = calls[0]!.prompt
    for (const t of ['flock -w 540 /d/e2e.lock', 'E2E_FRESH_BUILD=1', 'layers/*/tests/e2e/*.spec.ts', '> /d/fix-1-x/e2e.log 2>&1; echo EXIT=$? >> /d/fix-1-x/e2e.log']) expect(p).toContain(t)
  })

  it('has the builder write the branch entry first and add its worktree once it has one (#4003)', async () => {
    const p = (await run({ picks: ['p'], small: true })).calls[0]!.prompt
    expect(p).toContain('Before anything else')
    expect(p).toContain('```json\n{"name":"fix/1-x","issues":[1],"brief":"b","picks":["p"],"small":true}\n```')
    expect(p).toContain('before any stop, add `"worktree": "<its absolute path>"` to /d/fix-1-x/entry.json')
  })

  // SendMessage refuses to resume an isolated workflow agent (#4303).
  it('has the builder make its own worktree, so it can be resumed', async () => {
    const { calls } = await run({})
    expect(calls[0]!.isolation).toBeUndefined()
    const p = calls[0]!.prompt
    for (const args of ['<worktree> fix/1-x', '-b fix/1-x <worktree> origin/main', '<worktree> worktree-fix-1-x', '-b worktree-fix-1-x <worktree> fix/1-x']) expect(p).toContain(`\`git -C <repo> worktree add ${args}\``)
    for (const t of ['<repo>/.claude/worktrees/fix-1-x', 'write repo files only inside your worktree']) expect(p).toContain(t)
  })

  // A builder that asks before its first commit is resumed, so its worktree is still reported.
  it('reviews no branch without commits, and keeps the worktree of a builder that asks before one', async () => {
    const asked = await run({}, { status: 'needs-owner', commits: [], question: 'q?', worktree: '/wt' })
    expect(asked.r).toMatchObject({ status: 'needs-owner', worktree: '/wt' })
    expect(asked.calls[0]!.prompt).toContain('once you have made it, commits or not')
    const empty = await run({}, { status: 'done', commits: [], worktree: '/wt' })
    expect(empty.r).toMatchObject({ status: 'failed', reason: 'no worktree with commits to review' })
    expect(empty.calls).toHaveLength(1)
  })

  it('points the builder and the reviewers at one decisions file in the branch folder', async () => {
    const { calls } = await run({})
    for (const c of calls) expect(c.prompt, c.label).toContain('/d/fix-1-x/decisions.md')
  })

  it('gives the builder the triage rule and its triage file, since the builder decides what to fix', async () => {
    const { calls } = await run({})
    expect(calls[0]!.prompt).toMatch(/fix every defect, spec-mismatch and missing-test; fix a nit only when it is cheap/)
    expect(calls[0]!.prompt).toContain('/d/fix-1-x/triage.md')
    expect(calls[0]!.prompt).toContain('`FIXED <sha before> <sha after> recheck <axes>`')
  })

  it('runs the builder on Sonnet and every reviewer, in any round, on the default model', async () => {
    const models = async (branch: object) => (await run(branch)).calls.map((c) => [c.label, c.model])
    expect(await models({})).toEqual([['build fix/1-x', 'sonnet'], ['Standards fix/1-x r1', undefined], ['Spec fix/1-x r1', undefined]])
    expect(await models({ review: true, round: 3, worktree: '/wt' })).toEqual([['Standards fix/1-x r3', undefined], ['Spec fix/1-x r3', undefined]])
  })

  it('in review-only mode skips the build and reviews the given worktree as the given round', async () => {
    const { r, calls } = await run({ review: true, round: 2, worktree: '/wt/b' })
    expect(calls.map((c) => c.label)).toEqual(['Standards fix/1-x r2', 'Spec fix/1-x r2'])
    expect(calls[0]!.prompt).toContain('/wt/b')
    expect(r).toMatchObject({ status: 'reviewed', round: 2, worktree: '/wt/b' })
  })

  it('gives a small branch one reviewer, Both, that reads the smell baseline and no issue text', async () => {
    const { r, calls } = await run({ small: true }, built, { Both: review('nit') })
    expect(calls.map((c) => c.label)).toEqual(['build fix/1-x', 'Both fix/1-x r1'])
    expect(calls[1]!.prompt).toMatch(/Standards axis[^]*Spec axis/)
    expect(r).toMatchObject({ status: 'reviewed', reviews: { Both: review('nit') } })
  })

  it('has no reviewer read the whole code-review Skill or the issue, and has a later round carry the declined findings', async () => {
    const { calls } = await run({ review: true, round: 2, worktree: '/wt/b' })
    for (const c of calls) {
      expect(c.prompt, c.label).not.toContain('issue_read')
      expect(c.prompt, c.label).toContain('raise a skipped or refused one again only with new evidence')
    }
    expect(calls[0]!.prompt).toContain('headed "### 3. Identify the standards sources"')
    expect(calls[1]!.prompt).not.toContain('code-review/SKILL.md')
  })

  it('tells builder and reviewer that a resume message names the only reply', async () => {
    const { calls } = await run({})
    for (const c of calls) expect(c.prompt, c.label).toContain('that reply is your whole hand-off, and you return nothing structured again')
  })

  it('fails a review-only branch given no round, without running a reviewer', async () => {
    const { r, calls } = await run({ review: true, worktree: '/wt/b' })
    expect(calls).toHaveLength(0)
    expect(r).toMatchObject({ status: 'failed', reason: 'review: true needs round' })
  })

  it('keeps a re-built branch\'s round, so its findings files and the round count carry on', async () => {
    const { r, calls } = await run({ round: 2, worktree: '/wt' })
    expect(calls.map((c) => c.label)).toEqual(['build fix/1-x', 'Standards fix/1-x r2', 'Spec fix/1-x r2'])
    expect(r).toMatchObject({ status: 'reviewed', round: 2 })
  })

  it('passes a needs-owner build through without review', async () => {
    const { r, calls } = await run({}, { status: 'needs-owner', commits: [], question: 'q?' })
    expect(calls).toHaveLength(1)
    expect(r).toMatchObject({ status: 'needs-owner', question: 'q?' })
  })

  it('fails the branch when a reviewer returns nothing', async () => {
    const { r } = await run({}, built, { Standards: review('nit'), Spec: null })
    expect(r).toMatchObject({ status: 'failed', reason: 'round 1: a reviewer returned nothing' })
  })

  describe('reviewedHead, the proof merge-pr.ts reads (#3483)', () => {
    const head = 'a'.repeat(40)
    const at = (sha: string) => ({ ...review('nit'), head: sha })

    it('is the head every reviewer read', async () => {
      const { r } = await run({}, built, { Standards: at(head), Spec: at(head) })
      expect(r).toMatchObject({ reviewedHead: head })
    })

    it('is unset when the reviewers disagree or one returns no full sha', async () => {
      for (const spec of [at('b'.repeat(40)), at('aaaaaaa'), review('nit')]) {
        const { r } = await run({}, built, { Standards: at(head), Spec: spec })
        expect((r as { reviewedHead?: string }).reviewedHead).toBeUndefined()
      }
    })

    it('labels reviewers so review-proof.ts finds their ids, and the builder not', async () => {
      const { calls } = await run({})
      expect(calls.map((c) => REVIEWER_LABEL_RE.test(c.label))).toEqual([false, true, true])
    })
  })
})

describe('clear-backlog-explore', () => {
  const source = readFileSync(join(DIR, 'clear-backlog-explore.js'), 'utf8').replace(/^export const meta/m, 'const meta')
  const background = 'b'.repeat(100)
  const found = (outcome: string, title: string, over: object = {}) => ({
    outcome, title, summary: 's', publicAuthor: false, readyForHuman: false, files: [], relatedTo: [], staleClaims: [], sideFindings: [], writes: [],
    sourcesRead: [{ source: 'f', learned: 'l' }], background, ...over,
  })

  const run = (...results: object[]) => runIssue({}, ...results)

  /** Runs the script on issue 1 (mode 'full' unless `issue` says otherwise); its agent returns each of `results` in turn, the last one repeating. */
  async function runIssue(issue: object, ...results: object[]) {
    const logs: string[] = []
    let calls = 0
    let prompt = ''
    const globals: Record<string, unknown> = {
      agent: async (p: string) => { prompt = p; return results[Math.min(calls++, results.length - 1)] },
      pipeline: (items: unknown[], ...stages: ((x: unknown) => unknown)[]) => Promise.all(items.map(async (i) => { let x = i; for (const s of stages) x = await s(x); return x })),
      parallel: (fns: (() => unknown)[]) => Promise.all(fns.map((f) => f())),
      phase: () => {},
      log: (l: string) => logs.push(l),
      args: { session: 'session_x', issues: [{ number: 1, mode: 'full', ...issue }] },
    }
    const out = await new AsyncFunction(...GLOBALS, source)(...GLOBALS.map((g) => globals[g])) as { results: Record<string, unknown>; missing: number[] }
    return { r: out.results[1] as { outcome: string; question?: { pick: string } }, missing: out.missing, calls, logs, prompt }
  }

  it.each(['build', 'blocked', 'close-done', 'close-duplicate'])('turns a seedling\'s %s result into a grill with a question', async (outcome) => {
    const { r } = await run(found(outcome, 'Seedling: do a thing'))
    expect(r).toMatchObject({ outcome: 'grill', question: { pick: 'yes' } })
  })

  it('keeps a seedling\'s own question, and leaves another issue\'s build alone', async () => {
    const question = { choice: 'c', options: ['x', 'y'], pick: 'x', why: 'w', wouldChange: 'v' }
    expect((await run(found('build', 'seedling: lower case', { question }))).r).toMatchObject({ outcome: 'grill', question })
    expect((await run(found('build', 'Fix the typo'))).r.outcome).toBe('build')
  })

  const approved = { mode: 'ready-recheck' }

  it('lets an approved seedling be built (#4306)', async () => {
    expect((await runIssue(approved, found('build', 'Seedling: do a thing'))).r.outcome).toBe('build')
  })

  it.each(['blocked', 'close-done', 'close-duplicate'])('turns an approved seedling\'s %s result into a grill (#4306)', async (outcome) => {
    expect((await runIssue(approved, found(outcome, 'Seedling: do a thing'))).r.outcome).toBe('grill')
  })

  it.each([
    ['reserved', { reserved: true }, {}],
    ['Public-authored', {}, { publicAuthor: true }],
    ['ready-for-human', {}, { readyForHuman: true }],
  ])('still grills an approved seedling that is %s (#4306)', async (_name, issue, over) => {
    expect((await runIssue({ ...approved, ...issue }, found('build', 'Seedling: do a thing', over))).r.outcome).toBe('grill')
  })

  it.each([
    ['approved', approved, true],
    ['unapproved', {}, false],
    ['approved but reserved', { ...approved, reserved: true }, false],
  ])('tells the agent of an %s issue whether a seedling may be built (#4306)', async (_name, issue, may) => {
    const { prompt } = await runIssue(issue, found('build', 'Fix x'))
    expect(prompt.includes('is owner-approved, so it may return build')).toBe(may)
    expect(prompt.includes('keep ready-for-agent when only a look or a detail is open')).toBe(may)
    expect(prompt.includes('the owner decides every unapproved seedling')).toBe(!('mode' in issue))
  })

  it('logs a pick that is not one of its options', async () => {
    const question = { choice: 'c', options: ['a) x', 'b) y'], pick: 'b', why: 'w', wouldChange: 'v' }
    expect((await run(found('grill', 'Seedling: x', { question }))).logs).toEqual(['#1: pick is not one of its options'])
  })

  const stub = (over: object = {}) => found('grill', 'Fix x', { sourcesRead: [], background: 'x', ...over })

  it.each([
    ['no sources', { background, sourcesRead: [] }],
    ['a placeholder background', { sourcesRead: [{ source: 'f', learned: 'l' }], background: 'x' }],
    ['a grill without a question', {}],
  ])('re-runs a result with %s once, and keeps the retry (#3084)', async (_name, over) => {
    const good = found('grill', 'Fix x', { question: { choice: 'c', options: ['a'], pick: 'a', why: 'w', wouldChange: 'v' } })
    const { r, missing, calls } = await run(found('grill', 'Fix x', over), good)
    expect({ calls, missing, outcome: r.outcome }).toEqual({ calls: 2, missing: [], outcome: 'grill' })
  })

  it('reports an issue whose retry is thin again as missing (#3084)', async () => {
    const { r, missing, calls, logs } = await run(stub())
    expect({ r, calls, missing }).toEqual({ r: undefined, calls: 2, missing: [1] })
    expect(logs).toContain('#1: thin result again')
  })

  it('does not re-run a good result', async () => {
    expect((await run(found('blocked', 'Wait for a date'))).calls).toBe(1)
  })
})
