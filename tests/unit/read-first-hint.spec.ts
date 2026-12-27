// Coverage for the read-first hint (issue #1754; contract in
// `scripts/hooks/read-first-hint.ts`).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CLOSE_SESSION_HINT, LATE_READ_NOTE, MERGE_CLOSE_SESSION_HINT, READ_FIRST, triggeredDocs } from '../../scripts/hooks/read-first-hint.ts'
import { runTsx } from '../support/run-script.ts'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const GIT = 'docs/agents/git-conventions.md'
const GH = 'docs/agents/github-integration.md'
const bashDocs = (command: string) => triggeredDocs('Bash', command).map((r) => r.doc)

describe('the registry', () => {
  it('names docs that exist, under a trigger its source states', () => {
    for (const r of READ_FIRST) {
      const source = readFileSync(join(repo, r.source), 'utf8').replace(/\*\*/g, '').replace(/\s+/g, ' ')
      expect(existsSync(join(repo, r.doc)), r.doc).toBe(true)
      expect(source, r.doc).toContain(r.doc)
      expect(source, r.trigger).toContain(r.trigger)
    }
  })
})

describe('triggeredDocs()', () => {
  it('matches git beyond status/diff, and gh, only as a command word', () => {
    const cases: [string, string[]][] = [
      ['git log -1', [GIT]],
      ['git status', []],
      ['git diff HEAD~1', []],
      ['git rev-parse HEAD', []],
      ['git branch --show-current', []],
      ['git branch --list', []],
      ['git branch -D x', [GIT]],
      ['git branch feature', [GIT]],
      ['git branch', []],
      ['git branch -a', []],
      ['git -C /x branch -D x', [GIT]],
      ['git branch --list -D x', [GIT]],
      ['git', []],
      ['git -C /x status', []],
      ['git -C /x log', [GIT]],
      ['git --no-pager -c a=b show HEAD', []],
      ['git ls-tree -r HEAD', []],
      ['git cat-file -p HEAD:a', []],
      ['git grep foo', []],
      ['git -C /x ls-files', []],
      ['cd x && git fetch origin main', [GIT]],
      ['git status | cat; git commit -F m', [GIT]],
      ['ls\ngit push', [GIT]],
      ['FOO=1 timeout 60 git rebase main', [GIT]],
      ['/usr/bin/git blame a', [GIT]],
      ['echo "git log"', []],
      ["grep -n 'git push' a && echo gh", []],
      ["cat > f <<'EOF'\ngit log\ngh pr list\nEOF\nwc -l f", []],
      ['ghost run; ./gh-helper; git-lfs ls; npx digit log', []],
      ['gh api repos/x/y', [GH]],
      ['git status && gh pr view 1', [GH]],
      ['git push && gh pr create', [GIT, GH]],
    ]
    for (const [command, docs] of cases) expect(bashDocs(command), command).toEqual(docs)
  })

  it('matches a screenshot script run directly or through tsx, not preview stop', () => {
    const UI = 'docs/agents/verifying-ui-changes.md'
    const cases: [string, string[]][] = [
      ['scripts/ui/preview.ts shot /x', [UI]],
      ['pnpm exec tsx scripts/ui/preview.ts shot --width 390 /x', [UI]],
      ['scripts/ui/preview.ts review / /tmp/out', [UI]],
      ['node_modules/.bin/tsx scripts/ui/screenshot.ts /x', [UI]],
      ['scripts/ui/preview.ts stop 123', []],
      ['cat scripts/ui/preview.ts', []],
    ]
    for (const [command, docs] of cases) expect(bashDocs(command), command).toEqual(docs)
  })

  it('adds the issue-tracker and triage-labels docs for issue writes only', () => {
    const TRACKER = 'docs/agents/issue-tracker.md'
    const LABELS = 'docs/agents/triage-labels.md'
    const writes = [GH, TRACKER, LABELS]
    expect(triggeredDocs('mcp__github__issue_write', undefined).map((r) => r.doc)).toEqual(writes)
    const cases: [string, string[]][] = [
      ['gh issue edit 1 --add-label x', writes],
      ['gh issue create -t x', writes],
      ['gh issue close 1', writes],
      ['gh issue reopen 1', writes],
      ['gh issue view 1', [GH]],
      ['gh issue list', [GH]],
      ['gh issue', [GH]],
    ]
    for (const [command, docs] of cases) expect(bashDocs(command), command).toEqual(docs)
  })

  it('matches every mcp__github__ tool and no other tool', () => {
    expect(triggeredDocs('mcp__github__issue_read', undefined).map((r) => r.doc)).toEqual([GH])
    expect(triggeredDocs('Read', 'git log')).toEqual([])
    expect(triggeredDocs('Bash', undefined)).toEqual([])
  })
})

describe('the hook entry (sh pre-filter → tsx)', () => {
  const run = (payload: unknown) =>
    spawnSync('sh', ['scripts/hooks/read-first-hint.sh'], {
      cwd: repo,
      input: typeof payload === 'string' ? payload : JSON.stringify(payload),
      encoding: 'utf8',
    })
  const dir = mkdtempSync(join(tmpdir(), 'read-first-'))
  const transcript = (name: string, records: unknown[]) => {
    const path = join(dir, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, records.map((r) => JSON.stringify(r)).join('\n') + '\n')
    return path
  }
  const empty = transcript('empty.jsonl', [{ type: 'user', cwd: repo, message: { content: 'hi' } }])
  const call = (command: string, extra: object = {}) => ({
    hook_event_name: 'PostToolUse', tool_name: 'Bash', cwd: repo, transcript_path: empty, tool_input: { command }, ...extra,
  })
  const context = (r: { stdout: string }) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext as string : '')
  const toolUse = (id: string, name: string, input: object) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } })
  const toolResult = (id: string, content: string) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content }] } })

  it('points to the doc on PostToolUse and PostToolUseFailure, without a rule header', () => {
    for (const event of ['PostToolUse', 'PostToolUseFailure']) {
      const r = run(call('cd x && git fetch origin main', { hook_event_name: event }))
      expect(r.status).toBe(0)
      expect(JSON.parse(r.stdout).hookSpecificOutput.hookEventName).toBe(event)
      expect(context(r)).toContain(GIT)
      expect(context(r)).not.toContain('Contents of .claude/rules/')
    }
    expect(context(run(call('x', { tool_name: 'mcp__github__get_me', tool_input: {} })))).toContain(GH)
  })

  it('ends a pointer hint with the late-read note exactly once, and not the close-session hint alone', () => {
    const count = (s: string) => s.split(LATE_READ_NOTE).length - 1
    for (const command of ['git log', 'git log && gh api x']) {
      const hint = context(run(call(command)))
      expect(count(hint), command).toBe(1)
      expect(hint.endsWith(LATE_READ_NOTE), command).toBe(true)
    }
    const ghRead = transcript('note-gh-read.jsonl', [toolUse('r', 'Read', { file_path: `${repo}/${GH}` })])
    const pr = run(call('x', { tool_name: 'mcp__github__create_pull_request', tool_input: {}, transcript_path: ghRead }))
    expect(context(pr)).toBe(CLOSE_SESSION_HINT)
  })

  it('skips tsx and writes nothing for a command with no git or gh word', () => {
    // The pre-filter reads the first `command` key; JSON.parse keeps the last.
    const probe = `{"tool_name":"Bash","cwd":${JSON.stringify(repo)},"transcript_path":${JSON.stringify(empty)},"tool_input":{"command":"ls -la","command":"git log"}}`
    expect(run(probe)).toMatchObject({ status: 0, stdout: '' })
  })

  it('stays silent once the transcript shows the doc read, shell-read or already pointed to', () => {
    const doc = readFileSync(join(repo, GIT), 'utf8')
    const read = transcript('read.jsonl', [toolUse('r', 'Read', { file_path: `/elsewhere/${GIT}` })])
    const shell = transcript('shell.jsonl', [toolUse('b', 'Bash', { command: `cat ${GIT}` }), toolResult('b', doc)])
    const first = context(run(call('git log')))
    const pointed = transcript('pointed.jsonl', [{ type: 'attachment', attachment: { type: 'hook_additional_context', content: [first] } }])
    for (const t of [read, shell, pointed]) expect(run(call('git log', { transcript_path: t })).stdout, t).toBe('')
    // Seeing one doc does not silence the other.
    expect(context(run(call('git log && gh api x', { transcript_path: pointed })))).toContain(GH)
  })

  it('points to the triage docs on an issue write, and stays silent once they are read', () => {
    const docs = ['docs/agents/issue-tracker.md', 'docs/agents/triage-labels.md']
    const write = { tool_name: 'mcp__github__issue_write', tool_input: {} }
    const hint = context(run(call('x', write)))
    for (const d of docs) expect(hint).toContain(d)
    const read = transcript('triage-read.jsonl', [GH, ...docs].map((d, i) => toolUse(`t${i}`, 'Read', { file_path: `${repo}/${d}` })))
    expect(run(call('x', { ...write, transcript_path: read })).stdout).toBe('')
  })

  it("dedupes a subagent against its own transcript, and points when that is missing", () => {
    const parent = transcript('p.jsonl', [toolUse('r', 'Read', { file_path: `${repo}/${GIT}` })])
    transcript('p/subagents/agent-a1.jsonl', [toolUse('r', 'Read', { file_path: `${repo}/${GIT}` })])
    transcript('p/subagents/agent-a2.jsonl', [{ type: 'user', message: { content: 'go' } }])
    const sub = (agent_id: string) => run(call('git log', { transcript_path: parent, agent_id }))
    expect(sub('a1').stdout).toBe('')
    expect(context(sub('a2'))).toContain(GIT)
    expect(context(sub('missing'))).toContain(GIT)
  })

  it('dedupes a workflow agent nested under subagents/workflows/<runId>/ against its own transcript', () => {
    const parent = transcript('pw.jsonl', [{ type: 'user', message: { content: 'go' } }])
    transcript('pw/subagents/workflows/run1/agent-w1.jsonl', [toolUse('r', 'Read', { file_path: `${repo}/${GIT}` })])
    const nested = (agent_id: string) => run(call('git log', { transcript_path: parent, agent_id }))
    expect(nested('w1').stdout).toBe('')
    expect(context(nested('w2'))).toContain(GIT)
  })

  it('fails open: malformed payload or missing main transcript adds nothing', () => {
    expect(run('{"tool_input":{"command":"git log"')).toMatchObject({ status: 0, stdout: '' })
    expect(run(call('git log', { transcript_path: join(dir, 'nope.jsonl') }))).toMatchObject({ status: 0, stdout: '' })
  })

  it('says to invoke close-session after a main-session PR create, unless the transcript shows it invoked after that PR', () => {
    const pr = (extra: object = {}) => context(run(call('x', { tool_name: 'mcp__github__create_pull_request', tool_input: {}, ...extra })))
    expect(pr()).toContain(CLOSE_SESSION_HINT)
    // Not tied to a doc pointer being due.
    const ghRead = transcript('gh-read.jsonl', [toolUse('r', 'Read', { file_path: `${repo}/${GH}` })])
    expect(pr({ transcript_path: ghRead })).toBe(CLOSE_SESSION_HINT)
    transcript('pr/subagents/agent-s1.jsonl', [{ type: 'user', message: { content: 'go' } }])
    expect(pr({ transcript_path: join(dir, 'pr.jsonl'), agent_id: 's1' })).not.toContain(CLOSE_SESSION_HINT)
    expect(pr({ hook_event_name: 'PostToolUseFailure' })).not.toContain(CLOSE_SESSION_HINT)
    const prUse = (id: string) => toolUse(id, 'mcp__github__create_pull_request', {})
    const skill = toolUse('s', 'Skill', { skill: 'close-session' })
    const slash = { type: 'user', message: { content: '<command-name>/close-session</command-name>' } }
    // Invoked after the latest PR (here, in parallel with it): no hint.
    for (const [name, close] of [['skill.jsonl', skill], ['slash.jsonl', slash]] as const) {
      const t = transcript(name, [prUse('p1'), close])
      expect(pr({ transcript_path: t }), t).not.toContain(CLOSE_SESSION_HINT)
    }
    // Invoked only before the latest PR: the new PR needs it again.
    const earlier = transcript('earlier.jsonl', [prUse('p1'), toolResult('p1', 'ok'), skill, prUse('p2')])
    expect(pr({ transcript_path: earlier })).toContain(CLOSE_SESSION_HINT)
    expect(context(run(call('x', { tool_name: 'mcp__github__get_me', tool_input: {} })))).not.toContain(CLOSE_SESSION_HINT)
  })

  it('says to invoke close-session after a main-session `gh api` PR create, unless invoked after it', () => {
    const post = 'gh api -X POST repos/o/r/pulls -f title=t -f head=h -f base=main'
    const fields = 'gh api repos/o/r/pulls -f title=t -f head=h -f base=main'
    const hint = (command: string, extra: object = {}) => context(run(call(command, extra)))
    for (const command of [post, fields]) expect(hint(command), command).toContain(CLOSE_SESSION_HINT)
    for (const command of ['gh api repos/o/r/pulls', 'gh api -X POST repos/o/r/pulls/1/comments -f body=b']) {
      expect(hint(command), command).not.toContain(CLOSE_SESSION_HINT)
    }
    transcript('g/subagents/agent-s1.jsonl', [{ type: 'user', message: { content: 'go' } }])
    expect(hint(post, { transcript_path: join(dir, 'g.jsonl'), agent_id: 's1' })).not.toContain(CLOSE_SESSION_HINT)
    expect(hint(post, { hook_event_name: 'PostToolUseFailure' })).not.toContain(CLOSE_SESSION_HINT)
    const prUse = (id: string) => toolUse(id, 'Bash', { command: post })
    const skill = toolUse('s', 'Skill', { skill: 'close-session' })
    expect(hint(post, { transcript_path: transcript('g-after.jsonl', [prUse('p1'), skill]) })).not.toContain(CLOSE_SESSION_HINT)
    const earlier = transcript('g-earlier.jsonl', [prUse('p1'), toolResult('p1', 'ok'), skill, prUse('p2')])
    expect(hint(post, { transcript_path: earlier })).toContain(CLOSE_SESSION_HINT)
  })

  it('says to invoke close-session after a successful main-session merge-pr.ts, unless invoked after it', () => {
    const merge = 'pnpm exec tsx scripts/github/merge-pr.ts 12'
    const merged = (extra: object = {}) => context(run(call(merge, { tool_response: { stdout: '{"merged": true}' }, ...extra })))
    expect(merged()).toContain(MERGE_CLOSE_SESSION_HINT)
    // merge-pr.ts prints its result and exits 1 when not merged: only the output tells.
    expect(merged({ tool_response: { stdout: '{"merged": false}' } })).not.toContain(MERGE_CLOSE_SESSION_HINT)
    expect(merged({ tool_response: undefined })).not.toContain(MERGE_CLOSE_SESSION_HINT)
    expect(merged({ hook_event_name: 'PostToolUseFailure' })).not.toContain(MERGE_CLOSE_SESSION_HINT)
    transcript('m/subagents/agent-s1.jsonl', [{ type: 'user', message: { content: 'go' } }])
    expect(merged({ transcript_path: join(dir, 'm.jsonl'), agent_id: 's1' })).not.toContain(MERGE_CLOSE_SESSION_HINT)
    const mergeUse = (id: string) => toolUse(id, 'Bash', { command: merge })
    const skill = toolUse('s', 'Skill', { skill: 'close-session' })
    expect(merged({ transcript_path: transcript('m-after.jsonl', [mergeUse('m1'), skill]) })).not.toContain(MERGE_CLOSE_SESSION_HINT)
    const earlier = transcript('m-earlier.jsonl', [mergeUse('m1'), toolResult('m1', 'ok'), skill, mergeUse('m2')])
    expect(merged({ transcript_path: earlier })).toContain(MERGE_CLOSE_SESSION_HINT)
    expect(merged({ transcript_path: earlier })).not.toContain(CLOSE_SESSION_HINT)
    expect(context(run(call('git log')))).not.toContain(MERGE_CLOSE_SESSION_HINT)
  })

  it('--dry-run prints the pointer for an unread doc, and nothing for git status', () => {
    const dry = (command: string, tool_name = 'Bash') => {
      const input = JSON.stringify({ tool_name, cwd: repo, tool_input: { command } })
      return JSON.parse(runTsx(join(repo, 'scripts/hooks/read-first-hint.ts'), { args: ['--dry-run', '--input', input] })).hint as string | null
    }
    expect(dry('git log -1')).toContain(GIT)
    expect(dry('git status')).toBeNull()
    expect(dry('', 'mcp__github__create_pull_request')).toContain(CLOSE_SESSION_HINT)
  })
})
