import { existsSync, globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { splitFrontmatter } from '../../../../scripts/lib/frontmatter.ts'
import { root } from '../../../../shared/expand.ts'
import glassbox from '../../tenant.config.ts'
import { glassboxCapitalisedTerms, glassboxCites, glassboxFewNextLinks, glassboxGlossaryWords, glassboxLengthProblems, glassboxJournalRoutes, glassboxLessonWords, glassboxLongLessons, glassboxLongText, glassboxOrphans, glassboxPageProblems, glassboxPageWarnings, glassboxRunWarnings, glassboxSitePath, glassboxTermCaseWarning, glassboxTermProblems, glassboxTerms, repoGit, type GlassboxGit, type GlassboxSite } from '../../page-checks.ts'

const rev = 'a'.repeat(40)
const expandTs = [
  'import { resolve } from "node:path"',
  '',
  'export function catalogFrom(cols) {',
  '  const out = {}',
  '  for (const col of cols) out[col.key] = col',
  '  return out',
  '}',
].join('\n')
const files: Record<string, string | string[]> = {
  'shared/expand.ts': `${expandTs}\n`,
  'layers/': ['blog', 'glassbox'],
  'docs/adr/': ['0004-objective-safety-gate.md'],
  'docs/adr/0004-objective-safety-gate.md': '# ADR-0004\n',
}
const commits: Record<string, { date: string; onMain: boolean }> = {
  [rev]: { date: '2026-10-14T23:03:14+00:00', onMain: true },
  ['b'.repeat(40)]: { date: '2026-10-14T01:00:00+00:00', onMain: false },
}
const fakeGit: GlassboxGit = {
  commit: (r) => commits[r],
  read: (r, path) => (r === rev ? files[path] : undefined),
}
const site: GlassboxSite = {
  pages: ['/t/glassbox/guide', '/t/glassbox/guide/nuxt-content/collections', '/t/glassbox/guide/terrarium-practice/gate', '/t/glassbox/guide/walkthroughs/from-file-to-browser', '/t/glassbox/drafts/zod/timestamps'],
  journal: ['/t/journal/current', '/t/journal/current/history', '/t/journal/current/skills'],
  terms: ['collection'],
  cites: { '/t/glassbox/guide/nuxt-content/collections': ['shared/expand.ts'] },
  titles: { '/t/glassbox/guide': 'Home', '/t/glassbox/guide/nuxt-content/collections': 'Collections', '/t/glassbox/guide/terrarium-practice/gate': 'The Gate', '/t/glassbox/drafts/zod/timestamps': 'Timestamps' },
}

const frontmatter = `---\ntitle: T\ndescription: D\nteaches: X\nrevision: '${rev}'\nrevisionDate: '2026-10-14'\n---\n`
const lesson = `${frontmatter}
Collections come from one manifest.

Know it? Skip to [In Terrarium](#in-terrarium).

## The concept

A :term[Collection] is one type of content.

Full reference: [Nuxt Content docs](https://content.nuxt.com/docs/collections/define)

## In Terrarium

Built in :file[shared/expand.ts]{lines="3-7"}, one per :file[layers/].

::excerpt{path="shared/expand.ts" lines="3-7"}
\`\`\`ts
export function catalogFrom(cols) {
  // …
  return out
}
\`\`\`
::

### Why it's built this way

- **A shared check.** Agents write most changes, so a check every PR must pass keeps mistakes off \`main\`. ADR-0004 (:file[docs/adr/0004-objective-safety-gate.md]).
- **One expansion step.** One expansion step turns a manifest into Collections, so a Tenant never writes them by hand. :file[shared/expand.ts].

### What to watch for

See ADR-0004, [how it works](/t/journal/current/history) and [the Skills](/t/journal/current/skills).
Inline code shows syntax: \`ADR-9999\`, \`[x](/t/journal/nope)\`.

Issues like https://github.com/feffef/terrarium/issues/1985 are fine.

## Try it in your project

\`\`\`ts
// an example, not an Excerpt: never checked
see github.com/feffef/terrarium/blob/main/x.ts and ADR-9999
\`\`\`

## Where next

- [The Gate](/t/glassbox/guide/terrarium-practice/gate)
`
const gateItem = '- [The Gate](/t/glassbox/guide/terrarium-practice/gate)\n'
const journalItem = '- [How it works](/t/journal/current/history)\n'
const walkthrough = `${frontmatter}
How a page opens.

## 1. The request arrives

It reaches the router. The router picks a page.

::lessons
[Collections](/t/glassbox/guide/nuxt-content/collections)
::

## 2. The page renders

The page reads \`shared/expand.ts\`, e.g. its keys, under "New here? Start. Go!". Then it renders.

\`\`\`ts
return \`out\`. // Not. A. Sentence.
\`\`\`

::lessons
:file[shared/expand.ts]
::

## Where next

- [Home](/t/glassbox/guide)
`

const problemsOf = (file: string, source: string, space = 'guide') => glassboxPageProblems(file, source, site, fakeGit, space)

describe('glassboxPageProblems on fixture pages', () => {
  it('passes a good Lesson, House rules and Self-improvement Lessons, Walkthrough and landing page', () => {
    expect(problemsOf('nuxt-content/01.collections.md', lesson)).toEqual([])
    expect(problemsOf('terrarium-practice/01.gate.md', lesson.replace(/^Full reference.*$/m, ''))).toEqual([])
    expect(problemsOf('self-improvement/01.gate.md', lesson.replace(/^Full reference.*$/m, ''))).toEqual([])
    expect(problemsOf('walkthroughs/from-file-to-browser.md', walkthrough)).toEqual([])
    expect(problemsOf('index.md', `${frontmatter}\nWelcome.\n`)).toEqual([])
  })

  it('counts no stray :lessons shown as code on a Lesson', () => {
    expect(problemsOf('nuxt-content/01.collections.md', lesson.replace('keeps mistakes off', 'keeps `:lessons[[Home](/t/glassbox/guide)]` off'))).not.toContainEqual(expect.stringContaining('chip block'))
  })

  it('lets the overview link pages only through :lessons chips', () => {
    const rows = `${frontmatter}\n- A bullet. :lessons[[Home](/t/glassbox/guide) · [History](/t/journal/current/history)]\n\nA paragraph.\n\n::lessons\n[Home](/t/glassbox/guide)\n::\n`
    expect(problemsOf('index.md', rows)).toEqual([])
    expect(problemsOf('index.md', `${rows}\nSee [Home](/t/glassbox/guide).\n`).join('\n')).toContain('overview links /t/glassbox/guide in its prose')
  })

  it.each([
    ['revision not on main', (s: string) => s.replace(rev, 'b'.repeat(40)), 'is not on main'],
    ['revisionDate off its commit', (s: string) => s.replace("'2026-10-14'", "'2026-10-13'"), 'is not the revision\'s date 2026-10-14'],
    ['a :file path missing at revision', (s: string) => s.replace(':file[layers/]', ':file[nowhere/]'), 'nowhere/ does not exist'],
    ['an ::excerpt path missing at revision', (s: string) => s.replace('path="shared/expand.ts"', 'path="shared/gone.ts"'), 'shared/gone.ts does not exist'],
    ['a lines range past the file end', (s: string) => s.replace('{lines="3-7"}', '{lines="3-8"}'), 'lines 3-8 do not fit its 7 lines'],
    ['an Excerpt not word for word', (s: string) => s.replace('  return out', '  return outs'), 'Excerpt of shared/expand.ts is not in the file'],
    ['an Excerpt outside its lines', (s: string) => s.replace('lines="3-7"}\n```', 'lines="1-5"}\n```'), 'Excerpt of shared/expand.ts is not in the file'],
    // Excerpt.vue numbers lines from both ends of `lines`, so the Excerpt must reach both.
    ['an Excerpt that starts after its lines start', (s: string) => s.replace('lines="3-7"}\n```', 'lines="2-7"}\n```'), 'Excerpt of shared/expand.ts is not in the file'],
    ['an Excerpt that ends before its lines end', (s: string) => s.replace('  return out\n}\n```', '  return out\n```'), 'Excerpt of shared/expand.ts is not in the file'],
    ['an Excerpt with no gap shorter than its lines', (s: string) => s.replace('  // …\n  return out\n}', '  const out = {}'), 'Excerpt of shared/expand.ts is not in the file'],
    ['an Excerpt out of order across a gap', (s: string) => s.replace('  // …\n  return out', '  return out\n  // …\n  const out = {}'), 'Excerpt of shared/expand.ts is not in the file'],
    // Excerpt.vue can't number a run between two gaps.
    ['an Excerpt with one range and two gaps', (s: string) => s.replace('  // …\n  return out', '  // …\n  for (const col of cols) out[col.key] = col\n  // …\n  return out'), 'has 2 gaps: give lines one range per run'],
    ['an Excerpt run off its range', (s: string) => s.replace('  // …\n  return out', '  // …\n  for (const col of cols) out[col.key] = col\n  // …\n  return out').replace('lines="3-7"}\n```', 'lines="3,4,6-7"}\n```'), 'does not match its ranges 3,4,6-7'],
    ['an Excerpt with fewer ranges than runs', (s: string) => s.replace('  // …\n  return out', '  // …\n  for (const col of cols) out[col.key] = col\n  // …\n  return out').replace('lines="3-7"}\n```', 'lines="3,6-7"}\n```'), 'does not match its ranges 3,6-7'],
    ['an Excerpt with ranges that open on a gap', (s: string) => s.replace('  // …\n  return out', '  // …\n  for (const col of cols) out[col.key] = col\n  // …\n  return out').replace('lines="3-7"}\n```ts\n', 'lines="3,5,6-7"}\n```ts\n  // …\n'), 'opens with a gap or has two in a row'],
    ['an Excerpt with ranges and two gaps in a row', (s: string) => s.replace('  // …\n  return out', '  // …\n  for (const col of cols) out[col.key] = col\n  // …\n  return out').replace('lines="3-7"}\n```', 'lines="3,5,6-7"}\n```').replace('  // …\n  return out', '  // …\n  // …\n  return out'), 'opens with a gap or has two in a row'],
    ['an Excerpt that ends on an open bracket', (s: string) => s.replace(/(lines="3)-7("\}\n```ts\nexport function catalogFrom\(cols\) \{\n)[^`]*/, '$1$2'), 'ends on an open bracket'],
    ['overlapping ranges', (s: string) => s.replace('  // …\n  return out', '  // …\n  for (const col of cols) out[col.key] = col\n  // …\n  return out').replace('lines="3-7"}\n```', 'lines="3,3-5,6-7"}\n```'), 'does not match its ranges 3,3-5,6-7'],
    ['descending ranges', (s: string) => s.replace('  // …\n  return out', '  // …\n  for (const col of cols) out[col.key] = col\n  // …\n  return out').replace('lines="3-7"}\n```', 'lines="6-7,5,3"}\n```'), 'does not match its ranges 6-7,5,3'],
    ['malformed lines', (s: string) => s.replace('{lines="3-7"}, one', '{lines="3,,5"}, one'), 'lines="3,,5" is not one or more'],
    ['lines with inner spaces', (s: string) => s.replace('{lines="3-7"}, one', '{lines=" 3 - 5"}, one'), 'lines=" 3 - 5" is not one or more'],
    ['a Why bullet whose ADR number is not its file', (s: string) => s.replace('ADR-0004 (:file[docs/adr/0004', 'ADR-0026 (:file[docs/adr/0004'), 'cites an ADR by another ADR\'s file'],
    ['a Why bullet naming an ADR bare', (s: string) => s.replace('keeps mistakes off', 'per ADR-0004 keeps mistakes off'), 'cites an ADR not as'],
    ['a Why bullet that only links its reason', (s: string) => s.replace(/- \*\*One expansion step\.\*\*[^\n]*/, '- **One expansion step.** The expansion: :file[shared/expand.ts].'), 'words of its own, not 12-65'],
    ['a Why bullet too long to stay short', (s: string) => s.replace('turns a manifest', 'turns a manifest'.concat(' word'.repeat(80))), 'words of its own, not 12-65'],
    ['a Why paragraph that is not a bullet', (s: string) => s.replace('- **One expansion step.** ', '\n'), 'not a bullet that opens with a bold lead-in'],
    ['a Why bullet with no bold lead-in', (s: string) => s.replace('**One expansion step.** ', ''), 'not a bullet that opens with a bold lead-in'],
    ['an ADR missing at revision', (s: string) => s.replace('ADR-0004', 'ADR-0099'), 'ADR-0099 does not exist'],
    ['a guide link to no page', (s: string) => s.replace('terrarium-practice/gate', 'terrarium-practice/gates'), 'link /t/glassbox/guide/terrarium-practice/gates resolves to no page'],
    ['a Journal link to no content file', (s: string) => s.replace('current/history', 'current/made-up'), 'link /t/journal/current/made-up resolves to no page'],
    ['a Lesson with no Full reference', (s: string) => s.replace('(https://content', '(http://content'), 'no "Full reference" https link'],
    ['a Lesson section heading at h3', (s: string) => s.replace('## Try it', '### Try it'), 'no h2 #try-it-in-your-project'],
    ['Lesson sections out of order', (s: string) => s.replace(/(## Try it[^#]*)(## Where next[^]*)$/, '$2\n$1'), 'section #where-next is out of order'],
    ['a reworded Lesson heading', (s: string) => s.replace('### What to watch for', '### Watch for'), 'no h3 #what-to-watch-for'],
    ['a ::lessons block on a Lesson', (s: string) => `${s}\n::lessons\n[Home](/t/glassbox/guide)\n::\n`, '1 :lessons chip block(s) sit outside a Walkthrough stop'],
    ['an inline :lessons on a Lesson', (s: string) => s.replace('keeps mistakes off', 'keeps mistakes off :lessons[[Home](/t/glassbox/guide)]'), '1 :lessons chip block(s) sit outside a Walkthrough stop'],
    ['a :term with no entry', (s: string) => s.replace(':term[Collection]', ':term[Space]'), ':term space has no entry'],
    ['a hand-written blob link', (s: string) => `${s}\n[x](https://github.com/feffef/terrarium/blob/${rev}/shared/expand.ts)\n`, 'hand-written link'],
    ['a Why bullet citing an ADR file without its number', (s: string) => s.replace(':file[shared/expand.ts].', ':file[docs/adr/0004-objective-safety-gate.md].'), 'cites an ADR not as'],
    ['a hand-written tree/main link to a file', (s: string) => `${s}\nhttps://github.com/feffef/terrarium/tree/main/shared/expand.ts\n`, 'hand-written link'],
    ['a hand-written tree link at a commit', (s: string) => `${s}\nhttps://github.com/feffef/terrarium/tree/${rev}/layers\n`, 'hand-written link'],
    ['a Where next over 5 pages', (s: string) => `${s}${gateItem.repeat(5)}`, 'Where next lists 6 pages, more than 5'],
    ['a Lesson with an empty Where next', (s: string) => s.replace(gateItem, ''), 'Where next has no links'],
    ['a Journal page before a Lesson in Where next', (s: string) => s.replace(gateItem, `${journalItem}${gateItem}`), 'Where next lists a Journal page before its end'],
    ['two Journal pages in Where next', (s: string) => `${s}${journalItem}${journalItem}`, 'Where next lists a Journal page before its end'],
    ['a Walkthrough in Where next', (s: string) => s.replace(gateItem, `- [A request](/t/glassbox/guide/walkthroughs/a-request)\n${gateItem}`), 'Where next on a Lesson lists a Walkthrough'],
  ])('fails %s', (_name, broken, message) => {
    expect(problemsOf('nuxt-content/01.collections.md', broken(lesson)).join('\n')).toContain(message)
  })

  it.each([
    ['no stops', (s: string) => s.replace(/## \d\. /g, '## '), 'no "## N. Title" stops'],
    ['a stop with no ::lessons block', (s: string) => s.replace('::lessons\n:file[shared/expand.ts]\n::', ''), 'stop "2. The page renders" has 0 ::lessons blocks'],
    ['a stop with two ::lessons blocks', (s: string) => s.replace('It reaches the router.', '::lessons\n[A](/t/glassbox/guide)\n::'), 'stop "1. The request arrives" has 2'],
    ['a ::lessons block before stop 1', (s: string) => s.replace('How a page opens.', 'How a page opens.\n\n::lessons\n[Home](/t/glassbox/guide)\n::'), '1 :lessons chip block(s) sit outside a Walkthrough stop'],
    ['a ::lessons block in A real case', (s: string) => s.replace('## Where next', '## A real case\n\n::lessons\n[Home](/t/glassbox/guide)\n::\n\n## Where next'), '1 :lessons chip block(s) sit outside'],
    ['a stop whose ::lessons holds only a :term', (s: string) => s.replace(':file[shared/expand.ts]', ':term[Collection]'), 'stop "2. The page renders" links nothing'],
    ['a stop whose ::lessons links nothing', (s: string) => s.replace(':file[shared/expand.ts]', 'Nothing.'), 'stop "2. The page renders" links nothing'],
    ['a Where next over 5 pages', (s: string) => `${s}${gateItem.repeat(5)}`, 'Where next lists 6 pages, more than 5'],
    ['a Journal page before a Lesson in Where next', (s: string) => `${s}${journalItem}${gateItem}`, 'Where next lists a Journal page before its end'],
    ['a stop with over 5 chips', (s: string) => s.replace(':file[shared/expand.ts]\n', `${Array(6).fill(':file[layers/]').join(' · ')}\n`), 'stop "2. The page renders" has 6 chips, more than 5'],
    ['a stop of one sentence', (s: string) => s.replace(' The router picks a page.', ''), 'stop "1. The request arrives" has 1 sentence(s), not 2 to 4'],
    ['a stop of five sentences', (s: string) => s.replace('Then it renders.', 'Then it renders. It ends! Done? Yes.'), 'stop "2. The page renders" has 5 sentence(s), not 2 to 4'],
    ['a stop :file a linked Lesson cites', (s: string) => s.replace('(/t/glassbox/guide/nuxt-content/collections)', '$& · :file[shared/expand.ts]'), 'stop "1. The request arrives" repeats shared/expand.ts, which /t/glassbox/guide/nuxt-content/collections cites'],
  ])('fails a Walkthrough with %s', (_name, broken, message) => {
    expect(problemsOf('walkthroughs/from-file-to-browser.md', broken(walkthrough)).join('\n')).toContain(message)
  })

  it.each([
    ['a folder outside the Subject map', 'nuxt/01.collections.md', 'folder nuxt/ is not in the Subject map'],
    ['a Lesson with no two-digit prefix', 'nuxt-content/collections.md', 'no two-digit prefix'],
    ['a one-digit prefix', 'nuxt-content/1.collections.md', 'no two-digit prefix'],
    ['a page outside any folder', 'collections.md', 'outside a Subject folder'],
  ])('fails %s', (_name, file, message) => {
    expect(problemsOf(file, lesson).join('\n')).toContain(message)
  })

  it('fails a guide page linking into drafts, and passes a draft linking either way', () => {
    const toDraft = lesson.replace(gateItem, `${gateItem}- [Timestamps](/t/glassbox/drafts/zod/timestamps)\n`)
    expect(problemsOf('nuxt-content/01.collections.md', toDraft)).toEqual(['guide page links outside the guide: /t/glassbox/drafts/zod/timestamps'])
    expect(problemsOf('nuxt-content/01.collections.md', toDraft, 'drafts')).toEqual([])
    expect(problemsOf('nuxt-content/01.collections.md', toDraft.replace('zod/timestamps', 'zod/gone'), 'drafts')).toEqual(['link /t/glassbox/drafts/zod/gone resolves to no page'])
  })

  it.each([
    ['a Lesson title over 28 chars', 'nuxt-content/01.collections.md', lesson, 'title', 29, 'title "xxxxxxxxxxxxxxxxxxxxxxxxxxxxx" is 29 chars, more than 28'],
    ['a Lesson description over 120 chars', 'nuxt-content/01.collections.md', lesson, 'description', 121, 'is 121 chars, more than 120'],
    ['a Walkthrough title over 36 chars', 'walkthroughs/from-file-to-browser.md', walkthrough, 'title', 37, 'is 37 chars, more than 36'],
    ['a Walkthrough description over 140 chars', 'walkthroughs/from-file-to-browser.md', walkthrough, 'description', 141, 'is 141 chars, more than 140'],
  ])('fails %s in the guide, not in drafts', (_name, file, page, field, length, message) => {
    const placeholder = field === 'title' ? 'title: T' : 'description: D'
    const long = page.replace(placeholder, `${field}: ${'x'.repeat(length)}`)
    expect(problemsOf(file, long).join('\n')).toContain(message)
    expect(problemsOf(file, page.replace(placeholder, `${field}: ${'x'.repeat(length - 1)}`))).toEqual([])
    expect(problemsOf(file, long, 'drafts').join('\n')).not.toContain('chars, more than')
  })

  it('fails a guide page with no teaches, not in drafts', () => {
    expect(problemsOf('nuxt-content/01.collections.md', lesson.replace('teaches: X\n', ''))).toEqual(['no teaches'])
    expect(problemsOf('walkthroughs/from-file-to-browser.md', walkthrough.replace('teaches: X\n', ''))).toEqual(['no teaches'])
    expect(problemsOf('nuxt-content/01.collections.md', lesson.replace('teaches: X\n', ''), 'drafts')).toEqual([])
  })

  it('fails a guide Lesson title of more than four words, not in drafts or on a Walkthrough', () => {
    const titled = (page: string, title: string) => page.replace('title: T', `title: ${title}`)
    expect(problemsOf('nuxt-content/01.collections.md', titled(lesson, 'One two three four'))).toEqual([])
    expect(problemsOf('nuxt-content/01.collections.md', titled(lesson, 'One two three four five'))).toEqual(['title "One two three four five" is 5 words, more than 4'])
    expect(problemsOf('nuxt-content/01.collections.md', titled(lesson, 'One two three four five'), 'drafts')).toEqual([])
    expect(problemsOf('walkthroughs/from-file-to-browser.md', titled(walkthrough, 'One two three four five'))).toEqual([])
  })

  it('fails guide link text that is not its target\'s title, unless it starts lowercase, and passes it in drafts', () => {
    const stale = lesson.replace('[The Gate](', '[The Old Gate](')
    expect(problemsOf('nuxt-content/01.collections.md', stale)).toEqual(['link text "The Old Gate" is not the title "The Gate" of /t/glassbox/guide/terrarium-practice/gate'])
    expect(problemsOf('nuxt-content/01.collections.md', stale, 'drafts')).toEqual([])
    expect(problemsOf('nuxt-content/01.collections.md', lesson.replace('[The Gate](', '[the gate step]('))).toEqual([])
  })

  it('passes a bare Where next link, which renders its target\'s title, and still checks its target exists', () => {
    expect(problemsOf('nuxt-content/01.collections.md', `${lesson}- [](/t/glassbox/guide/terrarium-practice/gate)\n`)).toEqual([])
    expect(problemsOf('nuxt-content/01.collections.md', `${lesson}- [](/t/glassbox/guide/terrarium-practice/nope)\n`)).toEqual(['link /t/glassbox/guide/terrarium-practice/nope resolves to no page'])
  })

  it('flags a bare link outside Where next, where nothing renders its title', () => {
    expect(problemsOf('nuxt-content/01.collections.md', lesson.replace('## Try it in your project\n', '## Try it in your project\n\nSee [](/t/glassbox/guide/terrarium-practice/gate).\n'))).toContain('bare link /t/glassbox/guide/terrarium-practice/gate must sit in Where next and point into this Space: nothing else fills its title')
  })

  it('flags a bare Journal link in Where next, which keeps typed text', () => {
    expect(problemsOf('nuxt-content/01.collections.md', `${lesson}- [](/t/journal/current/history)\n`)).toContain('bare link /t/journal/current/history must sit in Where next and point into this Space: nothing else fills its title')
  })

  it('passes a Where next of 5 pages ending in one Journal page', () => {
    expect(problemsOf('nuxt-content/01.collections.md', `${lesson}${gateItem.repeat(3)}${journalItem}`)).toEqual([])
  })

  it('passes a plain link to the live repo: an Actions page, or a folder on main', () => {
    const live = lesson.replace(gateItem, `${gateItem}- [Runs](https://github.com/feffef/terrarium/actions)\n- [Tenants](https://github.com/feffef/terrarium/tree/main/layers)\n`)
    expect(problemsOf('nuxt-content/01.collections.md', live)).toEqual([])
  })

  it('passes an Excerpt with one range per run', () => {
    const multi = lesson.replace('  // …\n  return out', '  // …\n  for (const col of cols) out[col.key] = col\n  // …\n  return out').replace('lines="3-7"}\n```', 'lines="3,5,6-7"}\n```')
    expect(problemsOf('nuxt-content/01.collections.md', multi)).toEqual([])
  })

  it('passes an Excerpt with no lines anywhere in its file', () => {
    const anywhere = lesson.replace('path="shared/expand.ts" lines="3-7"}', 'path="shared/expand.ts"}').replace('  // …\n  return out\n}', '  const out = {}')
    expect(problemsOf('nuxt-content/01.collections.md', anywhere)).toEqual([])
  })

  it('skips the git checks where the clone lacks the revision, and still checks the rest', () => {
    const shallow = lesson.replaceAll(rev, 'c'.repeat(40)).replace('See ADR-0004', 'See ADR-0099').replace('terrarium-practice/gate', 'nowhere')
    expect(problemsOf('nuxt-content/01.collections.md', shallow)).toEqual(['link /t/glassbox/guide/nowhere resolves to no page'])
  })
})

describe('In Terrarium motive and long Excerpts', () => {
  const file = 'nuxt-content/01.collections.md'
  const because = lesson.replace(', one per :file[layers/].', ', one per :file[layers/], because each Tenant is a `layer`.')

  it('fails a "because" clause in a guide Lesson\'s In Terrarium, and passes one in Why, What to watch for or a draft', () => {
    expect(problemsOf(file, because)).toEqual(['In Terrarium gives a motive ("because"); move it to Why it\'s built this way: Built in :file[shared/expand.ts]{lines="3-7"}, one per :file[layers/], because each Tenant is a `layer`.'])
    expect(problemsOf(file, lesson.replace('keeps mistakes off', 'because it keeps mistakes off'))).toEqual([])
    expect(problemsOf(file, lesson.replace('See ADR-0004', 'Because of ADR-0004, see it'))).toEqual([])
    expect(problemsOf(file, because, 'drafts')).toEqual([])
  })

  it('warns on a "so" clause in In Terrarium, not in code or Why', () => {
    expect(glassboxPageWarnings(lesson)).toEqual([])
    expect(glassboxPageWarnings(lesson.replace(', one per', ', so `expand` runs one per'))).toEqual(['In Terrarium may give a motive ("so"); check it states mechanism: Built in :file[shared/expand.ts]{lines="3-7"}, so `expand` runs one per :file[layers/].'])
    expect(glassboxPageWarnings(lesson.replace(', one per', ', `so` one per'))).toEqual([])
    expect(glassboxPageWarnings(lesson.replace('keeps mistakes off', 'so it keeps mistakes off').replace('  return out', '  return out // so'))).toEqual([])
  })

  it('warns on an Excerpt over 15 rendered lines, a gap counting as one', () => {
    const long = (n: number) => lesson.replace('  // …\n', '  // …\n'.repeat(n - 3))
    expect(glassboxPageWarnings(long(15))).toEqual([])
    expect(glassboxPageWarnings(long(16))).toEqual(['the Excerpt of shared/expand.ts renders 16 lines, more than 15: cut it to the code that makes the decision'])
  })
})

describe('mechanical page warnings', () => {
  const walkthrough = (stop: string) => `${frontmatter}\nIntro.\n\n## 1. A stop\n\n${stop}\n\n::lessons\n[Collections](/t/glassbox/guide/nuxt-content/collections)\n::\n`

  it('warns on an Excerpt that holds only comments', () => {
    const comments = lesson.replace('export function catalogFrom(cols) {\n  // …\n  return out\n}', '// One expansion step.\n// …\n# per Tenant')
    expect(glassboxPageWarnings(comments)).toEqual(['the Excerpt of shared/expand.ts holds only comments: show the code that makes the decision'])
  })

  it('warns on a Walkthrough stop over 80 words before its chips', () => {
    const words = (n: number) => `${'word '.repeat(n - 1)}end.`
    expect(glassboxPageWarnings(walkthrough(`${words(40)} ${words(40)}`))).toEqual([])
    expect(glassboxPageWarnings(walkthrough(`${words(40)} ${words(41)}`))).toEqual(['stop "1. A stop" has 81 words, more than 80: move detail to the Lessons it links'])
  })

  it('warns on a Why bullet that is only a link', () => {
    const linkOnly = lesson.replace('One expansion step turns a manifest into Collections, so a Tenant never writes them by hand. :file[shared/expand.ts].', 'See [how the manifest expands into Collections for every Tenant layer](/t/journal/current/history).')
    expect(glassboxPageWarnings(linkOnly)).toEqual(['Why it\'s built this way bullet "One expansion step." is only a link: give the reason in its own words'])
  })
})

describe('glassboxCapitalisedTerms', () => {
  const words = ['Gate', 'Tenant', 'Session log', 'Human-only']

  it('warns on a glossary term capitalised mid-sentence, plural or multi-word, and names it', () => {
    const found = glassboxCapitalisedTerms('The Gate runs. Every Tenants keeps a Session log.\n', words)
    expect(found.map((w) => w.match(/"([^"]+)"/)![1])).toEqual(['Gate', 'Tenants', 'Session log'])
    expect(found[0]).toContain(glassboxTermCaseWarning)
  })

  it('passes lowercase terms, sentence and bullet starts, and a :term showing lowercase; a capital after a colon is mid-sentence', () => {
    expect(glassboxCapitalisedTerms('The gate runs. Gate checks come first: Tenant data stays apart.\n\n- **Gate.** A tenant waits.\n- Tenant pages load.\nSee :term[gate] and :term[Tenants]{id="tenant"}.\n', words)).toHaveLength(2)
  })

  it('reads headings, where the word that starts one, after its number, keeps its capital', () => {
    const found = glassboxCapitalisedTerms('## Gate checks\n\n## 1. Tenant data\n\n### 10. A session hits a Gate\n', words)
    expect(found).toEqual([expect.stringContaining('"Gate" in: ### 10. A session hits a Gate')])
  })

  it('skips code, link text, quotations, italic titles, :file and component lines', () => {
    const body = ['Run `the Gate` or :file[Gate.ts] or [the Gate](/t/glassbox/guide/x) or the "Gate" or *Tenant Guide*.', '', '```ts', 'a Gate here', '```', '::lessons', 'a Gate here', '::', ''].join('\n')
    expect(glassboxCapitalisedTerms(body, words)).toEqual([])
  })

  it('reaches glassboxPageWarnings only when given the words', () => {
    const page = `${frontmatter}\nThe rule is that a Gate decides.\n`
    expect(glassboxPageWarnings(page).filter((w) => w.startsWith(glassboxTermCaseWarning))).toEqual([])
    expect(glassboxPageWarnings(page, words).filter((w) => w.startsWith(glassboxTermCaseWarning))).toHaveLength(1)
  })

  it('takes its words from the headings of both glossaries and the terms, leaving out acronyms and tool names', () => {
    const found = glassboxGlossaryWords()
    expect(found).toEqual(expect.arrayContaining(['Gate', 'Tenant', 'Friction Ledger', 'Screen reader', 'Walkthrough']))
    expect(found).not.toEqual(expect.arrayContaining(['ADR']))
    expect(found).not.toEqual(expect.arrayContaining(['Nitro']))
  })
})

describe('glassboxOrphans', () => {
  const linking = (to: string) => `${frontmatter}\nSee [it](/t/glassbox/guide/${to}).\n`
  it('lists a guide page no other page links to, never the overview', () => {
    const sources = {
      'index.md': `${frontmatter}\n::lessons\n[A](/t/glassbox/guide/a/a)\n::\n`,
      'a/01.a.md': linking('a/b'),
      'a/02.b.md': linking('a/b'),
      'a/03.c.md': linking('a/a#in-terrarium'),
    }
    expect(glassboxOrphans(sources)).toEqual(['a/03.c.md'])
  })
})

describe('glassboxFewNextLinks', () => {
  const withNext = (...to: string[]) => `${frontmatter}\n## Where next\n\n${to.map((t) => `- [](/t/glassbox/guide/${t})`).join('\n')}\n`
  it('lists a Lesson that fewer than two other pages list in Where next, with its count', () => {
    const sources = {
      'verification/10.a.md': withNext('verification/b', 'verification/c'),
      'verification/20.b.md': withNext('verification/a', 'verification/c'),
      'verification/30.c.md': withNext('verification/a', 'verification/a'),
      'walkthroughs/w.md': withNext('verification/c'),
    }
    expect(glassboxFewNextLinks(sources)).toEqual([{ file: 'verification/20.b.md', count: 1 }])
  })

  it('counts a page once, ignores itself and links outside Where next, and skips Walkthroughs', () => {
    const sources = {
      'verification/10.a.md': withNext('verification/a', 'verification/b'),
      'verification/20.b.md': `${frontmatter}\nSee [it](/t/glassbox/guide/verification/a).\n\n${withNext('verification/a', 'verification/a')}`,
      'walkthroughs/w.md': withNext('verification/b'),
    }
    expect(glassboxFewNextLinks(sources)).toEqual([{ file: 'verification/10.a.md', count: 1 }])
  })
})

describe('glassboxTermProblems', () => {
  it('fails a term whose source does not exist, and passes one that does or has none', () => {
    const exists = (path: string) => path === 'GLOSSARY.md'
    expect(glassboxTermProblems({ space: { source: 'GLOSSARY.md' }, zod: {} }, exists, [])).toEqual([])
    expect(glassboxTermProblems({ space: { source: 'GLOSARY.md' } }, exists, [])).toEqual(['term space: source GLOSARY.md does not exist'])
  })

  it('fails a lesson that is not a page, and a term with both a lesson and a source', () => {
    const pages = ['/t/glassbox/guide/verification/gate']
    expect(glassboxTermProblems({ gate: { lesson: pages[0] } }, () => true, pages)).toEqual([])
    expect(glassboxTermProblems({ gate: { lesson: '/t/glassbox/guide/gate' } }, () => true, pages)).toEqual(['term gate: lesson /t/glassbox/guide/gate is not a page'])
    expect(glassboxTermProblems({ gate: { lesson: pages[0], source: 'GLOSSARY.md' } }, () => true, pages)).toEqual(['term gate: has a lesson, so drop its source'])
  })
})

describe('every Glass Box page matches the code at its revision', () => {
  const content = join(root, 'layers/glassbox/content')
  // The workshop's memory page is state, not a Lesson (workshop.spec.ts checks it).
  const spaces = glassbox.spaces.filter((space) => space !== 'workshop')
  const read = (space: string, file: string) => readFileSync(join(content, space, 'pages', file), 'utf8')
  const files = Object.fromEntries(spaces.map((space) => [space, globSync('**/*.md', { cwd: join(content, space, 'pages') }).sort()]))
  const pages = spaces.flatMap((space) => files[space]!.map((file) => ({ space, file })))
  const terms = glassboxTerms()
  const realSite: GlassboxSite = {
    pages: pages.map(({ space, file }) => glassboxSitePath(space, file)),
    journal: glassboxJournalRoutes(),
    terms: Object.keys(terms),
    cites: Object.assign({}, ...spaces.map((space) => glassboxCites(Object.fromEntries(files[space]!.map((file) => [file, read(space, file)])), space))),
    titles: Object.fromEntries(pages.map(({ space, file }) => [glassboxSitePath(space, file), String(splitFrontmatter(read(space, file)).frontmatter.title)])),
  }

  it('reaches Journal content pages and the Journal\'s own Vue routes', () => {
    expect(realSite.journal).toEqual(expect.arrayContaining(['/t/journal/current', '/t/journal/current/history', '/t/journal/archived/skills']))
  })

  it('finds the landing page and a draft (canary: the walk must not match nothing)', () => {
    expect(files.guide).toContain('index.md')
    expect(files.drafts!.length).toBeGreaterThan(0)
  })

  it.each(pages.map(({ space, file }) => [`${space}/${file}`, space, file]))('%s', (_name, space, file) => {
    expect(glassboxPageProblems(file, read(space, file), realSite, repoGit, space)).toEqual([])
  })

  it('reads the drafts Space\'s terms through its link to the guide\'s', () => {
    expect(globSync('*.yml', { cwd: join(content, 'drafts/terms') }).sort()).toEqual(globSync('*.yml', { cwd: join(content, 'guide/terms') }).sort())
  })

  it('every term source exists and every term lesson is a page', () => {
    expect(glassboxTermProblems(terms, (path) => existsSync(join(root, path)), realSite.pages)).toEqual([])
  })
})

describe('glassboxLengthProblems', () => {
  it('names a Lesson title over its cap and passes a page that fits', () => {
    const page = (title: string) => `---\ntitle: ${title}\ndescription: Short.\nteaches: Short.\n---\n\nBody.\n`
    expect(glassboxLengthProblems({ 'web-standards/04.colour.md': page('Colour and motion preferences'), 'web-standards/02.svg.md': page('SVG') }))
      .toEqual(['guide/pages/web-standards/04.colour.md: title "Colour and motion preferences" is 29 chars, more than 28'])
  })

  const lesson = (words: number) => `---\ntitle: SVG\ndescription: Short.\nteaches: Short.\n---\n\n${'word '.repeat(words)}\n`

  it('fails a Lesson body over the hard limit, not counting frontmatter, and leaves a walkthrough alone', () => {
    expect(glassboxLengthProblems({ 'web-standards/02.svg.md': lesson(glassboxLessonWords.hard) })).toEqual([])
    expect(glassboxLengthProblems({ 'web-standards/02.svg.md': lesson(glassboxLessonWords.hard + 1) }))
      .toEqual([`guide/pages/web-standards/02.svg.md: body is ${glassboxLessonWords.hard + 1} words, more than ${glassboxLessonWords.hard}: shorten the lesson`])
    expect(glassboxLengthProblems({ 'walkthroughs/10.story.md': lesson(glassboxLessonWords.hard + 1) })).toEqual([])
  })

  it('every guide Lesson is within the hard word limit', () => {
    const dir = join(root, 'layers/glassbox/content/guide/pages')
    const sources = Object.fromEntries(globSync('**/*.md', { cwd: dir }).map((f) => [f, readFileSync(join(dir, f), 'utf8')]))
    expect(glassboxLengthProblems(sources).filter((p) => p.includes('shorten the lesson'))).toEqual([])
  })
})

describe('glassboxLongLessons', () => {
  const lesson = (words: number) => `---\ntitle: SVG\n---\n\n${'word '.repeat(words)}\n`

  it('lists Lessons over the soft limit, longest first, and skips walkthroughs', () => {
    const { soft } = glassboxLessonWords
    const found = glassboxLongLessons({ 'web-standards/02.svg.md': lesson(soft), 'web-standards/04.colour.md': lesson(soft + 5), 'agents/10.subagents.md': lesson(soft + 9), 'walkthroughs/10.story.md': lesson(soft + 50) })
    expect(found).toEqual([{ file: 'agents/10.subagents.md', words: soft + 9 }, { file: 'web-standards/04.colour.md', words: soft + 5 }])
    expect(glassboxLongText(found[0]!)).toContain(`${soft + 9} words, over the soft limit of ${soft}`)
  })

  it('warns of them in the plain CLI run', () => {
    const over = glassboxLessonWords.soft + 1
    expect(glassboxRunWarnings({ 'web-standards/02.svg.md': lesson(over) }))
      .toContain(`WARNING guide/pages/web-standards/02.svg.md: ${glassboxLongText({ words: over })}`)
  })
})
