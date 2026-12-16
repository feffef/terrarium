// Coverage for the open-without-subscribe Stop hook (#2961; rationale in
// `scripts/hooks/pr-subscribe-stop.ts`).
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { runTsx } from '../support/run-script.ts'

const SCRIPT = join(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'scripts/hooks/pr-subscribe-stop.ts')

const tool = (name: string, input: Record<string, unknown> = {}) => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', name, input }] },
})
const open = tool('mcp__github__create_pull_request')
const subscribe = tool('mcp__claude-code-remote__subscribe_pr_activity')

describe('the PR-subscribe Stop hook', () => {
  const run = (stopHookActive: boolean, records: object[] = [open]) => {
    const transcript = join(mkdtempSync(join(tmpdir(), 'pr-subscribe-')), 't.jsonl')
    writeFileSync(transcript, records.map((r) => JSON.stringify(r)).join('\n'))
    return runTsx(SCRIPT, { input: JSON.stringify({ transcript_path: transcript, stop_hook_active: stopHookActive }) })
  }
  it('blocks the stop once when a PR was opened and never subscribed to', () => {
    const out = JSON.parse(run(false))
    expect(out.decision).toBe('block')
    expect(out.reason).toContain('subscribe_pr_activity')
  })
  it('passes once the PR was subscribed to, in either order', () => {
    expect(run(false, [open, subscribe])).toBe('')
    expect(run(false, [subscribe, open])).toBe('')
  })
  it('passes without an opened PR', () => {
    expect(run(false, [tool('Bash', { command: 'ls' })])).toBe('')
  })
  const bash = (command: string) => tool('Bash', { command })
  const gh = 'gh api repos/feffef/terrarium/pulls'
  it.each([`${gh} -X POST -f title=t`, `${gh} --method POST --input body.json`, `${gh} --input body.json`, `${gh} -f title=t -f head=b -f base=main`, `${gh} -F title=t`, `${gh} -XPOST -f title=t`, 'gh api \\\n  repos/feffef/terrarium/pulls \\\n  -f title=t'])(
    'blocks a PR opened through gh api: %s',
    (command) => {
      expect(JSON.parse(run(false, [bash(command)])).decision).toBe('block')
      expect(run(false, [bash(command), subscribe])).toBe('')
    },
  )
  it.each([gh, `${gh}/12`, `${gh}/12/files`, `${gh} --method GET -f state=open`, `${gh} -X GET -F state=open`, 'gh api repos/feffef/terrarium/issues -f title=t'])(
    'passes a gh api call that opens no PR: %s',
    (command) => {
      expect(run(false, [bash(command)])).toBe('')
    },
  )
  it('passes a gh api call chained with a git -f flag', () => {
    expect(run(false, [bash(`${gh}?head=b && git push -f origin b`)])).toBe('')
    expect(run(false, [bash(`${gh}?head=b; git fetch -f`)])).toBe('')
  })
  it('keeps a flag after a lone ampersand in a pulls URL, or after a backslash continuation', () => {
    expect(JSON.parse(run(false, [bash(`gh api "repos/o/r/pulls?x=1&y=2" -f title=t`)])).decision).toBe('block')
    expect(JSON.parse(run(false, [bash('gh api -X POST \\\n  repos/o/r/pulls \\\n  -f title=t')])).decision).toBe('block')
  })
  it('blocks a gh api POST that follows a chained command', () => {
    expect(JSON.parse(run(false, [bash(`git push -f origin b && ${gh} -f title=t`)])).decision).toBe('block')
  })
  describe('pairs an opener with its result', () => {
    const opener = (id: string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'mcp__github__create_pull_request', input: {} }] } })
    const result = (id: string, isError: boolean) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: 'x' }] } })
    it('passes an opener whose call errored', () => {
      expect(run(false, [opener('a'), result('a', true)])).toBe('')
    })
    it('blocks an opener whose call succeeded, or has no result yet', () => {
      expect(JSON.parse(run(false, [opener('a'), result('a', false)])).decision).toBe('block')
      expect(JSON.parse(run(false, [opener('a')])).decision).toBe('block')
    })
    it('pairs a Bash gh api POST with its result too', () => {
      const post = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'g', name: 'Bash', input: { command: `${gh} -f title=t` } }] } }
      expect(run(false, [post, result('g', true)])).toBe('')
      expect(JSON.parse(run(false, [post, result('g', false)])).decision).toBe('block')
    })
    it('blocks when an errored attempt is followed by a successful one', () => {
      expect(JSON.parse(run(false, [opener('a'), result('a', true), opener('b'), result('b', false)])).decision).toBe('block')
    })
  })
  it('passes a re-entered stop', () => {
    expect(run(true)).toBe('')
  })
})
