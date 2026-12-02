import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadTrials, matchTerritory } from '../../scripts/trial-territory.ts'

describe('loadTrials', () => {
  it('reads every trial file under .agents/prune-trials/ and the old ledger from origin/main', () => {
    const repo = mkdtempSync(join(tmpdir(), 'trial-territory-'))
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo })
    git('init', '-q', '-b', 'main')
    mkdirSync(join(repo, '.agents/prune-trials'), { recursive: true })
    const trial = (name: string) => `problem: >\n  ${name} line one\n  line two\nterritory:\n  paths:\n    - docs/${name}.md\n  keywords: []\nopened: 2026-12-01\n`
    writeFileSync(join(repo, '.agents/prune-trials/2026-12-01-a.yml'), trial('a'))
    writeFileSync(join(repo, '.agents/prune-trials/2026-12-01-b.yml'), trial('b'))
    writeFileSync(join(repo, '.agents/prune-trials.yml'), 'trials:\n  - problem: >\n      c line one\n    territory:\n      paths:\n        - docs/c.md\n    opened: 2026-11-30\n')
    git('add', '-A')
    git('commit', '-qm', 'trials')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')

    const trials = loadTrials(repo)
    expect(trials.map((t) => t.problem).sort()).toEqual(['a line one', 'b line one', 'c line one'])
    expect(matchTerritory(trials, 'docs/b.md')).toHaveLength(1)
    expect(matchTerritory(trials, 'docs/c.md')).toHaveLength(1)
  })
})

const trials = [
  {
    problem: 'First problem line',
    opened: '2026-11-09',
    territory: {
      paths: ['docs/agents/pr-workflow.md: step 1', 'layers/journal/'],
      keywords: ['gate:scoped', 'chained git'],
    },
  },
]

describe('matchTerritory', () => {
  it('matches an equal path, ignoring the note after the colon', () => {
    const [hit] = matchTerritory(trials, 'docs/agents/pr-workflow.md')
    expect(hit).toMatchObject({ problem: 'First problem line', entry: 'docs/agents/pr-workflow.md: step 1', opened: '2026-11-09' })
  })
  it('matches a path inside a territory folder', () => {
    expect(matchTerritory(trials, 'layers/journal/content/a.md')).toHaveLength(1)
  })
  it('matches a keyword contained in the word, ignoring case', () => {
    expect(matchTerritory(trials, 'Run PNPM gate:scoped now')).toHaveLength(1)
  })
  it('ignores a leading ./ on a path', () => {
    expect(matchTerritory(trials, './docs/agents/pr-workflow.md')).toHaveLength(1)
  })
  it('returns nothing for a non-match', () => {
    expect(matchTerritory(trials, 'docs/agents/other.md')).toEqual([])
    expect(matchTerritory(trials, 'layers/journal-x/a.md')).toEqual([])
  })
})
