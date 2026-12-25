// Unit tests for the harvest helper's pure core: key rendering and parsing, the
// harvested-state scan, entry ordering, and the before/after-posting checks.
// The IO shell (GitHub listing, files) is exercised by running the script.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { root } from '../../../../../scripts/lib/cli.ts'
import { decodeHtmlEntities } from '../../../../../scripts/lib/github-client.ts'
import {
  BODY_LIMIT,
  NOTE,
  REQUIRED_HEADINGS,
  authoredOf,
  blockOutput,
  buildEntries,
  checkBody,
  checkClusters,
  clusterCounts,
  comparePosted,
  entryKey,
  digestReport,
  droppedList,
  harvestedState,
  issuesPath,
  loadIssues,
  noteTexts,
  parseKeys,
  pastRuns,
  productDecisions,
  renderBlock,
  renderList,
  rulingFiles,
  summaryOf,
  type Entry,
} from '../../scripts/harvest.ts'

const SESSION = 'session_013zxzeAAAAAAAAAAAAAAAAAA'
const UUID = 'fd29c728-8222-4915-94ab-25776442397b'
const NOW = Date.parse('2026-11-11T12:00:00Z')
const DAY = 86_400_000

const log = (over: Record<string, unknown>) => ({
  file: `${over.session}.yml`,
  data: { session: SESSION, startedAt: '2026-11-10T09:00:00Z', endedAt: '2026-11-10T10:00:00Z', goal: 'g', outcome: 'o', prs: [], frictions: [], ...over },
})
const noState = { keys: new Set<string>(), bySession: new Map<string, number[]>() }

describe('entryKey() and parseKeys()', () => {
  it('hashes whitespace-flattened text, so a re-wrapped entry keeps its key', () => {
    expect(entryKey(SESSION, 'idea', 'add   a\nlink checker')).toBe(entryKey(SESSION, 'idea', 'add a link checker'))
    expect(entryKey(SESSION, 'idea', 'a')).toMatch(/^session_\S+ idea [0-9a-f]{8}$/)
  })

  it('round-trips a rendered line, for a session id and a UUID', () => {
    for (const id of [SESSION, UUID]) {
      const key = entryKey(id, 'learning', 'x')
      expect(parseKeys(`prose\nHarvested: ${key}\nmore`)).toEqual([key])
    }
  })

  it('survives HTML-entity decoding unchanged', () => {
    const line = `Harvested: ${entryKey(UUID, 'idea', 'a & b <c> "d"')}`
    expect(decodeHtmlEntities(line)).toBe(line)
  })

  it('reads CRLF bodies and ignores trailing spaces', () => {
    const key = entryKey(SESSION, 'idea', 'x')
    expect(parseKeys(`a\r\nHarvested: ${key}  \r\nb\r\n`)).toEqual([key])
  })

  it('ignores a line that is not whole, or has a malformed key', () => {
    const key = entryKey(SESSION, 'idea', 'x')
    expect(parseKeys(`see Harvested: ${key}\nHarvested: ${key} extra\nHarvested: ${SESSION} idea XYZ12345`)).toEqual([])
  })
})

describe('harvestedState()', () => {
  it('collects keys from any body and the issues naming each session', () => {
    const a = entryKey(SESSION, 'idea', 'a')
    const b = entryKey(SESSION, 'learning', 'b')
    const state = harvestedState([
      { number: 5, body: `Harvested: ${a}` },
      { number: 9, body: `Harvested: ${b}\nHarvested: ${a}` },
      { number: 11, body: null },
    ])
    expect([...state.keys].sort()).toEqual([a, b].sort())
    expect(state.bySession.get(SESSION)).toEqual([5, 9])
  })
})

describe('noteTexts()', () => {
  it('keeps both kinds of an internal log', () => {
    expect(noteTexts({ ideas: ['i'], learnings: ['l'] })).toEqual([
      { kind: 'idea', text: 'i' },
      { kind: 'learning', text: 'l' },
    ])
  })

  it('drops the learnings of an external log (ADR-0009)', () => {
    expect(noteTexts({ external: true, ideas: ['i'], learnings: ['l'] })).toEqual([{ kind: 'idea', text: 'i' }])
  })

  it('drops blank entries', () => {
    expect(noteTexts({ ideas: ['  ', 'real'] })).toEqual([{ kind: 'idea', text: 'real' }])
  })
})

describe('buildEntries()', () => {
  const since = NOW - 28 * DAY

  it('keeps only logs that ended in the window and skips scheduled-run triggers', () => {
    const { entries } = buildEntries(
      [
        log({ session: 'session_in', ideas: ['in'] }),
        log({ session: 'session_old', endedAt: '2026-09-01T00:00:00Z', ideas: ['old'] }),
        ...['harvest', 'audit-skills'].map((trigger) => log({ session: `session_${trigger}`, trigger, ideas: ['x'] })),
        log({ session: 'session_other', trigger: 'digest', ideas: ['kept'] }),
        log({ session: 'session_visit', trigger: 'visitor-loop', ideas: ['visited'] }),
      ],
      noState,
      since,
    )
    expect(entries.map((e) => e.session).sort()).toEqual(['session_in', 'session_other', 'session_visit'])
  })

  it('carries the session start, falling back to its end when the log has none', () => {
    const { entries } = buildEntries(
      [log({ session: 'session_a', ideas: ['a'] }), log({ session: 'session_b', startedAt: null, ideas: ['b'] })],
      noState,
      since,
    )
    const start = (s: string) => entries.find((e) => e.session === s)!.startedAt
    expect(start('session_a')).toBe('2026-11-10T09:00:00.000Z')
    expect(start('session_b')).toBe('2026-11-10T10:00:00.000Z')
  })

  it('keeps only the requested kind, and does not count the other as harvested', () => {
    const logs = [log({ ideas: ['i'], learnings: ['l'] })]
    expect(buildEntries(logs, noState, since, ['idea']).entries.map((e) => e.kind)).toEqual(['idea'])
    expect(buildEntries(logs, noState, since, ['learning']).entries.map((e) => e.kind)).toEqual(['learning'])
    expect(buildEntries(logs, noState, since).entries).toHaveLength(2)
    const taken = { keys: new Set([entryKey(SESSION, 'learning', 'l')]), bySession: new Map<string, number[]>() }
    expect(buildEntries(logs, taken, since, ['idea']).skippedHarvested).toBe(0)
  })

  it('skips a log with no session id: its key could not be parsed back', () => {
    expect(buildEntries([log({ session: '', ideas: ['x'] })], noState, since).entries).toEqual([])
  })

  it('skips harvested entries and counts them', () => {
    const key = entryKey(SESSION, 'idea', 'done')
    const { entries, skippedHarvested } = buildEntries(
      [log({ ideas: ['done', 'new'] })],
      { keys: new Set([key]), bySession: new Map([[SESSION, [3]]]) },
      since,
    )
    expect(entries.map((e) => e.text)).toEqual(['new'])
    expect(skippedHarvested).toBe(1)
    expect(entries[0]!.sameSession).toEqual([3])
  })

  it('ranks newest first whatever Friction its session logged, and alternates kinds', () => {
    const { entries } = buildEntries(
      [
        log({ session: 'session_a', endedAt: '2026-11-09T00:00:00Z', ideas: ['a-idea'], learnings: ['a-learn'] }),
        log({ session: 'session_b', endedAt: '2026-11-10T00:00:00Z', ideas: ['b-idea'] }),
        log({ session: 'session_c', endedAt: '2026-11-01T00:00:00Z', ideas: ['c-idea'], frictions: [{ severity: 'major' }] }),
      ],
      noState,
      since,
    )
    // ideas by recency: b, a, c (a major Friction does not lift c); learnings: a. Alternating, then the rest.
    expect(entries.map((e) => e.text)).toEqual(['b-idea', 'a-learn', 'a-idea', 'c-idea'])
    expect(entries.map((e) => e.n)).toEqual([1, 2, 3, 4])
  })
})

describe('renderList()', () => {
  const entry = (over: Partial<Entry>): Entry => ({
    n: 1,
    key: 'k',
    line: 'l',
    kind: 'idea',
    session: 'session_a',
    file: 'layers/journal/content/current/sessions/a.yml',
    startedAt: '2026-11-09T01:23:55.000Z',
    endedAt: '2026-11-09T02:15:16.000Z',
    goal: 'The goal',
    outcome: 'The outcome',
    prs: ['2994', '2995'],
    text: 'The idea text',
    sameSession: [],
    ...over,
  })

  it('carries everything the relevance checks read, so none needs a lookup in the JSON', () => {
    const out = renderList([entry({ sameSession: [3074, 3070] })])
    for (const needle of ['session_a', '2026-11-09T01:23:55.000Z', 'prs 2994,2995', 'goal: The goal', 'outcome: The outcome', 'sessions/a.yml', '1 idea 2026-11-09', '#3074,#3070', 'The idea text']) {
      expect(out).toContain(needle)
    }
  })

  it('prints a session header once, before its first entry, and keeps the entry order', () => {
    const out = renderList([entry({ n: 1 }), entry({ n: 2, session: 'session_b' }), entry({ n: 3, kind: 'learning' })]).split('\n')
    expect(out.filter((l) => l.startsWith('S')).map((l) => l.slice(0, 12))).toEqual(['S1 session_a', 'S2 session_b'])
    expect(out.filter((l) => /^\d/.test(l)).map((l) => l.slice(0, 3))).toEqual(['1 i', '2 i', '3 l'])
    expect(out[1]).toContain('S1')
    expect(out[4]).toContain('S1')
  })

  it('shows - for a session with no PRs and adds nothing when no issue names the session', () => {
    const out = renderList([entry({ prs: [] })])
    expect(out).toContain('prs - |')
    expect(out).not.toContain('same session in issues')
  })
})

describe('checkBody() and comparePosted()', () => {
  const key = entryKey(SESSION, 'idea', 'x')
  const emitted = new Set([key])
  const entry = { line: `Harvested: ${key}` } as Entry
  const good = [
    '🤖 [Claude](https://claude.ai/code/session_x)',
    '',
    'Agent seedling from harvest, not approved.',
    '',
    renderBlock([entry]),
    '',
    ...REQUIRED_HEADINGS.flatMap((h) => [h, h === '## Sources' ? 'session_x.yml' : 'Text.', '']),
  ].join('\n')

  it('renders the note and the key lines', () => {
    expect(renderBlock([entry])).toBe(`${NOTE}\nHarvested: ${key}`)
  })

  it('accepts a well-formed body', () => {
    expect(checkBody(good, emitted, 'Seedling: x')).toEqual([])
  })

  it('rejects a missing key, a malformed key and a key the extract did not emit', () => {
    expect(checkBody('Agent seedling\n' + NOTE, emitted)).toContain('no Harvested: key line')
    expect(checkBody(good + '\nHarvested: oops', emitted).join()).toContain('malformed key line')
    expect(checkBody(good.replace(key, entryKey(SESSION, 'idea', 'other')), emitted).join()).toContain('not emitted by this run')
  })

  it('rejects a missing note or banner and a key outside the block', () => {
    expect(checkBody(good.replace(NOTE, 'Keys:'), emitted).join()).toContain('missing the line')
    expect(checkBody(good.replace('Agent seedling', 'Something'), emitted).join()).toContain('no banner')
    expect(checkBody(good + `\n\nHarvested: ${key}`, emitted).join()).toContain('one block')
  })

  it('rejects a body missing a template section, so the owner is not sent into the repo', () => {
    for (const h of REQUIRED_HEADINGS) expect(checkBody(good.replace(h, 'Other'), emitted)).toEqual([`missing the section "${h}"`])
  })

  it('rejects a session id in the prose but allows one under Sources, in the header and in the key block', () => {
    expect(checkBody(good.replace('## The idea\nText.', `## The idea\nSee ${SESSION}.`), emitted)).toEqual([
      'names a session id outside Sources: say its date and what it was doing',
    ])
    expect(checkBody(good.replace('## Sources\nsession_x.yml', `## Sources\n${SESSION}.yml`), emitted)).toEqual([])
  })

  it('rejects a placeholder file name, and Sources without a .yml log unless the body is a retro', () => {
    expect(checkBody(good.replace('## The idea\nText.', '## The idea\nSee b1.md.'), emitted)).toEqual([
      'names a placeholder file like b1.md: name the real file',
    ])
    // The token as a run wrote it (#4181).
    expect(checkBody(good.replace('session_x.yml', 'x.yml b1.md0'), emitted)).toEqual([
      'names a placeholder file like b1.md: name the real file',
    ])
    expect(checkBody(good.replace('session_x.yml', 'Text.'), emitted)).toEqual(['Sources names no session log (.yml file)'])
  })

  it('rejects a bare angle-bracket span in the body or title, but not one in code', () => {
    const bare = (text: string) => checkBody(good.replace('## The idea\nText.', `## The idea\n${text}`), emitted, 'Seedling: x')
    expect(bare('Reports "link text of <page>".').join()).toContain('bare angle-bracket span <page> in the body')
    expect(bare('Reports `of <page>` in code.')).toEqual([])
    expect(bare('A fence:\n```\n<page>\n```')).toEqual([])
    expect(checkBody(good, emitted, 'Seedling: a <b> c').join()).toContain('in the title')
  })

  it('lists in body-template.md the same headings check-body requires', () => {
    const template = readFileSync(new URL('../../body-template.md', import.meta.url), 'utf8')
    expect([...template.matchAll(/`(## [^`]+)`/g)].map((m) => m[1])).toEqual(REQUIRED_HEADINGS)
  })

  it('rejects a wrong title and an oversize body', () => {
    expect(checkBody(good, emitted, 'Idea: x')).toContain('title must start with "Seedling:"')
    expect(checkBody(good + 'x'.repeat(BODY_LIMIT), emitted).join()).toContain('over')
  })

  it('compares stored keys with the checked file', () => {
    expect(comparePosted(good, good)).toEqual([])
    expect(comparePosted(good.replace(key, ''), good)).toEqual([`stored body lacks key: ${key}`])
    expect(comparePosted(good + `\nHarvested: ${entryKey(UUID, 'idea', 'z')}`, good)).toHaveLength(1)
  })
})

describe('blockOutput(), authoredOf() and summaryOf()', () => {
  it("keeps stdout the pasteable block and sends each session's authored fields, once, to stderr", () => {
    const e = (session: string, n: number) => ({ session, file: `${session}.yml`, line: `Harvested: ${session} idea 0000000${n}` }) as Entry
    const read = (file: string) => `goal: G ${file[8]}\nsummary: Did ${file[8]!.toUpperCase()}.\ntoolCounts: {Bash: 3}\n`
    const entries = [e('session_a', 1), e('session_a', 2), e('session_b', 3)]
    expect(blockOutput(entries, read)).toEqual({
      out: renderBlock(entries),
      err: 'Session session_a:\ngoal: G a\nsummary: Did A.\n\nSession session_b:\ngoal: G b\nsummary: Did B.',
    })
  })

  it('reads goal, outcome, summary, frictions, ideas and learnings, and no trace field', () => {
    const yaml = [
      'goal: g',
      'outcome: o',
      'summary: >',
      '  Did',
      '  it.',
      'durationSec: 5',
      'filesEdited: [a.ts]',
      'frictions:',
      '  - {description: slow, solution: cache, severity: minor}',
      '  - {description: odd, solution: "", severity: nit}',
      'ideas: [i1]',
      'learnings: [l1, l2]',
    ].join('\n')
    expect(authoredOf(yaml)).toBe(
      'goal: g\noutcome: o\nsummary: Did it.\nfrictions:\n- slow; solution: cache\n- odd\nideas:\n- i1\nlearnings:\n- l1\n- l2',
    )
  })

  it('reads the summary of a log, and nothing when it is missing or not text', () => {
    expect(summaryOf('goal: g\nsummary: >\n  Did\n  it.\n')).toBe('Did it.')
    expect(summaryOf('goal: g\n')).toBe('')
    expect(summaryOf('summary: [a]\n')).toBe('')
  })

  it('reads nothing from a log that is empty or whose fields are not text', () => {
    expect(authoredOf('')).toBe('')
    expect(authoredOf('summary: [a]\nfrictions: []\n')).toBe('')
  })
})

describe('retro key', () => {
  const retro = `Harvested: ${SESSION} retro`
  const body = (keys: string[]) => ['🤖 x', 'Agent seedling from harvest.', NOTE, ...keys, '', ...REQUIRED_HEADINGS.flatMap((h) => [h, 'T.', ''])].join('\n')

  it('parses and passes check-body without an extract entry, when alone', () => {
    expect(parseKeys(retro)).toEqual([`${SESSION} retro`])
    expect(checkBody(body([retro]), new Set(), 'Seedling: retro on harvest')).toEqual([])
  })

  it('rejects a retro key beside an entry key', () => {
    const key = entryKey(SESSION, 'idea', 'x')
    expect(checkBody(body([`Harvested: ${key}`, retro]), new Set([key]))).toContain('a retro Seedling carries its retro key alone')
  })

  it('rejects a retro key under a title that is not a retro title', () => {
    expect(checkBody(body([retro]), new Set(), 'Seedling: retro on harvest')).toEqual([])
    for (const title of ['Seedling: a new idea', 'Seedling: retrofit it', undefined]) expect(checkBody(body([retro]), new Set(), title).join()).toContain('"Seedling: retro"')
  })
})

describe('checkClusters()', () => {
  const ns = new Map([[1, 'a'], [2, 'b'], [3, 'b']])
  const nine = new Map(Array.from({ length: 9 }, (_, i) => [i + 1, i % 2 ? 'b' : 'a'] as const))
  // Gives each cluster its own pair of entries, and the last entry to `rest`.
  const spread = (clusters: string[]) =>
    clusters.map((c, i) => c.replace('entries: 1, 2', `entries: ${2 * i + 1}, ${2 * i + 2}`)).join('')
  const passed = (label: string, extra = '') =>
    `## c\nlabel: ${label}\nentries: 1, 2\nsessions: 2\nworth: two sessions hit it\nunbuilt: read x.ts\nunfiled: no match, title filter\nunrejected: none\nledger: none\nunacted: prs empty\n${extra}`
  const open = (label: string, extra = '') => `${passed(label, extra)}refuter: read x.ts, it stands\nverdict: open\n`
  const rest = '## d\nlabel: workflow\nentries: 3\nsessions: 1\nledger: entry z\nverdict: dropped ledger\n'

  it('accepts open product and workflow clusters, and a drop naming its failed test', () => {
    const four = new Map([[1, 'a'], [2, 'b'], [3, 'a'], [4, 'b'], [5, 'b']])
    const text = spread([open('product'), open('workflow', 'simplifying: retires y\n')]) + rest.replace('entries: 3', 'entries: 5')
    expect(checkClusters(text, four)).toEqual([])
  })

  it('refuses a missing field, a drop with no test, an unknown entry and an empty record', () => {
    expect(checkClusters(open('workflow') + rest, ns)).toEqual(['cluster 1: no "simplifying:" evidence'])
    expect(checkClusters(rest.replace(' ledger\n', '\n'), ns).join()).toContain('verdict must be')
    expect(checkClusters(open('product').replace('1, 2', '9'), ns).join()).toContain('comma-separated entry numbers')
    expect(checkClusters(open('product').replace('sessions: 2', 'sessions: 5'), ns).join()).toContain('found 2 distinct sessions')
    expect(checkClusters('nothing', ns)).toEqual(['no "## " cluster blocks'])
  })

  it('refuses a simplifying drop of a product cluster', () => {
    expect(checkClusters('## d\nlabel: product\nentries: 1\nsessions: 1\nsimplifying: s\nverdict: dropped simplifying\n', ns).join()).toContain('for workflow clusters')
  })

  it.each(['worth', 'refuter'])('refuses an open cluster with no %s evidence', (test) => {
    const text = open('product').replace(new RegExp(`^${test}:.*\\n`, 'm'), '')
    expect(checkClusters(text + rest, ns)).toEqual([`cluster 1: no "${test}:" evidence`])
  })

  it('accepts an addition to an open Seedling on the tests up to unfiled', () => {
    const adds = '## c\nlabel: product\nentries: 1, 2\nsessions: 2\nworth: w\nunbuilt: u\nunfiled: #12 covers it\nverdict: adds #12\n'
    expect(checkClusters(adds + rest, ns)).toEqual([])
    expect(checkClusters(adds.replace('worth: w\n', '') + rest, ns)).toEqual(['cluster 1: no "worth:" evidence'])
  })

  it('allows three open clusters, and a waiting one only once they are taken', () => {
    const waiting = `${passed('product')}verdict: waiting\n`
    const last = rest.replace('entries: 3', 'entries: 9')
    const record = (...clusters: string[]) => checkClusters(spread(clusters) + last, nine)
    const o = open('product')
    expect(record(o, o, o, waiting)).toEqual([])
    expect(record(o, o, o, o)).toEqual(['4 open clusters; a run files at most 3, the rest are waiting'])
    expect(record(o, o, waiting, waiting)).toEqual(['a cluster is waiting while only 2 of 3 places are taken'])
  })

  it('refuses an entry in two clusters', () => {
    expect(checkClusters(open('product') + open('product') + rest, ns)).toEqual(['cluster 2: entries 1, 2 are already in another cluster'])
  })

  it('refuses a record that leaves an entry out', () => {
    expect(checkClusters(open('product'), ns)).toEqual(['no cluster holds entries 3'])
  })
})

describe('droppedList()', () => {
  it('names each dropped cluster with the test it failed, and no other verdict', () => {
    const c = (name: string, verdict: string) => `## ${name}\nlabel: product\nverdict: ${verdict}\n`
    const text = `# Checks\n${c('Glow on hover', 'dropped unbuilt')}${c('Feed', 'open')}${c('Dark mode', 'adds #12')}${c('Typo', 'dropped worth')}`
    expect(droppedList(text)).toEqual(['- Glow on hover: dropped unbuilt', '- Typo: dropped worth'])
  })
})

describe('clusterCounts()', () => {
  it('counts a refuted cluster as passed and dropped, and an addition as checked only', () => {
    const verdicts = ['open', 'waiting', 'adds #12', 'dropped refuter', 'dropped worth', 'dropped unbuilt']
    const text = `# Checks\n${verdicts.map((v, i) => `## c${i}\nverdict: ${v}\n`).join('')}`
    expect(clusterCounts(text)).toBe('clusters: 6 checked, 3 passed (1 then refuted), 3 dropped in all')
  })
})

describe('digestReport()', () => {
  const sources = {
    rulings: [{ file: 'a.md', text: '# T\n\n- No RSS feeds.' }],
    issues: [
      { number: 7, title: 'Seedling: add a feed', body: null, state: 'closed', state_reason: 'not_planned' },
      { number: 9, title: 'Other', body: null, state: 'open' },
      { number: 8, title: 'Footer', body: null, state: 'closed', state_reason: 'completed' },
    ],
    frictions: [{ file: 'f1.yml', summary: 'Agents miss a step' }, { file: 'f2.yml', summary: 'unrelated' }],
    pastRuns: [{ file: 'r1.yml', summary: 'Dropped a glow, unbuilt' }],
  }

  it('prints every ruling line, every issue newest first with its state and close reason, every ledger summary and every past run', () => {
    expect(digestReport(sources)).toBe(
      [
        'rulings:',
        'a.md:1: # T',
        'a.md:3: - No RSS feeds.',
        'tracker:',
        '#9 open: Other',
        '#8 closed completed: Footer',
        '#7 closed not_planned: Seedling: add a feed',
        'ledger:',
        'f1.yml: Agents miss a step',
        'f2.yml: unrelated',
        'past harvest runs:',
        'r1.yml: Dropped a glow, unbuilt',
      ].join('\n'),
    )
  })

  it("prints the whole first paragraph of 'The idea' under each open Seedling, and nothing for other issues", () => {
    const body = (idea: string) => `Banner.\r\n\r\n## The idea\r\n\r\n${idea}\r\n\r\nSecond paragraph.\r\n\r\n## Why it matters\r\n\r\nText.`
    const issues = [
      { number: 1, title: 'Seedling: open', body: body('Add a feed.\r\nIt lists new pages.'), state: 'open' },
      { number: 2, title: 'Seedling: closed', body: body('Closed idea.'), state: 'closed', state_reason: 'not_planned' },
      { number: 3, title: 'Not one', body: body('Other idea.'), state: 'open' },
      { number: 4, title: 'Seedling: no heading', body: 'Text.', state: 'open' },
      { number: 5, title: 'Seedling: empty section', body: '## The idea\n\n## Why it matters\n\nText.', state: 'open' },
    ]
    const out = digestReport({ ...sources, issues })
    expect(out.slice(out.indexOf('tracker:'), out.indexOf('ledger:'))).toBe(
      [
        'tracker:',
        '#5 open: Seedling: empty section',
        '#4 open: Seedling: no heading',
        '#3 open: Not one',
        '#2 closed not_planned: Seedling: closed',
        '#1 open: Seedling: open',
        '  Add a feed. It lists new pages.',
        '',
      ].join('\n'),
    )
  })

  it('prints no cap: 300 issues all appear', () => {
    const issues = Array.from({ length: 300 }, (_, i) => ({ number: i + 1, title: 't', body: null, state: 'open' }))
    expect(digestReport({ ...sources, issues }).split('\n').filter((l) => l.startsWith('#'))).toHaveLength(300)
  })

  it('leaves out issues closed completed before the cutoff, and keeps every other kind', () => {
    const at = (closed_at: string) => ({ closed_at })
    const issues = [
      { number: 1, title: 'old done', body: null, state: 'closed', state_reason: 'completed', ...at('2026-01-01T00:00:00Z') },
      { number: 2, title: 'new done', body: null, state: 'closed', state_reason: 'completed', ...at('2026-12-01T00:00:00Z') },
      { number: 3, title: 'old rejected', body: null, state: 'closed', state_reason: 'not_planned', ...at('2026-01-01T00:00:00Z') },
      { number: 4, title: 'old dup', body: null, state: 'closed', state_reason: 'duplicate', ...at('2026-01-01T00:00:00Z') },
      { number: 5, title: 'open', body: null, state: 'open' },
      { number: 6, title: 'no date', body: null, state: 'closed', state_reason: 'completed' },
    ]
    const since = Date.parse('2026-11-10T00:00:00Z')
    const tracker = (s?: number) => digestReport({ ...sources, issues }, s).split('\n').filter((l) => l.startsWith('#')).map((l) => l.split(':')[0])
    expect(tracker(since)).toEqual(['#6 closed completed', '#5 open', '#4 closed duplicate', '#3 closed not_planned', '#2 closed completed'])
    expect(tracker()).toHaveLength(6)
  })

  it('says a source is empty', () => {
    expect(digestReport({ rulings: [], issues: [], frictions: [], pastRuns: [] })).toBe('rulings:\n  (none)\ntracker:\n  (none)\nledger:\n  (none)\npast harvest runs:\n  (none)')
  })
})

describe('pastRuns()', () => {
  it('keeps the summaries of harvest runs that ended in the window', () => {
    const logs = [
      log({ session: 'a', trigger: 'harvest', summary: 'Dropped x' }),
      log({ session: 'b', trigger: 'harvest', summary: 'old', endedAt: '2026-10-01T00:00:00Z' }),
      log({ session: 'c', trigger: 'digest', summary: 'other' }),
    ]
    expect(pastRuns(logs, NOW - 7 * DAY)).toEqual([{ file: 'a.yml', summary: 'Dropped x' }])
  })
})

describe('productDecisions()', () => {
  it('keeps only the lines of the "## Product decisions" section, numbered as in the file', () => {
    const md = '# G\n- term\n## Product decisions\n- no plates (#1)\n## Next\n- other'
    expect(productDecisions(md)).toEqual('\n\n\n- no plates (#1)\n\n')
    expect(productDecisions('# G\n- term').trim()).toBe('')
  })
})

describe('rulingFiles()', () => {
  it('lists the fixed rulings files, the .out-of-scope files and one glossary per Tenant layer', () => {
    const dir = mkdtempSync(join(tmpdir(), 'harvest-rulings-'))
    mkdirSync(join(dir, '.out-of-scope'))
    writeFileSync(join(dir, '.out-of-scope', 'x.md'), '')
    mkdirSync(join(dir, 'layers', 'atlas'), { recursive: true })
    expect(rulingFiles(dir)).toEqual([
      '.out-of-scope/x.md',
      '.agents/skills/visitor-loop/decisions.md',
      '.agents/skills/glassbox-lesson/owner-decisions.md',
      'layers/atlas/GLOSSARY.md',
    ])
  })

  it('names only files that exist in the repo, so a moved rulings file fails here', () => {
    expect(rulingFiles(root).filter((f) => !existsSync(join(root, f)))).toEqual([])
  })
})

describe('loadIssues()', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harvest-issues-'))
  const extract = join(dir, 'extract.json')
  const fetchFresh = () => [{ n: 'fresh' }]

  it('reads the list saved next to the extract instead of fetching', () => {
    writeFileSync(issuesPath(extract), JSON.stringify([{ n: 'saved' }]))
    expect(loadIssues(extract, () => { throw new Error('fetched') })).toEqual([{ n: 'saved' }])
  })

  it('fetches when the saved list is absent or no extract is given', () => {
    expect(loadIssues(join(dir, 'other.json'), fetchFresh)).toEqual([{ n: 'fresh' }])
    expect(loadIssues(undefined, fetchFresh)).toEqual([{ n: 'fresh' }])
  })

  it('names the saved list <extract>.issues.json', () => {
    expect(issuesPath('/x/e.json')).toBe('/x/e.json.issues.json')
  })
})
