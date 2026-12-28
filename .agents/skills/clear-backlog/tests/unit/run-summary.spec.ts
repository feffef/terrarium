import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { agentIds, buildSummary, findingsSummary, relatedIssues, stateSummary, triageSummary } from '../../scripts/run-summary.ts'

const fixture = (name: string) => join(import.meta.dirname, 'fixtures', name)
const tmp = () => mkdtempSync(join(tmpdir(), 'run-summary-'))

describe('--triage', () => {
  const dir = tmp()
  const out = triageSummary(fixture('explore.output'), dir)

  it('prints one block per result with the fields the orchestrator acts on', () => {
    expect(out).toContain(
      [
        '#12 grill publicAuthor=true',
        '  summary: Rename the button',
        '  brief: Rename it.',
        '  question: Which name?',
        '    a) Go',
        '    b) Start',
        '    pick: b (clearer)',
        '  files: README.md',
      ].join('\n'),
    )
    expect(out).toContain('#13 blocked publicAuthor=false\n  summary: Wait for Nuxt 5\n  blocker: Nuxt 5 is unreleased (npm view nuxt version)')
    expect(out).toContain('#15 close-duplicate publicAuthor=false\n  summary: Same as #11\n  canonical: #11')
    expect(out).toContain(`  relatedTo: #12\n  evidence: ${join(dir, 'issue-11.md')}\n  writes:\n    - labelled ready-for-agent`)
  })

  it('flags a build result that wrote no label or comment, and no other', () => {
    expect(out).not.toContain('NO WRITES')
    const bare = join(tmp(), 'explore-bare.output')
    const { result } = JSON.parse(readFileSync(fixture('explore.output'), 'utf8')) as { result: { results: Record<string, { outcome: string; writes: string[] }> } }
    const first = Object.values(result.results).find((t) => t.outcome === 'build')!
    first.writes = []
    writeFileSync(bare, JSON.stringify({ result }))
    expect(triageSummary(bare, tmp())).toContain('NO WRITES')
  })

  it('flags an uncommented issue whose agent wrote nothing, whatever its outcome', () => {
    const flagged = (patch: Record<string, unknown>, outcome = 'grill') => {
      const file = join(tmp(), 'explore-uncommented.output')
      const { result } = JSON.parse(readFileSync(fixture('explore.output'), 'utf8')) as { result: { results: Record<string, Record<string, unknown>> } }
      const target = Object.values(result.results).find((t) => t.outcome === outcome)!
      Object.assign(target, patch)
      writeFileSync(file, JSON.stringify({ result }))
      return triageSummary(file, tmp()).includes('NO WRITES')
    }
    expect(flagged({ uncommented: true, writes: [] })).toBe(true)
    expect(flagged({ uncommented: true, writes: ['commented'] })).toBe(false)
    expect(flagged({ writes: [] })).toBe(false)
    expect(flagged({ uncommented: true, writes: [] }, 'close-duplicate')).toBe(true)
  })

  it('ends with missing and grouping, and never prints verdicts', () => {
    expect(out).toMatch(/missing: #14\ngrouping:\n {2}#11, #12 \(shared: README\.md\)\n?$/)
    expect(out).not.toContain('SECRET-11-RULE')
  })
})

describe('--triage evidence fields', () => {
  const dir = join(tmp(), 'clear-backlog')
  const out = triageSummary(fixture('explore-evidence.output'), dir)

  it('prints what would flip the pick, the source count and the evidence file', () => {
    expect(out).toContain(['    wouldChange: an owner preference for the short name', '  sourcesRead: 2', '  files: README.md', `  evidence: ${join(dir, 'issue-21.md')}`].join('\n'))
  })

  it('files the background and each option check there, not in stdout', () => {
    expect(readFileSync(join(dir, 'issue-21.md'), 'utf8')).toBe(
      [
        '#21',
        '  background: The button was named in #5, renamed in #9.',
        '  optionChecks:',
        '    - no: a) Go',
        '    - unverified: b) Start (settle by: a usage count, not logged)',
        '',
      ].join('\n'),
    )
    expect(out).not.toContain('The button was named')
    expect(out).not.toContain('a usage count')
  })

  it('files stale claims and side findings the same way, and none for an issue without evidence', () => {
    const filed = tmp()
    const printed = triageSummary(fixture('explore.output'), filed)
    expect(readFileSync(join(filed, 'issue-11.md'), 'utf8')).toBe(
      ['#11', '  staleClaims:', '    - README has the typo twice: only once now (source: README.md:4)', '  sideFindings:', '    - docs/b.md links nowhere (source: docs/b.md:3)', ''].join('\n'),
    )
    expect(printed).not.toContain('typo twice')
    expect(printed).not.toContain('links nowhere')
    expect(existsSync(join(filed, 'issue-12.md'))).toBe(false)
  })
})

describe('--triage follow-ups', () => {
  it('prints the key question first, then each follow-up with its pick', () => {
    expect(triageSummary(fixture('explore-followups.output'), tmp())).toContain(
      ['  question: Show it at all?', '    a) Yes', '    b) No', '    pick: a) Yes (asked for)', '  followUp: Which pages?', '    a) Home only', '    b) All', '    pick: a) Home only (least noise)'].join('\n'),
    )
  })
})

describe('logs', () => {
  it('ends with the workflow logs when there are any, and prints no logs section when there are none', () => {
    expect(triageSummary(fixture('explore-evidence.output'), tmp())).toMatch(
      /\n\nlogs:\n {2}- \[triage #21\] \[harness: subagent output matched instruction-shaped pattern\(s\): settings-json\]$/,
    )
    expect(triageSummary(fixture('explore.output'), tmp())).not.toContain('logs:')
    expect(buildSummary(buildOutput(tmp()))).not.toContain('logs:')
  })
})

/** The build fixture, its branch folders moved under `dir`, saved as a new `.output`. */
function buildOutput(dir: string): string {
  const path = join(tmp(), 'build.output')
  writeFileSync(path, readFileSync(fixture('build.output'), 'utf8').replaceAll('/DIR', dir))
  return path
}

/** A fake home whose workflow run journal, in each given session, starts the given labelled agents. */
function home(runId: string, agents: Record<string, string>, sessions = ['session-1']): string {
  const h = tmp()
  const lines = [{ type: 'launched' }, ...Object.entries(agents).map(([label, agentId]) => ({ type: 'started', agentId, label, phase: 'Review' })), { type: 'result', agentId: 'x' }]
  for (const session of sessions) {
    const dir = join(h, '.claude/projects/-repo', session, 'subagents/workflows', runId)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'journal.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
  }
  return h
}

describe('--build', () => {
  const dir = tmp()
  const out = buildSummary(buildOutput(dir))

  it('reads a result saved as a JSON string and prints one block per branch, each finding numbered with its kind, even the stage-threw fallback', () => {
    expect(out.split('\n\n')).toEqual([
      [
        'fix/typo-11 reviewed r1',
        `  dir: ${join(dir, 'fix-typo-11')}`,
        '  worktree: /wt/a',
        '  commits: abc123, def456',
        `  Standards: ${join(dir, 'fix-typo-11/Standards-r1.json')}`,
        '    1 nit: Shorter wording (README.md)',
        `  Spec: ${join(dir, 'fix-typo-11/Spec-r1.json')}`,
        '    1 defect: Wrong anchor (README.md)',
        '    2 owner-call: Keep the old name?',
      ].join('\n'),
      `rename-12 needs-owner\n  dir: ${join(dir, 'rename-12')}\n  question: Go or Start? a) Go b) Start; pick b`,
      `big-13 failed\n  dir: ${join(dir, 'big-13')}\n  worktree: /wt/c\n  reason: round 2: a reviewer returned nothing`,
      'crash-14 failed\n  reason: stage threw',
    ])
  })

  it('files each review whole, details included, in its branch folder for the builder to read', () => {
    const spec = JSON.parse(readFileSync(join(dir, 'fix-typo-11/Spec-r1.json'), 'utf8'))
    expect(spec.findings[0]).toEqual({ kind: 'defect', title: 'Wrong anchor', detail: 'links #old', file: 'README.md' })
  })

  it('names the build and review agent ids from the run journal, by label', () => {
    const h = home('wf_1', { 'build fix/typo-11': 'a1', 'Standards fix/typo-11 r1': 'a2', 'Spec fix/typo-11 r1': 'a3', 'build rename-12': 'a4' })
    const block = buildSummary(buildOutput(tmp()), 'wf_1', h).split('\n\n')
    expect(block[0]).toContain('\n  agents: build a1, Standards a2, Spec a3\n')
    expect(block[1]).toContain('\n  agents: build a4\n')
  })
})

describe('agentIds', () => {
  it('maps every started label to its id', () => {
    expect(agentIds('wf_2', home('wf_2', { 'build b': 'a1', 'Spec b r2': 'a2' }))).toEqual(new Map([['build b', 'a1'], ['Spec b r2', 'a2']]))
  })

  it('skips stray files beside the project and session folders', () => {
    const h = home('wf_3', { 'build b': 'a1' })
    writeFileSync(join(h, '.claude/projects/stray.txt'), '')
    writeFileSync(join(h, '.claude/projects/-repo/session-1.jsonl'), '')
    expect(agentIds('wf_3', h)).toEqual(new Map([['build b', 'a1']]))
  })
})

describe('--findings', () => {
  const file = join(tmp(), 'Spec-r1-c1.json')
  writeFileSync(file, JSON.stringify({ findings: [{ kind: 'defect', title: 'Still wrong', detail: 'line 3', file: 'a.ts' }, { kind: 'owner-call', title: 'Rename?', detail: 'a) yes b) no; pick a' }], summary: 's' }))

  it('prints a re-check\'s findings numbered with their kind', () => {
    expect(findingsSummary(file)).toBe('1 defect: Still wrong (a.ts)\n2 owner-call: Rename?')
  })

  it('says so when a re-check found nothing', () => {
    const empty = join(tmp(), 'Spec-r1-c2.json')
    writeFileSync(empty, JSON.stringify({ findings: [], summary: 'resolved' }))
    expect(findingsSummary(empty)).toBe('no findings')
  })

  it('reads a bare array and a file with no findings key, which re-checkers write', () => {
    const bare = join(tmp(), 'Spec-r1-c3.json')
    writeFileSync(bare, JSON.stringify([{ kind: 'nit', title: 'Wrap', detail: 'x' }]))
    expect(findingsSummary(bare)).toBe('1 nit: Wrap')
    const none = join(tmp(), 'Spec-r1-c4.json')
    writeFileSync(none, JSON.stringify({ summary: 'CLEAN' }))
    expect(findingsSummary(none)).toBe('no findings')
  })
})

describe('the command line', () => {
  const script = join(import.meta.dirname, '../../scripts/run-summary.ts')
  const cli = (args: string[], env: NodeJS.ProcessEnv = process.env) => spawnSync(process.execPath, ['--import', 'tsx', script, ...args], { encoding: 'utf8', env })

  it.each([
    ['several outputs', [fixture('explore.output'), fixture('build.output'), '--triage']],
    ['--run outside --build', [fixture('explore.output'), '--triage', '--run', 'wf_1']],
    ['--run outside --build with --findings', [fixture('build.output'), '--findings', '--run', 'wf_1']],
    ['--triage without --dir', [fixture('explore.output'), '--triage']],
    ['--dir outside --triage', [fixture('build.output'), '--build', '--dir', 'x']],
    ['an unknown mode', [fixture('build.output'), '--verdict']],
    ['--state with a non-number', ['--state', '--issues', 'x']],
    ['--state with an unknown flag', ['--state', '--issues', '1', '--bogus']],
    ['--state with no lists', ['--state']],
    ['--state with a flag missing its value', ['--state', '--prs', '3', '--issues']],
  ])('rejects %s with the usage line, not a stack trace', (_name, args) => {
    const run = cli(args)
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('usage: run-summary.ts')
    expect(run.stderr).not.toMatch(/\n\s+at /)
  })

  it.each([
    ['no journal', 'wf_none', [] as string[], 'found 0 journals for run wf_none'],
    ['two journals', 'wf_two', ['s1', 's2'], 'found 2 journals for run wf_two'],
  ])('fails with the count, not a stack trace, when the run has %s', (_name, runId, sessions, message) => {
    const h = sessions.length ? home(runId, {}, sessions) : tmp()
    const run = cli([buildOutput(tmp()), '--build', '--run', runId], { ...process.env, HOME: h })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain(message)
    expect(run.stderr).not.toMatch(/\n\s+at /)
  })
})

describe('relatedIssues', () => {
  it('adds the issues the PRs close to the given ones, once each and ascending', () => {
    const prs = [
      { number: 20, state: 'closed', merged: true, body: 'Fixes #6, #5' },
      { number: 21, state: 'open', merged: false, body: null },
    ]
    expect(relatedIssues([9, 5], prs)).toEqual([5, 6, 9])
  })
})

describe('stateSummary', () => {
  it('prints each PR with the issues its body closes, and each issue with its reason and labels', () => {
    const out = stateSummary(
      [
        { number: 20, state: 'closed', merged: true, body: 'Fixes #5, #6' },
        { number: 21, state: 'open', merged: false, body: 'relates to #7' },
      ],
      [
        { number: 5, state: 'closed', state_reason: 'completed', labels: ['ready-for-agent'] },
        { number: 7, state: 'open', state_reason: null, labels: [] },
      ],
    )
    expect(out).toBe(
      [
        'PR #20 merged, closing keywords name #5, #6',
        'PR #21 open',
        'issue #5 closed (completed) labels: ready-for-agent',
        'issue #7 open labels: none',
      ].join('\n'),
    )
  })
})
