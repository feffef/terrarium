// Unit coverage for the transcript-trace extractor + stitch (ADR-0009) —
// the pure, deterministic core that turns a transcript into the mechanical half
// of a session log and merges it with the authored scratch. The git plumbing
// lives in log-session.ts (already covered); here we pin the derivation and the
// merge rules, and prove a stitched entry satisfies the frozen schema.
import { describe, expect, it } from 'vitest'
import {
  adrReadInFull,
  DERIVED_REASON_COMMAND,
  DERIVED_REASON_EDITED,
  deriveTrigger,
  extractTrace,
  findLatestTranscript,
  loadDocLineIndex,
  foldSubagentTrace,
  normalizeRemoteSessionId,
  openedPrWithoutClose,
  parseTranscript,
  readSubagentJsonls,
  resolveGroundTruthFromTranscript,
  resolveGroundTruthSessionId,
  shellReadScanOf,
  stitch,
  subagentTranscriptPaths,
  type AuthoredScratch,
} from '../../scripts/session/transcript-trace.ts'
import { validateEntry } from '../../scripts/session/journal-files.ts'
import { loadedRules } from '../../shared/schemas/session.ts'
import { DERIVED_REASON } from '../../shared/trace-fields.ts'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { buildDocLineIndex } from '../../scripts/session/shell-reads.ts'
import { adrHintLine } from '../../scripts/lib/adr-rules.ts'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// A tiny synthetic transcript: two assistant turns, a Read, an Edit, a Skill, a
// subagent, a noise read (node_modules), spanning two timestamps — plus the two
// harness shapes a slash-command expansion arrives in (string content and a text
// block), and a tool_result carrying a command tag that must NOT count.
const transcript = [
  { type: 'user', sessionId: 'session_01ABC', cwd: '/repo', gitBranch: 'feat/x', entrypoint: 'remote', version: '2.1.0', timestamp: '2026-07-06T10:00:00Z', message: { content: '<command-message>digest is running…</command-message>\n<command-name>/digest</command-name>' } },
  { type: 'user', timestamp: '2026-07-06T10:00:01Z', message: { content: [
    { type: 'text', text: '<command-name>frictions-to-fixes</command-name>\n<command-args></command-args>' },
  ] } },
  { type: 'user', timestamp: '2026-07-06T10:00:02Z', message: { content: [
    { type: 'tool_result', content: 'transcript excerpt: <command-name>/not-invoked</command-name>' },
  ] } },
  { type: 'assistant', timestamp: '2026-07-06T10:00:10.000Z', message: { model: 'claude-opus-4-8', content: [
    { type: 'tool_use', name: 'Read', input: { file_path: '/repo/GLOSSARY.md' } },
    { type: 'tool_use', name: 'Read', input: { file_path: '/repo/node_modules/dep/index.js' } },
  ] } },
  { type: 'assistant', timestamp: '2026-07-06T10:05:00Z', message: { model: 'claude-opus-4-8', content: [
    { type: 'tool_use', name: 'Read', input: { file_path: '/repo/app.ts' } },
    { type: 'tool_use', name: 'Edit', input: { file_path: '/repo/app.ts' } },
    { type: 'tool_use', name: 'Skill', input: { skill: 'tdd' } },
    { type: 'tool_use', name: 'Agent', input: { subagent_type: 'Explore', description: 'find X' } },
  ] } },
].map((r) => JSON.stringify(r)).join('\n')

// Isolates tests from a real ambient CLAUDE_CODE_REMOTE_SESSION_ID (issue #387).
const NO_ENV = {}

describe('extractTrace()', () => {
  const trace = extractTrace(parseTranscript(transcript), NO_ENV)

  it('derives identity + timings from the transcript, not self-report', () => {
    expect(trace.session).toBe('session_01ABC')
    expect(trace.gitBranch).toBe('feat/x')
    expect(trace.entrypoint).toBe('remote')
    expect(trace.startedAt).toBe('2026-07-06T10:00:00Z')
    expect(trace.endedAt).toBe('2026-07-06T10:05:00Z')
    expect(trace.durationSec).toBe(300)
  })

  it('counts models + tools and captures subagents', () => {
    expect(trace.models).toEqual({ 'claude-opus-4-8': 2 })
    expect(trace.toolCounts).toEqual({ Read: 3, Edit: 1, Skill: 1, Agent: 1 })
    expect(trace.subagents).toEqual([{ type: 'Explore', task: 'find X', model: undefined }])
  })

  it('filters noise, then relativizes repo paths to how the agent cites them', () => {
    expect(trace.filesRead).toEqual(['GLOSSARY.md', 'app.ts']) // node_modules dropped, cwd stripped
    expect(trace.filesEdited).toEqual(['app.ts'])
  })

  it('cites a read in a worktree by its repo path', () => {
    const read = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/repo/.claude/worktrees/wf_x-1/docs/a.md' } }] } }
    expect(extractTrace([...parseTranscript(transcript), read], NO_ENV).filesRead).toContain('docs/a.md')
  })

  it('unions Skill tool calls with slash-command expansions, ignoring tool_results', () => {
    expect(trace.skillsUsed).toEqual(['tdd', 'digest', 'frictions-to-fixes']) // '/not-invoked' excluded
    expect(trace.commandSkills).toEqual(['digest', 'frictions-to-fixes'])
    expect(trace.toolCounts.Skill).toBe(1) // the expansion is not a tool call
  })

  it('omits trigger for a non-remote_trigger session (this fixture is entrypoint: remote)', () => {
    expect(trace.entrypoint).toBe('remote')
    expect(trace.trigger).toBeUndefined()
  })

  it('prefers a real CLAUDE_CODE_REMOTE_SESSION_ID env var over the transcript\'s own sessionId (issue #387)', () => {
    const withCcr = extractTrace(parseTranscript(transcript), { CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_REALSESSION123' })
    expect(withCcr.session).toBe('session_REALSESSION123') // NOT the transcript's 'session_01ABC'
  })
})

// A dispatched subagent's own transcript: same record shape as the parent's,
// flagged `isSidechain`. Its reads are invisible to the parent transcript —
// that gap is what foldSubagentTrace closes (issue #796).
const subagentTranscript = [
  { type: 'user', sessionId: 'session_01ABC', cwd: '/repo', isSidechain: true, timestamp: '2026-07-06T10:01:00Z', message: { content: 'go' } },
  { type: 'assistant', isSidechain: true, timestamp: '2026-07-06T10:02:00Z', message: { model: 'claude-sonnet-5', content: [
    { type: 'tool_use', name: 'Read', input: { file_path: '/repo/docs/agents/pr-workflow.md' } },
    { type: 'tool_use', name: 'Read', input: { file_path: '/repo/app.ts' } }, // also read by the parent
    { type: 'tool_use', name: 'Write', input: { file_path: '/repo/new.ts' } },
    { type: 'tool_use', name: 'Skill', input: { skill: 'code-review' } },
  ] } },
].map((r) => JSON.stringify(r)).join('\n')

describe('foldSubagentTrace() — subagent work counts as the session\'s (issue #796)', () => {
  const parent = extractTrace(parseTranscript(transcript), NO_ENV)
  const folded = foldSubagentTrace(parent, [{ records: parseTranscript(subagentTranscript) }], NO_ENV)

  it('unions the attention fields, deduping a path both read', () => {
    expect(folded.filesRead).toEqual(['GLOSSARY.md', 'app.ts', 'docs/agents/pr-workflow.md'])
    expect(folded.filesEdited).toEqual(['app.ts', 'new.ts'])
    expect(folded.skillsUsed).toEqual(['tdd', 'digest', 'frictions-to-fixes', 'code-review'])
  })

  it('leaves the parent-scoped fields alone, so counts stay comparable', () => {
    expect(folded.models).toEqual(parent.models) // no claude-sonnet-5 from the subagent
    expect(folded.toolCounts).toEqual(parent.toolCounts)
    expect(folded.durationSec).toBe(parent.durationSec)
    expect(folded.subagents).toEqual(parent.subagents)
  })

  // A workflow agent is no tool call in the parent, so only its ref names it (#1876).
  it('adds a workflow agent to subagents, with its busiest model', () => {
    const agent = { type: 'workflow-subagent', task: 'triage #1778' }
    const withAgent = foldSubagentTrace(parent, [{ records: parseTranscript(subagentTranscript), agent }], NO_ENV)
    expect(withAgent.subagents).toEqual([...parent.subagents, { ...agent, model: 'claude-sonnet-5', durationSec: 60, toolCalls: 4 }])
    expect(withAgent.models).toEqual(parent.models)
  })

  it('is identity for a session that dispatched nobody', () => {
    expect(foldSubagentTrace(parent, [], NO_ENV)).toBe(parent)
  })

  it('marks a tenant page a subagent Read, not Journal derived data', () => {
    const read = (file_path: string) => ({ type: 'tool_use', name: 'Read', input: { file_path } })
    const sub = [
      { type: 'user', sessionId: 'session_01ABC', cwd: '/repo', isSidechain: true, timestamp: '2026-07-06T10:01:00Z', message: { content: 'go' } },
      { type: 'assistant', isSidechain: true, timestamp: '2026-07-06T10:02:00Z', message: { content: [
        read('/repo/layers/atlas/content/prod/pages/fern.md'),
        read('/repo/layers/journal/content/current/sessions/x.yml'),
        read('/repo/layers/journal/content/qa/frictions/x.yml'),
        read('/repo/layers/journal/content/current/pages/index.md'),
      ] } },
    ].map((r) => JSON.stringify(r)).join('\n')
    const f = foldSubagentTrace(parent, [{ records: parseTranscript(sub) }], NO_ENV)
    expect(f.docsReadBySubagents).toEqual(['layers/atlas/content/prod/pages/fern.md', 'layers/journal/content/current/pages/index.md'])
  })

  // Rules and docs work the same way: a doc only a subagent read is marked.
  it('marks an instruction doc only a subagent read, not one the parent read or a code file', () => {
    expect(folded.docsReadBySubagents).toEqual(['docs/agents/pr-workflow.md'])
    const entry = stitch({ session: 'session_01ABC', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }, folded)
    expect(entry.docsReadBySubagents).toEqual(['docs/agents/pr-workflow.md'])
    expect(validateEntry(entry).ok).toBe(true)
    expect(stitch({ session: 'session_01ABC', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }, parent)).not.toHaveProperty('docsReadBySubagents')
  })
})

// The harness writes one record per content block, each repeating its response's
// id and usage, so a response counts once.
describe('usage — tokens, duration and tool calls per agent', () => {
  const call = (id: string, at: string, usage: object) => ({
    type: 'assistant', timestamp: at, message: { id, model: 'claude-sonnet-5', usage, content: [read] },
  })
  const read = { type: 'tool_use', name: 'Read', input: { file_path: '/repo/a.md' } }
  const m1 = { input_tokens: 2, output_tokens: 10, cache_read_input_tokens: 100, cache_creation_input_tokens: 40 }
  const m2 = { ...m1, input_tokens: 1, cache_read_input_tokens: 300, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 40 } }
  const sub = [call('m1', '2026-07-06T10:01:00Z', m1), call('m1', '2026-07-06T10:01:00Z', m1), call('m2', '2026-07-06T10:02:30Z', m2)]
  // 3 input + 0.1 × 400 read + 1.25 × 40 short write + 2 × 40 hour write; output ignored
  const usage = { modelCalls: 2, weightedTokens: 173 }
  const stats = { durationSec: 90, toolCalls: 3, ...usage }
  const dispatch = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_1', name: 'Agent', input: { subagent_type: 'Explore', description: 'find X' } }] } }

  it('weights a transcript\'s tokens by price, counting each response once', () => {
    expect(extractTrace(sub, NO_ENV).usage).toEqual(usage)
    expect(extractTrace([dispatch], NO_ENV).usage).toBeUndefined()
  })

  it('attaches a dispatched agent\'s stats to its entry, matched by tool-use id', () => {
    const folded = foldSubagentTrace(extractTrace([dispatch], NO_ENV), [{ records: sub, agent: { task: 'find X' }, toolUseId: 'toolu_1' }], NO_ENV)
    expect(folded.subagents).toEqual([{ type: 'Explore', task: 'find X', toolUseId: 'toolu_1', ...stats }])
  })

  it('lists an agent its parent never dispatched, such as a nested one', () => {
    const folded = foldSubagentTrace(extractTrace([dispatch], NO_ENV), [{ records: sub, agent: { task: 'nested' }, toolUseId: 'toolu_2' }], NO_ENV)
    expect(folded.subagents.map((s) => s.task)).toEqual(['find X', 'nested'])
  })

  it('attaches a workflow agent\'s stats to the entry it adds', () => {
    const folded = foldSubagentTrace(extractTrace([dispatch], NO_ENV), [{ records: sub, agent: { task: 'fix r1' } }], NO_ENV)
    expect(folded.subagents[1]).toEqual({ task: 'fix r1', model: 'claude-sonnet-5', ...stats })
  })

  describe('a denied dispatch', () => {
    const denied = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1', is_error: true, content: 'blocked by guard' }] } }

    it('is tagged when its result is an error and no transcript matches', () => {
      expect(extractTrace([dispatch, denied], NO_ENV).subagents).toEqual([
        { type: 'Explore', task: 'find X', toolUseId: 'toolu_1', denied: true },
      ])
    })

    it('is not tagged once a transcript proves the agent ran', () => {
      const folded = foldSubagentTrace(extractTrace([dispatch, denied], NO_ENV), [{ records: sub, agent: { task: 'find X' }, toolUseId: 'toolu_1' }], NO_ENV)
      expect(folded.subagents).toEqual([{ type: 'Explore', task: 'find X', toolUseId: 'toolu_1', ...stats }])
    })

    it('is written to a valid entry, without the id', () => {
      const folded = foldSubagentTrace(extractTrace([...sub, dispatch, denied], NO_ENV), [{ records: sub, agent: { task: 'other' }, toolUseId: 'toolu_9' }], NO_ENV)
      const entry = stitch({ session: 'session_01ABC', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }, folded)
      expect(entry.subagents).toEqual([
        { type: 'Explore', task: 'find X', denied: true },
        { task: 'other', model: 'claude-sonnet-5', durationSec: 90, toolCalls: 3, modelCalls: 2, tokenShare: 50 },
      ])
      expect(validateEntry(entry).ok).toBe(true)
    })
  })

  it('stitches each agent\'s share of the session\'s tokens into a valid entry, without the id', () => {
    const folded = foldSubagentTrace(extractTrace([...sub, dispatch], NO_ENV), [{ records: sub, toolUseId: 'toolu_1' }], NO_ENV)
    const entry = stitch({ session: 'session_01ABC', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }, folded)
    expect(entry.subagents).toEqual([{ type: 'Explore', task: 'find X', durationSec: 90, toolCalls: 3, modelCalls: 2, tokenShare: 50 }])
    expect(validateEntry(entry).ok).toBe(true)
  })
})

// The harness records a path-scoped rule's load as a `nested_memory`
// attachment, and the rules with no `paths` in the startup `instructions` one.
describe('rulesLoaded and rulesGlobal — rules that loaded', () => {
  const rule = (path: string) => ({ type: 'attachment', timestamp: '2026-07-06T10:03:00Z', attachment: { type: 'nested_memory', path } })
  const records = [
    ...parseTranscript(transcript),
    { type: 'attachment', attachment: { type: 'instructions', files: [{ path: '/repo/.claude/rules/adr-0003.md' }] } },
    rule('/repo/.claude/rules/adr-0024.md'),
    rule('/repo/layers/blog/CLAUDE.md'),
    rule('/repo/.claude/rules/adr-0024.md'),
  ]
  const trace = extractTrace(records, NO_ENV)

  it('keeps each rule once, repo-relative, and only from .claude/rules/', () => {
    expect(trace.rulesLoaded).toEqual(['.claude/rules/adr-0024.md'])
  })

  it('lists the always-loaded rules apart and never in both lists', () => {
    expect(trace.rulesGlobal).toEqual(['.claude/rules/adr-0003.md'])
    expect(extractTrace([...records, rule('/repo/.claude/rules/adr-0003.md')], NO_ENV).rulesLoaded).toEqual(['.claude/rules/adr-0024.md'])
    expect(stitch({ session: 's', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }, trace).rulesGlobal)
      .toEqual(['.claude/rules/adr-0003.md'])
  })

  it('adds the rules the skill-rules hint injected when a Skill ran', () => {
    const hint = {
      type: 'attachment',
      attachment: {
        type: 'hook_additional_context',
        hookName: 'PostToolUse:Skill',
        content: ['The audit-docs Skill runs under these ADR rules:\n\nContents of .claude/rules/adr-0021.md:\n\n# ADR-0021\n\nContents of .claude/rules/adr-0024.md:\n\n# ADR-0024'],
      },
    }
    expect(extractTrace([...records, hint], NO_ENV).rulesLoaded).toEqual(['.claude/rules/adr-0024.md', '.claude/rules/adr-0021.md'])
  })

  // Issue #1941: a rule only a subagent loaded is not the main session's to rate.
  it('keeps a rule only a subagent loaded apart, and one both loaded in rulesLoaded', () => {
    const sub = [...parseTranscript(subagentTranscript), rule('/repo/.claude/rules/adr-0024.md'), rule('/repo/.claude/rules/adr-0012.md'), rule('/repo/.claude/rules/adr-0003.md')]
    const folded = foldSubagentTrace(trace, [{ records: sub }], NO_ENV)
    const entry = stitch({ session: 'session_01RL', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }, folded)
    expect(loadedRules(entry)).toEqual({ main: ['.claude/rules/adr-0024.md'], bySubagents: ['.claude/rules/adr-0012.md'] })
    expect(validateEntry(entry).ok).toBe(true)
    expect(loadedRules(stitch({ session: 'session_01RL', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }, trace)).bySubagents).toEqual([])
  })

  // Issue #1763: a worktree subagent's cwd differs, so its absolute rule path
  // used to survive relativizing and duplicate the parent's.
  it('counts a rule once when a worktree subagent loads it from another root', () => {
    const worktree = { type: 'user', cwd: '/repo/.claude/worktrees/a1', message: { content: 'go' } }
    const sub = [worktree, rule('/repo/.claude/rules/adr-0024.md'), rule('/repo/.claude/worktrees/a1/.claude/rules/adr-0012.md')]
    const folded = foldSubagentTrace(trace, [{ records: sub }], NO_ENV)
    const entry = stitch({ session: 'session_01RL', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }, folded)
    expect(loadedRules(entry)).toEqual({ main: ['.claude/rules/adr-0024.md'], bySubagents: ['.claude/rules/adr-0012.md'] })
  })

  it('is written by the stitch and accepted by the schema', () => {
    const authored: AuthoredScratch = { session: 'session_01RL', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }
    const entry = stitch(authored, trace)
    expect(loadedRules(entry).main).toEqual(['.claude/rules/adr-0024.md'])
    expect(validateEntry(entry).ok).toBe(true)
  })
  it('logs a re-read rule file as a rule, not a doc read', () => {
    const authored: AuthoredScratch = { session: 'session_01RL', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }
    const entry = stitch(authored, { ...trace, filesRead: ['.claude/rules/adr-0004.md', 'GLOSSARY.md'] })
    expect((entry.docsRead as { path: string }[]).map((d) => d.path)).toEqual(['GLOSSARY.md'])
  })
})

describe('rulesFollowedUp — a rule whose ADR was read after it loaded', () => {
  const rule = (path: string) => ({ type: 'attachment', attachment: { type: 'nested_memory', path } })
  const read = (file_path: string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path } }] } })
  const bash = (id: string, command: string, output: string) => [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: output }] } },
  ]
  const base = parseTranscript(transcript)

  it('counts a Read of the ADR after the rule, and only after', () => {
    const trace = extractTrace([
      ...base,
      read('/repo/docs/adr/0012-cross-persona-pingbacks.md'),
      rule('/repo/.claude/rules/adr-0012.md'),
      rule('/repo/.claude/rules/adr-0004-human-merge.md'),
      read('/repo/docs/adr/0004-objective-safety-gate.md'),
    ], NO_ENV)
    expect(trace.rulesLoaded).toEqual(['.claude/rules/adr-0012.md', '.claude/rules/adr-0004-human-merge.md'])
    expect(trace.rulesFollowedUp).toEqual(['.claude/rules/adr-0004-human-merge.md'])
  })

  it('does not count a partial Read', () => {
    const partial = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/repo/docs/adr/0012-x.md', limit: 30 } }] } }
    expect(extractTrace([...base, rule('/repo/.claude/rules/adr-0012.md'), partial], NO_ENV).rulesFollowedUp).toEqual([])
  })

  it('counts an ADR that later Bash output showed', () => {
    const adr = 'docs/adr/0009-session-logs.md'
    const lines = ['The session log commits straight to main.', 'A helper script is the single enforcement point.', 'Every landing records its hook registration.']
    const index = buildDocLineIndex([{ path: adr, text: lines.join('\n') }])
    const records = [...base, rule('/repo/.claude/rules/adr-0009.md'), ...bash('b1', `cat ${adr}`, lines.join('\n'))]
    expect(extractTrace(records, NO_ENV, index).rulesFollowedUp).toEqual(['.claude/rules/adr-0009.md'])
    expect(extractTrace(records, NO_ENV).rulesFollowedUp).toEqual([])
  })

  it('shares its full-read test as adrReadInFull()', () => {
    expect(adrReadInFull([...base, read('/repo/docs/adr/0012-x.md')], '0012')).toBe(true)
    expect(adrReadInFull([...base, read('/repo/docs/adr/0012-x.md')], '0004')).toBe(false)
    expect(adrReadInFull([...base, { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/repo/docs/adr/0012-x.md', offset: 5 } }] } }], '0012')).toBe(false)
  })

  it('folds in a subagent, and is written by the stitch and accepted by the schema', () => {
    const trace = extractTrace(base, NO_ENV)
    const sub = [...parseTranscript(subagentTranscript), rule('/repo/.claude/rules/adr-0012.md'), read('/repo/docs/adr/0012-x.md')]
    const folded = foldSubagentTrace(trace, [{ records: sub }], NO_ENV)
    expect(folded.rulesFollowedUp).toEqual(['.claude/rules/adr-0012.md'])
    const authored: AuthoredScratch = { session: 'session_01RF', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }
    const entry = stitch(authored, folded)
    expect(entry.rulesFollowedUp).toEqual(['.claude/rules/adr-0012.md'])
    expect(validateEntry(entry).ok).toBe(true)
  })
})

describe('adrHints — the ADRs adr-read-hint pointed to', () => {
  const hint = (adrs: [string, 'path' | 'text'][]) => ({
    type: 'attachment',
    attachment: { type: 'hook_additional_context', content: [adrHintLine(adrs.map(([adr, via]) => ({ adr, via, doc: `docs/adr/${adr}-x.md`, file: 'GLOSSARY.md' })))] },
  })
  const read = (file_path: string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path } }] } })
  const base = parseTranscript(transcript)

  it('finds each pointer, and whether a full read followed it', () => {
    const records = [...base, read('/repo/docs/adr/0004-x.md'), hint([['0021', 'path'], ['0004', 'text']]), read('/repo/docs/adr/0021-x.md'), hint([['0004', 'text']])]
    expect(extractTrace(records, NO_ENV).adrHints).toEqual([
      { adr: 21, via: 'path', readAfter: true, by: 'main' },
      { adr: 4, via: 'text', readAfter: false, by: 'main' },
    ])
    expect(extractTrace(base, NO_ENV).adrHints).toEqual([])
  })

  it("folds subagents' in as by: subagent, one entry per (adr, via, by), read if any context read it", () => {
    const main = extractTrace([...base, hint([['0021', 'path']])], NO_ENV)
    const sub = (more: Record<string, unknown>[]) => ({ records: [...parseTranscript(subagentTranscript), hint([['0021', 'path']]), ...more] })
    const folded = foldSubagentTrace(main, [sub([]), sub([read('/repo/docs/adr/0021-x.md')])], NO_ENV)
    expect(folded.adrHints).toEqual([
      { adr: 21, via: 'path', readAfter: false, by: 'main' },
      { adr: 21, via: 'path', readAfter: true, by: 'subagent' },
    ])
  })

  it('is written by the stitch only when non-empty, and accepted by the schema', () => {
    const authored: AuthoredScratch = { session: 'session_01AH', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }
    expect('adrHints' in stitch(authored, extractTrace(base, NO_ENV))).toBe(false)
    const entry = stitch(authored, extractTrace([...base, hint([['0004', 'text']])], NO_ENV))
    expect(entry.adrHints).toEqual([{ adr: 4, via: 'text', readAfter: false, by: 'main' }])
    expect(validateEntry(entry).ok).toBe(true)
  })
})

describe('subagentTranscriptPaths()', () => {
  it('finds the harness\'s sibling subagents/ directory, sorted, .jsonl only', () => {
    const dir = mkdtempSync(join(tmpdir(), 'trace-'))
    const parent = join(dir, 'session-uuid.jsonl')
    writeFileSync(parent, '')
    const subs = join(dir, 'session-uuid', 'subagents')
    mkdirSync(subs, { recursive: true })
    writeFileSync(join(subs, 'agent-b.jsonl'), '')
    writeFileSync(join(subs, 'agent-a.jsonl'), '')
    writeFileSync(join(subs, 'agent-a.meta.json'), '{}') // metadata, not a transcript
    expect(subagentTranscriptPaths(parent)).toEqual([join(subs, 'agent-a.jsonl'), join(subs, 'agent-b.jsonl')])
  })

  it('recurses into a subagent that dispatched its own subagent', () => {
    const dir = mkdtempSync(join(tmpdir(), 'trace-'))
    const parent = join(dir, 'session-uuid.jsonl')
    writeFileSync(parent, '')
    const subs = join(dir, 'session-uuid', 'subagents')
    mkdirSync(subs, { recursive: true })
    writeFileSync(join(subs, 'agent-a.jsonl'), '')
    const deeper = join(subs, 'agent-a', 'subagents') // depth 2, same naming rule
    mkdirSync(deeper, { recursive: true })
    writeFileSync(join(deeper, 'agent-a1.jsonl'), '')
    expect(subagentTranscriptPaths(parent)).toEqual([
      join(subs, 'agent-a.jsonl'),
      join(deeper, 'agent-a1.jsonl'),
    ])
  })

  it('includes agents in any subdirectory, such as a workflow run, but not its journal (#1870)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'trace-'))
    const parent = join(dir, 'session-uuid.jsonl')
    writeFileSync(parent, '')
    const run = join(dir, 'session-uuid', 'subagents', 'workflows', 'run-1')
    mkdirSync(run, { recursive: true })
    writeFileSync(join(run, 'agent-x.jsonl'), '')
    writeFileSync(join(run, 'journal.jsonl'), '') // the engine's record, not an agent
    expect(subagentTranscriptPaths(parent)).toEqual([join(run, 'agent-x.jsonl')])
  })

  it('returns [] when no subagent ran', () => {
    const dir = mkdtempSync(join(tmpdir(), 'trace-'))
    const parent = join(dir, 'session-uuid.jsonl')
    writeFileSync(parent, '')
    expect(subagentTranscriptPaths(parent)).toEqual([])
  })
})

describe('readSubagentJsonls()', () => {
  it('reads each transcript, and skips one it cannot read rather than throwing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'trace-'))
    const parent = join(dir, 'session-uuid.jsonl')
    writeFileSync(parent, '')
    const subs = join(dir, 'session-uuid', 'subagents')
    mkdirSync(subs, { recursive: true })
    writeFileSync(join(subs, 'agent-a.jsonl'), 'A')
    // A directory named like a transcript: readdir lists it, readFileSync throws
    // on it — the hook must lose that one contribution, not the whole trace.
    mkdirSync(join(subs, 'agent-b.jsonl'))
    expect(readSubagentJsonls(parent)).toEqual([{ label: 'a', jsonl: 'A', agent: { task: 'a' }, agentId: 'a' }])
  })

  it('returns [] for a session that dispatched nobody', () => {
    const dir = mkdtempSync(join(tmpdir(), 'trace-'))
    const parent = join(dir, 'session-uuid.jsonl')
    writeFileSync(parent, '')
    expect(readSubagentJsonls(parent)).toEqual([])
  })

  // The id lets the fold skip an agent the parent already lists as a dispatch (#1876).
  it('names every agent, and keeps the dispatch id that joins it to its parent', () => {
    const dir = mkdtempSync(join(tmpdir(), 'trace-'))
    const parent = join(dir, 'session-uuid.jsonl')
    writeFileSync(parent, '')
    const subs = join(dir, 'session-uuid', 'subagents')
    const run = join(subs, 'workflows', 'run-1')
    mkdirSync(run, { recursive: true })
    writeFileSync(join(subs, 'agent-a.jsonl'), 'A')
    const assistant = JSON.stringify({ type: 'assistant', message: { model: 'claude-sonnet-5', content: [] } })
    writeFileSync(join(run, 'agent-x.jsonl'), assistant)
    writeFileSync(join(run, 'agent-x.meta.json'), JSON.stringify({ agentType: 'workflow-subagent', description: 'triage #1778' }))
    writeFileSync(join(run, 'agent-y.jsonl'), '')
    writeFileSync(join(subs, 'agent-a.meta.json'), JSON.stringify({ description: 'a', toolUseId: 'toolu_a' }))
    expect(readSubagentJsonls(parent).map((s) => [s.agent, s.toolUseId])).toEqual([
      [{ task: 'a' }, 'toolu_a'],
      [{ type: 'workflow-subagent', task: 'triage #1778' }, undefined],
      [{ task: 'y' }, undefined],
    ])
  })
})

describe('deriveTrigger() — issue #449 Gap 1', () => {
  const records = (userContent: unknown) =>
    parseTranscript(
      [
        JSON.stringify({
          type: 'user',
          timestamp: '2026-07-13T04:08:40Z',
          entrypoint: 'remote_trigger',
          message: { content: userContent },
        }),
      ].join('\n'),
    )

  it('derives the slash-command name from a Routine-fired first turn', () => {
    const trace = extractTrace(
      records('<command-message>audit-docs is running…</command-message>\n<command-name>/audit-docs</command-name>'),
      NO_ENV,
    )
    expect(trace.trigger).toBe('audit-docs')
  })

  it('falls back to the first line of a freeform Routine prompt with no slash command', () => {
    const trace = extractTrace(
      records('Check whether the deploy PR is still green and merge it if so.\nMore detail below.'),
      NO_ENV,
    )
    expect(trace.trigger).toBe('Check whether the deploy PR is still green and merge it if so.')
  })

  it('is absent for a non-remote_trigger session even with a slash command in the first turn', () => {
    const jsonl = [
      JSON.stringify({
        type: 'user',
        timestamp: '2026-07-13T04:08:40Z',
        entrypoint: 'remote',
        message: { content: '<command-name>/digest</command-name>' },
      }),
    ].join('\n')
    expect(deriveTrigger(parseTranscript(jsonl), 'remote')).toBeUndefined()
  })

  it('is absent when the first user turn has no text at all', () => {
    const trace = extractTrace(records([{ type: 'tool_result', content: 'no text blocks here' }]), NO_ENV)
    expect(trace.trigger).toBeUndefined()
  })
})

describe('normalizeRemoteSessionId() / resolveGroundTruthSessionId() — issue #387', () => {
  it('maps a CLAUDE_CODE_REMOTE_SESSION_ID cse_ id onto the session_ form', () => {
    expect(normalizeRemoteSessionId('cse_019W471jzQDwoZmKzJKtE4vk')).toBe('session_019W471jzQDwoZmKzJKtE4vk')
  })

  it('returns undefined for an absent or differently-shaped value', () => {
    expect(normalizeRemoteSessionId(undefined)).toBeUndefined()
    expect(normalizeRemoteSessionId('not-a-cse-id')).toBeUndefined()
  })

  it('prefers the normalized env id over the transcript session id when both are present', () => {
    expect(
      resolveGroundTruthSessionId('b84dc292-4954-52dc-b693-5681f040259e', {
        CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_019W471jzQDwoZmKzJKtE4vk',
      }),
    ).toBe('session_019W471jzQDwoZmKzJKtE4vk')
  })

  it('falls back to the transcript session id for a plain local CLI session (no CCR env var)', () => {
    expect(resolveGroundTruthSessionId('b84dc292-4954-52dc-b693-5681f040259e', {})).toBe(
      'b84dc292-4954-52dc-b693-5681f040259e',
    )
  })

  it('returns undefined when neither source is available', () => {
    expect(resolveGroundTruthSessionId(undefined, {})).toBeUndefined()
  })
})

describe('resolveGroundTruthFromTranscript()', () => {
  it("resolves from a raw transcript's own session id, null when it has none", () => {
    const record = (sessionId?: string) => JSON.stringify({ type: 'assistant', sessionId, message: { content: [] } })
    expect(resolveGroundTruthFromTranscript(record('b84dc292-4954-52dc-b693-5681f040259e'), {})).toBe(
      'b84dc292-4954-52dc-b693-5681f040259e',
    )
    expect(resolveGroundTruthFromTranscript(record(), {})).toBeNull()
  })
})

describe('stitch()', () => {
  const trace = extractTrace(parseTranscript(transcript), NO_ENV)
  const scratch: AuthoredScratch = {
    session: 'session_01ABC',
    goal: 'Prove the stitch',
    status: 'completed',
    outcome: 'It merges',
    summary: 'Authored summary.',
    skillsUsed: [],
    frictions: [],
  }
  const entry = stitch(scratch, trace)

  it('takes interpretive fields from the scratch and mechanical from the trace', () => {
    expect(entry.summary).toBe('Authored summary.')
    expect(entry.startedAt).toBe('2026-07-06T10:00:00Z') // derived, not authored
    expect(entry.durationSec).toBe(300)
    expect(entry.models).toEqual({ 'claude-opus-4-8': 2 })
    expect(entry.gitBranch).toBe('feat/x')
  })

  it('takes session from the resolved ground truth, not the hand-typed authored value (issue #387/#449 postmortem)', () => {
    const wronglyAuthored: AuthoredScratch = { ...scratch, session: 'session_TOTALLY_WRONG' }
    const mismatched = stitch(wronglyAuthored, trace)
    expect(mismatched.session).toBe('session_01ABC') // trace's resolved ground truth, not the authored typo
  })

  it('falls back to the authored session only when the trace has none at all', () => {
    const noSessionTrace = { ...trace, session: undefined }
    const fallback = stitch(scratch, noSessionTrace)
    expect(fallback.session).toBe('session_01ABC') // scratch.session, the last resort
  })

  it('derives docsRead, with a placeholder reason for a read the session did not edit', () => {
    const docs = entry.docsRead as { path: string; reason: string }[]
    expect(docs.filter((d) => d.path === 'GLOSSARY.md')).toEqual([{ path: 'GLOSSARY.md', reason: DERIVED_REASON }])
  })

  it('folds an uncited-but-also-edited read in with the edited-specific reason', () => {
    const docs = entry.docsRead as { path: string; reason: string }[]
    const appTs = docs.filter((d) => d.path === 'app.ts')
    expect(appTs).toEqual([{ path: 'app.ts', reason: DERIVED_REASON_EDITED }])
  })

  it('folds an observed-but-uncited skill in, with provenance for command-invoked ones', () => {
    const skills = entry.skillsUsed as { name: string; reason: string }[]
    expect(skills).toEqual([
      { name: 'tdd', reason: DERIVED_REASON },
      { name: 'digest', reason: DERIVED_REASON_COMMAND },
      { name: 'frictions-to-fixes', reason: DERIVED_REASON_COMMAND },
    ])
  })

  it('drops empty mechanical collections but a stitched entry stays schema-valid', () => {
    const res = validateEntry(entry)
    expect(res.ok).toBe(true)
  })

  it('omits trigger when the trace has none, carries it through and stays schema-valid when it does', () => {
    expect('trigger' in entry).toBe(false)
    const withTrigger = stitch(scratch, { ...trace, trigger: 'audit-docs' })
    expect(withTrigger.trigger).toBe('audit-docs')
    expect(validateEntry(withTrigger).ok).toBe(true)
  })

  it('omits learnings/ideas entirely when the scratch has none', () => {
    expect('learnings' in entry).toBe(false)
    expect('ideas' in entry).toBe(false)
  })

  it('carries authored learnings/ideas through and stays schema-valid', () => {
    const withNotes = stitch(
      { ...scratch, learnings: ['layer `~/` resolves to the main app'], ideas: ['cluster frictions into tags'] },
      trace,
    )
    expect(withNotes.learnings).toEqual(['layer `~/` resolves to the main app'])
    expect(withNotes.ideas).toEqual(['cluster frictions into tags'])
    expect(validateEntry(withNotes).ok).toBe(true)
  })

})

describe('docsReadViaShell (issues #1074, #1545)', () => {
  // Derived from what each Bash command's OUTPUT shows, never from the command
  // text: an injected doc-line index is the whole universe of what can be
  // credited (docs/research/shell-reads-by-output-matching.md).
  const GUARDS = ['# Guards', '', 'The mechanical PreToolUse guards that hold rules prose stopped holding.'].join('\n')
  const DOMAIN = ['# Domain', '', 'Multi-context vocabulary conventions for the Platform and its Tenants.'].join('\n')
  const CONTEXT = ['# Platform context', '', 'The terms every agent needs regardless of task, and the Tenants roster.'].join('\n')
  const index = buildDocLineIndex([
    { path: 'docs/agents/guards.md', text: GUARDS },
    { path: 'docs/agents/domain.md', text: DOMAIN },
    { path: 'GLOSSARY.md', text: CONTEXT },
    { path: 'layers/tinkerfund/GLOSSARY.md', text: '# Tinkerfund glossary\n\nThe crowdfunding shop vocabulary of invented products.' },
  ])
  let n = 0
  const bash = (command: string, output = ''): Record<string, unknown>[] => {
    const id = `toolu_${++n}`
    return [
      { type: 'assistant', timestamp: '2026-08-29T10:00:00.000Z', message: { model: 'claude-opus-5', content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } },
      { type: 'user', timestamp: '2026-08-29T10:00:01.000Z', message: { content: [{ type: 'tool_result', tool_use_id: id, content: output }] } },
    ]
  }
  const withCwd = (...turns: Record<string, unknown>[][]): Record<string, unknown>[] => [
    { type: 'user', sessionId: 'session_01SH', cwd: '/repo', timestamp: '2026-08-29T09:59:00Z', message: { content: 'go' } },
    ...turns.flat(),
  ]
  const sub = (...turns: Record<string, unknown>[][]) => ({ label: 'Triage #1', records: withCwd(...turns) })

  it('credits a doc from the lines its output shows, whatever the command looked like', () => {
    const trace = extractTrace(withCwd(bash('cd /repo/docs/agents && for f in *.md; do cat "$f"; done', GUARDS)), process.env, index)
    expect(trace.docsReadViaShell).toEqual(['docs/agents/guards.md'])
    expect(trace.filesRead).toEqual([])
  })

  it('credits nothing without an index: the pure callers (guards, provenance) never see the field populated', () => {
    expect(extractTrace(withCwd(bash('cat docs/agents/guards.md', GUARDS))).docsReadViaShell).toEqual([])
  })

  it('credits nothing from a command whose output shows no line of the doc it named', () => {
    const trace = extractTrace(withCwd(bash('cat docs/agents/guards.md 2>/dev/null | head', '(Bash completed with no output)')), process.env, index)
    expect(trace.docsReadViaShell).toEqual([])
  })

  it('does NOT dedup against a Read of the same doc: both mechanisms are true', () => {
    const records = withCwd(bash('cat docs/agents/guards.md', GUARDS))
    records.push({
      type: 'assistant',
      timestamp: '2026-08-29T10:01:00.000Z',
      message: { model: 'claude-opus-5', content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/repo/docs/agents/guards.md' } }] },
    })
    const trace = extractTrace(records, process.env, index)
    expect(trace.filesRead).toEqual(['docs/agents/guards.md'])
    expect(trace.docsReadViaShell).toEqual(['docs/agents/guards.md'])
  })

  it("folds a subagent's shell reads in, as #796 did for filesRead", () => {
    const parent = extractTrace(withCwd(bash('cat GLOSSARY.md', CONTEXT)), process.env, index)
    const folded = foldSubagentTrace(parent, [{ records: withCwd(bash('cat docs/agents/domain.md', DOMAIN)) }], process.env, index)
    expect(folded.docsReadViaShell.sort()).toEqual(['GLOSSARY.md', 'docs/agents/domain.md'])
  })

  it('does not mark a tenant page a subagent read through the shell', () => {
    const fern = 'The fern unrolls its fronds slowly in the damp understory.'
    const idx = buildDocLineIndex([{ path: 'layers/atlas/content/prod/pages/fern.md', text: `# Fern\n\n${fern}` }])
    const parent = extractTrace(withCwd(), process.env, idx)
    const folded = foldSubagentTrace(parent, [{ records: withCwd(bash('cat layers/atlas/content/prod/pages/fern.md', fern)) }], process.env, idx)
    expect(folded.docsReadViaShell).toEqual(['layers/atlas/content/prod/pages/fern.md'])
    expect(folded.docsReadBySubagents).toEqual([])
  })

  it('folds shell reads into docsRead and never writes the deprecated field', () => {
    const authored: AuthoredScratch = { session: 'session_01SH', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }
    const entry = stitch(authored, extractTrace(withCwd(bash('cat GLOSSARY.md', CONTEXT)), process.env, index))
    expect(entry.docsRead).toEqual([{ path: 'GLOSSARY.md', reason: DERIVED_REASON }])
    expect('docsReadViaShell' in entry).toBe(false)
    expect(validateEntry(entry).ok).toBe(true)
  })

  it('lists a doc read both ways once', () => {
    const records = withCwd(bash('cat GLOSSARY.md', CONTEXT))
    records.push({
      type: 'assistant',
      timestamp: '2026-08-29T10:01:00.000Z',
      message: { model: 'claude-opus-5', content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/repo/GLOSSARY.md' } }] },
    })
    const authored: AuthoredScratch = { session: 'session_01SH', goal: 'g', status: 'completed', outcome: 'o', summary: 's', frictions: [] }
    expect(stitch(authored, extractTrace(records, process.env, index)).docsRead).toEqual([{ path: 'GLOSSARY.md', reason: DERIVED_REASON }])
  })

  describe('the author-time advisory (shellReadScanOf)', () => {
    it('credits each path to the command and transcript whose output showed it, the session before a subagent', () => {
      const scan = shellReadScanOf(withCwd(bash('head GLOSSARY.md', CONTEXT)), [sub(bash('cat GLOSSARY.md', CONTEXT), bash('cat docs/agents/domain.md', DOMAIN))], { docIndex: index })
      expect([...scan.provenance]).toEqual([
        ['GLOSSARY.md', { command: 'head GLOSSARY.md', source: 'this session' }],
        ['docs/agents/domain.md', { command: 'cat docs/agents/domain.md', source: 'subagent: Triage #1' }],
      ])
      expect(scan.paths).toEqual(['GLOSSARY.md', 'docs/agents/domain.md'])
    })

    it('explains, from the command text, why a doc a command named was not credited', () => {
      const scan = shellReadScanOf(withCwd(
        bash('cat foo.txt > docs/agents/new.md'),
        bash('ls docs/agents/guards.md', 'docs/agents/guards.md'),
        bash('sed -n 1,5p docs/agents/domain.md 2>/dev/null | head', '(Bash completed with no output)'),
      ), [], { docIndex: index })
      expect(scan.paths).toEqual([])
      expect(scan.nearMisses.map((m) => [m.path, m.rule])).toEqual([
        ['docs/agents/domain.md', 'named by the command, but its output showed too little of this doc'],
        ['docs/agents/new.md', 'redirect target: written, not read'],
        ['docs/agents/guards.md', 'not a reader command'],
      ])
    })

    it('does not explain a glob or loop away when the output credited the command: those are never why a doc is missing', () => {
      const scan = shellReadScanOf(withCwd(bash('for f in docs/agents/*.md; do cat "$f"; done', GUARDS)), [], { docIndex: index })
      expect(scan.paths).toEqual(['docs/agents/guards.md'])
      expect(scan.nearMisses).toEqual([])
    })

    it('never calls a credited path a near-miss, under any spelling and from any record set', () => {
      const scan = shellReadScanOf(withCwd(bash('cat docs/agents/guards.md', GUARDS)), [sub(bash('echo ./docs/agents/guards.md', './docs/agents/guards.md'))], { docIndex: index })
      expect(scan.paths).toEqual(['docs/agents/guards.md'])
      expect(scan.nearMisses).toEqual([])
    })

    it('follows a "Full output saved to" pointer and matches the saved file (#1723)', () => {
      const saved = join(mkdtempSync(join(tmpdir(), 'persisted-')), 'out.txt')
      writeFileSync(saved, GUARDS)
      const preview = `Output too large. Full output saved to: ${saved}\n\nPreview:\n# Guards`
      const scan = shellReadScanOf(withCwd(bash('cat docs/agents/guards.md', preview)), [], { docIndex: index })
      expect(scan.paths).toEqual(['docs/agents/guards.md'])
    })

    it('drops the unshown near-miss for a doc absent from the checkout: no output could credit it', () => {
      const scan = shellReadScanOf(withCwd(bash('cat docs/agents/branch-only.md', '(Bash completed with no output)')), [], { docIndex: index })
      expect(scan.nearMisses).toEqual([])
    })

    it('keeps the near-miss for a symlinked .claude/skills path whose canonical doc is in the checkout', () => {
      const idx = buildDocLineIndex([{ path: '.agents/skills/foo/notes.md', text: '# Foo skill\n\nA distinctive line about the foo skill workflow.' }])
      const scan = shellReadScanOf(withCwd(bash('cat .claude/skills/foo/notes.md', '(Bash completed with no output)')), [], { docIndex: idx })
      expect(scan.nearMisses).toHaveLength(1)
    })

    it('names the cd-resolved path in a near-miss, so the agent recognizes which file went unshown (#1454)', () => {
      const scan = shellReadScanOf(withCwd(bash('cd /repo/layers/tinkerfund; cat GLOSSARY.md', '(Bash completed with no output)')), [], { docIndex: index })
      expect(scan.paths).toEqual([])
      expect(scan.nearMisses.map((m) => m.path)).toEqual(['layers/tinkerfund/GLOSSARY.md'])
    })
  })

  describe('the filesystem index (loadDocLineIndex)', () => {
    it('indexes this repo\'s instruction docs and never a sink', () => {
      const repoRoot = join(import.meta.dirname, '../..')
      const idx = loadDocLineIndex(repoRoot)
      const docs = new Set(idx.byLine.values())
      expect(docs.has('GLOSSARY.md')).toBe(true)
      expect(docs.has('docs/agents/guards.md')).toBe(true)
      expect(docs.has('.agents/skills/log-session/SKILL.md')).toBe(true)
      expect([...docs].some((d) => d.startsWith('.claude/') || d.endsWith('CLAUDE.md') || d === 'README.md')).toBe(false)
      const real = extractTrace(withCwd(bash('cat GLOSSARY.md', readFileSync(join(repoRoot, 'GLOSSARY.md'), 'utf8'))), process.env, idx)
      expect(real.docsReadViaShell).toEqual(['GLOSSARY.md'])
    })

    it('treats every other file in the checkout as a sink, so a code line a doc quotes never credits the doc', () => {
      // StatTile.vue's token lines are quoted in docs/agents/tenant-layers.md;
      // a Skill Inventory entry's `name:` line matches its SKILL.md frontmatter.
      const repoRoot = join(import.meta.dirname, '../..')
      const idx = loadDocLineIndex(repoRoot)
      for (const file of ['layers/journal/app/components/journal/StatTile.vue', 'layers/journal/content/current/skills/resolving-merge-conflicts.yml']) {
        const trace = extractTrace(withCwd(bash(`cat ${file}`, readFileSync(join(repoRoot, file), 'utf8'))), process.env, idx)
        expect(trace.docsReadViaShell, file).toEqual([])
      }
    })

    it('skips .throwaway, so a repo copy there never turns a real doc line into a sink line', () => {
      const root = mkdtempSync(join(tmpdir(), 'doc-index-'))
      for (const d of ['docs', '.throwaway/c/docs']) mkdirSync(join(root, d), { recursive: true })
      for (const f of ['docs/a.md', '.throwaway/c/docs/a.md']) writeFileSync(join(root, f), 'A sufficiently long and distinctive line of doc prose.\n')
      expect(new Set(loadDocLineIndex(root).byLine.values())).toEqual(new Set(['docs/a.md']))
    })
  })
})

describe('findLatestTranscript', () => {
  const plant = (cwd: string, names: string[]): string => {
    const home = mkdtempSync(join(tmpdir(), 'trace-home-'))
    const dir = join(home, '.claude', 'projects', cwd.replace(/[/.]/g, '-'))
    mkdirSync(dir, { recursive: true })
    for (const n of names) writeFileSync(join(dir, n), '{}')
    return home
  }

  it('encodes the cwd the way the harness store does', () => {
    const home = plant('/home/user/terrarium', ['a.jsonl'])
    expect(findLatestTranscript('/home/user/terrarium', home)).toBe(
      join(home, '.claude', 'projects', '-home-user-terrarium', 'a.jsonl'),
    )
  })

  it('returns undefined rather than throwing when there is nothing to find', () => {
    expect(findLatestTranscript('/repo', undefined)).toBeUndefined()
    expect(findLatestTranscript('/nope', plant('/repo', ['a.jsonl']))).toBeUndefined()
    expect(findLatestTranscript('/repo', plant('/repo', []))).toBeUndefined()
  })

  it('ignores the subagents subdirectory, which is not a session transcript', () => {
    const home = plant('/repo', ['a.jsonl'])
    mkdirSync(join(home, '.claude', 'projects', '-repo', 'a', 'subagents'), { recursive: true })
    expect(findLatestTranscript('/repo', home)).toContain('a.jsonl')
  })
})

describe('openedPrWithoutClose() (#4164)', () => {
  const use = (name: string, input: Record<string, unknown>) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id: name, name, input }] } })
  const bash = (command: string) => use('Bash', { command })
  const close = use('Skill', { skill: 'close-session' })
  const opened = use('mcp__github__create_pull_request', { title: 't' })

  it('is true once a PR opened and close-session has not run since', () => {
    expect(openedPrWithoutClose([opened])).toBe(true)
    expect(openedPrWithoutClose([bash('gh api -X POST repos/o/r/pulls -f title=t')])).toBe(true)
    expect(openedPrWithoutClose([opened, close, opened])).toBe(true)
    for (const cmd of [
      'gh api --method POST repos/o/r/pulls -f title=t',
      'gh api --method=POST repos/o/r/pulls',
      'gh api repos/o/r/pulls -f title=t',
      'gh api "repos/o/r/pulls" -XPOST',
      'gh api repos/o/r/pulls -X POST -f title=t -f head=h',
    ]) expect(openedPrWithoutClose([bash(cmd)]), cmd).toBe(true)
  })

  it('counts a close-session slash command as a close', () => {
    const slash = { type: 'user', message: { content: '<command-name>/close-session</command-name>' } }
    expect(openedPrWithoutClose([opened, slash])).toBe(false)
  })

  it('ignores a PR-opening call whose result is an error', () => {
    const failed = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'mcp__github__create_pull_request', is_error: true, content: 'x' }] } }
    expect(openedPrWithoutClose([opened, failed])).toBe(false)
  })

  it('is false after close-session', () => {
    expect(openedPrWithoutClose([opened, close])).toBe(false)
  })

  it('is false for a session that opened no PR', () => {
    expect(openedPrWithoutClose([])).toBe(false)
    expect(openedPrWithoutClose([bash('gh api repos/o/r/pulls/5/reviews'), bash('gh api repos/o/r/pulls'), bash('gh api repos/o/r/pullsx -X POST'), bash('gh api repos/o/r/pulls/5 -X POST')])).toBe(false)
  })
})
