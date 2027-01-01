// Checks a Glass Box page against the code at its `revision`, for the layer
// test and the glassbox-update Skill (issue #1994). A stale page passes; only a
// page wrong about what it cites fails.
import { globSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runIfMain } from '../../scripts/lib/cli.ts'
import { splitFrontmatter } from '../../scripts/lib/frontmatter.ts'
import { tryGit } from '../../scripts/lib/git.ts'
import { parseDocument } from '../../scripts/gate/validate-content-schema.ts'
import { root } from '../../shared/expand.ts'
import { glassboxLessonIds, glassboxLessonLabels } from './app/utils/lesson.ts'
import { glassboxSubjectOf, glassboxSubjects, glassboxWalkthroughOf } from './app/utils/subjects.ts'
import { glassboxStopNumber } from './app/utils/walkthrough.ts'
import { glassboxStemRoute } from './app/utils/workshop.ts'
import { glassboxExcerptGap, glassboxPageRefs, glassboxTermId, parseLineRanges, rangeText, type FileRef } from './page-refs.ts'

export interface GlassboxGit {
  /** Undefined when this clone can't tell (no such commit, or no `origin/main`): the git checks skip. */
  commit(rev: string): { date: string; onMain: boolean } | undefined
  /** A path ending `/` reads a folder's entry names. */
  read(rev: string, path: string): string | string[] | undefined
}

export const repoGit: GlassboxGit = {
  commit(rev) {
    const shown = tryGit(['show', '-s', '--format=%cI', `${rev}^{commit}`], root)
    // `--is-ancestor` exits 1 for "not an ancestor" and otherwise for anything it can't resolve.
    const { status } = tryGit(['merge-base', '--is-ancestor', rev, 'origin/main'], root)
    const date = shown.out.trim()
    return date && status <= 1 ? { date, onMain: status === 0 } : undefined
  },
  read(rev, path) {
    if (!path.endsWith('/')) {
      const blob = tryGit(['cat-file', 'blob', `${rev}:${path}`], root)
      return blob.ok ? blob.out : undefined
    }
    const tree = tryGit(['ls-tree', '--name-only', `${rev}:${path}`], root)
    return tree.ok ? tree.out.split('\n').filter(Boolean) : undefined
  },
}

export interface GlassboxSite {
  /** Every page's site path, in every Space, as `glassboxSitePath` gives them. */
  pages: string[]
  /** Site paths, as `glassboxJournalRoutes` gives them. */
  journal: string[]
  terms: string[]
  /** The repo paths each page cites, by site path, as `glassboxCites` gives them. */
  cites: Record<string, string[]>
  /** Each page's frontmatter `title`, by site path. */
  titles: Record<string, string>
}

// The most chips a stop holds and pages a Where next lists (GLOSSARY.md, Lesson and Walkthrough).
const cap = 5

/** Nuxt Content's route for a content file: two-digit prefixes and `index` dropped. */
const contentRoute = (file: string) => glassboxStemRoute(file.replace(/\.(md|vue)$/, ''))
const sitePath = (base: string, file: string) => (contentRoute(file) ? `${base}/${contentRoute(file)}` : base)

/** A Glass Box page's site path, from its Space and its file in that Space's `pages/`. */
export const glassboxSitePath = (space: string, file: string) => sitePath(`/t/glassbox/${space}`, file)

/** The repo paths each page cites, by site path, from its source by file in one Space. */
export function glassboxCites(sources: Record<string, string>, space: string): Record<string, string[]> {
  return Object.fromEntries(Object.entries(sources).map(([file, source]) =>
    [glassboxSitePath(space, file), glassboxPageRefs(splitFrontmatter(source).body).files.map((ref) => ref.path)]))
}

/** Every Journal page a link may reach: its content pages and its own Vue routes, in each Space. */
export function glassboxJournalRoutes(projectRoot = root) {
  const journal = join(projectRoot, 'layers/journal')
  const vue = globSync(['*.vue', '*/index.vue'], { cwd: join(journal, 'app/pages/t/journal/[space]') }).filter((f) => !f.startsWith('['))
  return readdirSync(join(journal, 'content')).flatMap((space) => [
    ...globSync('**/*.md', { cwd: join(journal, 'content', space, 'pages') }),
    ...vue,
  ].map((file) => sitePath(`/t/journal/${space}`, file)))
}

/** The body outside fenced and inline code, and its h2 sections (raw, for `glassboxPageRefs`). */
function readBody(body: string) {
  let fence: string | undefined
  const prose: string[] = []
  const sections: { title: string; text: string[] }[] = []
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim()
    const opens = trimmed.match(/^(`{3,}|~{3,})/)?.[1]
    const inFence = fence !== undefined || opens !== undefined
    if (fence !== undefined && trimmed.startsWith(fence) && !trimmed.slice(fence.length).trim()) fence = undefined
    else if (fence === undefined && opens) fence = opens
    prose.push(inFence ? '' : line.replace(/(`+)[^`]*?\1/g, ''))
    const h2 = inFence ? undefined : line.match(/^## (.+)$/)
    if (h2) sections.push({ title: h2[1]!.trim(), text: [] })
    else sections.at(-1)?.text.push(line)
  }
  return { prose: prose.join('\n'), sections: sections.map((s) => ({ title: s.title, text: s.text.join('\n') })) }
}

/** A stop's sentences before its `::lessons`, counted by their end marks; none inside
 *  code, a "quote" or "e.g." counts (#2096). */
function stopSentences(text: string) {
  const prose = readBody(text.split(/^::lessons/m)[0]!).prose.replace(/"[^"\n]*"/g, 'quote').replace(/\b(e\.g|i\.e)\./g, '$1')
  return prose.match(/[.!?](?=["')\]]*(\s|$))/g)?.length ?? 0
}

// An inline `:lessons[…]` row, whose links nest their own brackets.
const inlineRow = /:lessons\[(?:[^[\]]|\[[^\]]*\])*\]/g
const blockRow = /^[ \t]*::lessons[ \t]*\r?\n[^]*?^[ \t]*::[ \t]*$/gm

/** The Walkthrough entry and the overview bullet in GLOSSARY.md: at least one `## N. Title` stop
 *  of 2–4 sentences, each with exactly one `::lessons` block holding a link or `:file`, at most
 *  `cap` chips and no `:file` a Lesson it links cites; `:lessons` chips elsewhere only on the overview. */
export function glassboxStopProblems(body: string, walkthrough: boolean, overview: boolean, cites: GlassboxSite['cites']): string[] {
  const stops = walkthrough ? readBody(body).sections.filter((s) => glassboxStopNumber(s.title)) : []
  const problems = walkthrough && !stops.length ? ['Walkthrough has no "## N. Title" stops'] : []
  let inStops = 0
  for (const s of stops) {
    const blocks = glassboxPageRefs(s.text).lessonRows
    inStops += blocks.length
    if (blocks.length !== 1) problems.push(`stop "${s.title}" has ${blocks.length} ::lessons blocks, not 1`)
    else if (!blocks[0]!.links.length && !blocks[0]!.files.length) problems.push(`stop "${s.title}" links nothing in its ::lessons block`)
    else {
      const { links, files, terms } = blocks[0]!
      const chips = links.length + files.length + terms.length
      if (chips > cap) problems.push(`stop "${s.title}" has ${chips} chips, more than ${cap}`)
      for (const { path } of files) {
        const by = links.find((link) => cites[link.replace(/\/$/, '')]?.includes(path))
        if (by) problems.push(`stop "${s.title}" repeats ${path}, which ${by} cites`)
      }
    }
    const sentences = stopSentences(s.text)
    if (sentences < 2 || sentences > 4) problems.push(`stop "${s.title}" has ${sentences} sentence(s), not 2 to 4`)
  }
  if (overview) {
    const inline = [...readBody(body.replace(blockRow, '').replace(inlineRow, '')).prose.matchAll(/\]\((\/t\/[^)\s]*)\)/g)].map((m) => m[1])
    if (inline.length) problems.push(`overview links ${inline.join(', ')} in its prose, not in :lessons chips`)
    return problems
  }
  const stray = glassboxPageRefs(body).lessonRows.length - inStops + (readBody(body).prose.match(inlineRow)?.length ?? 0)
  if (stray) problems.push(`${stray} :lessons chip block(s) sit outside a Walkthrough stop`)
  return problems
}

/** The Excerpt's runs between gaps, the empty ones included. */
function excerptRuns(excerpt: string) {
  const runs: string[][] = [[]]
  for (const line of excerpt.split('\n')) {
    if (glassboxExcerptGap.test(line)) runs.push([])
    else runs.at(-1)!.push(line)
  }
  return runs
}

// With `lines`, Excerpt.vue numbers rows from both ends of the range, so the
// first run must open it and the last run close it.
function excerptFits(excerpt: string, file: string[], anchored: boolean) {
  const kept = excerptRuns(excerpt).filter((r) => r.length)
  let from = 0
  for (const [k, run] of kept.entries()) {
    const matches = (i: number) => run.every((line, j) => file[i + j] === line)
    const first = anchored && k === 0
    const last = anchored && k === kept.length - 1
    let i = last ? file.length - run.length : from
    if (first || last) {
      if (i < from || (first && i !== 0) || !matches(i)) return false
    } else {
      while (i + run.length <= file.length && !matches(i)) i++
      if (i + run.length > file.length) return false
    }
    from = i + run.length
  }
  return true
}

function fileProblems(ref: FileRef, rev: string, git: GlassboxGit): string[] {
  const found = git.read(rev, ref.path)
  if (found === undefined || (Array.isArray(found) && !found.length)) return [`${ref.path} does not exist at revision`]
  if (typeof found !== 'string') return []
  let lines = found.replace(/\n$/, '').split('\n')
  // One range per run: each run is exactly its range.
  if (ref.runs && ref.excerpt !== undefined) {
    const runs = excerptRuns(ref.excerpt).filter((r) => r.length)
    const fits = runs.length === ref.runs.length && ref.runs.every(({ start, end }, k) => {
      const prev = ref.runs![k - 1]
      return start >= 1 && end >= start && (!prev || start > prev.end) && end <= lines.length && lines.slice(start - 1, end).join('\n') === runs[k]!.join('\n')
    })
    return fits ? [] : [`the Excerpt of ${ref.path} does not match its ranges ${ref.runs.map(rangeText).join(',')} at revision`]
  }
  if (ref.lines) {
    const { start, end } = ref.lines
    if (start < 1 || end < start || end > lines.length) return [`${ref.path} lines ${start}-${end} do not fit its ${lines.length} lines`]
    lines = lines.slice(start - 1, end)
  }
  return ref.excerpt !== undefined && !excerptFits(ref.excerpt, lines, !!ref.lines) ? [`the Excerpt of ${ref.path} is not in the file at revision`] : []
}

function gitProblems(revision: string, revisionDate: unknown, refs: FileRef[], prose: string, git: GlassboxGit): string[] {
  const commit = git.commit(revision)
  if (!commit) return [] // a shallow clone; CI fetches full history
  const problems: string[] = []
  if (!commit.onMain) problems.push(`revision ${revision} is not on main`)
  if (commit.date.slice(0, 10) !== revisionDate) problems.push(`revisionDate ${revisionDate} is not the revision's date ${commit.date.slice(0, 10)}`)
  for (const ref of refs) problems.push(...fileProblems(ref, revision, git))
  const adrs = git.read(revision, 'docs/adr/')
  for (const [, n] of prose.matchAll(/\bADR-(\d{4})\b/g)) {
    if (!Array.isArray(adrs) || !adrs.some((name) => name.startsWith(`${n}-`))) problems.push(`ADR-${n} does not exist at revision`)
  }
  return problems
}

function placeProblems(file: string): string[] {
  const [folder, ...rest] = file.split('/')
  if (!rest.length) return file === 'index.md' ? [] : ['sits outside a Subject folder']
  if (glassboxWalkthroughOf(`/${contentRoute(file)}`)) return []
  if (!glassboxSubjects.some((s) => s.slug === folder)) return [`folder ${folder}/ is not in the Subject map`]
  return /^\d{2}\./.test(rest.at(-1)!) ? [] : ['Lesson file has no two-digit prefix']
}

// The Lesson contract in GLOSSARY.md: these sections, in this order; the two under In Terrarium are h3.
const subsections: string[] = [glassboxLessonIds.why, glassboxLessonIds.watch]
// Why it's built this way explains each reason in a bullet of its own words (GLOSSARY.md, Lesson); drafts meet the bullet form and length bounds on promotion.
const adrCite = /ADR-(\d{4}) \(:file\[docs\/adr\/(\d{4})-[^\]\s]+\.md\]\)/g
const ownWords = { min: 12, max: 65 }

// writing-pages.md, Mechanism, not motive: In Terrarium's own lines, before its two h3 subsections.
// Matches outside code but quotes the raw line; readBody keeps one prose line per body line.
function motiveLines(body: string, word: string) {
  const lines = readBody(body).prose.split('\n')
  const raw = body.split(/\r?\n/)
  const at = lines.findIndex((l) => /^## /.test(l) && glassboxTermId(l.slice(3)) === glassboxLessonIds.inTerrarium)
  const end = lines.findIndex((l, i) => i > at && (/^## /.test(l) || (/^### /.test(l) && subsections.includes(glassboxTermId(l.slice(4))))))
  if (at < 0) return []
  return lines.flatMap((l, i) => i > at && (end < 0 || i < end) && new RegExp(`\\b${word}\\b`, 'i').test(l) ? [raw[i]!.trim()] : [])
}

/** The items of a Lesson's Why it's built this way, from its prose. */
function whyItems(prose: string): string[] {
  const lines = prose.split('\n')
  const start = lines.findIndex((l) => /^### /.test(l) && glassboxTermId(l.slice(4)) === glassboxLessonIds.why)
  const end = lines.findIndex((l, i) => i > start && /^#{2,3} /.test(l))
  return start < 0 ? [] : lines.slice(start + 1, end < 0 ? undefined : end).join('\n').split(/\n\s*\n|\n(?=- )/).filter((p) => p.trim())
}

function lessonProblems(file: string, body: string, prose: string, space: string): string[] {
  const headings = [...prose.matchAll(/^(#{2,3}) (.+)$/gm)].map((m) => ({ level: m[1]!.length, id: glassboxTermId(m[2]!) }))
  const problems: string[] = []
  let last = -1
  for (const id of Object.values(glassboxLessonIds)) {
    const level = subsections.includes(id) ? 3 : 2
    const i = headings.findIndex((h) => h.id === id && h.level === level)
    if (i < 0) problems.push(`Lesson has no h${level} #${id}`)
    else if (i < last) problems.push(`Lesson section #${id} is out of order`)
    else last = i
  }
  for (const p of whyItems(prose)) {
    if ([...p.matchAll(adrCite)].some((m) => m[1] !== m[2])) problems.push(`Why it's built this way cites an ADR by another ADR's file: ${p}`)
    const rest = p.replace(adrCite, '')
    if (/\bADR-\d{4}\b|docs\/adr\//.test(rest)) problems.push(`Why it's built this way cites an ADR not as "ADR-NNNN (:file[…])": ${p}`)
    if (space !== 'guide') continue
    if (!/^- \*\*[^*]+\*\*/.test(p)) problems.push(`Why it's built this way item is not a bullet that opens with a bold lead-in: ${p}`)
    const words = rest.replace(/:file\[[^\]]*\]/g, '').split(/\s+/).filter((w) => /\w/.test(w)).length
    if (words < ownWords.min || words > ownWords.max) problems.push(`Why it's built this way item has ${words} words of its own, not ${ownWords.min}-${ownWords.max}: ${p}`)
  }
  if (space === 'guide') for (const l of motiveLines(body, 'because')) problems.push(`In Terrarium gives a motive ("because"); move it to Why it's built this way: ${l}`)
  const fullReference = new RegExp(`^${glassboxLessonLabels.fullReference}:?\\s*\\[[^\\]]+\\]\\(https://`, 'm')
  if (!/^(terrarium-practice|self-improvement)\//.test(file) && !fullReference.test(prose)) problems.push('Lesson has no "Full reference" https link')
  return problems
}

// Where next holds the closest pages, any one Journal page last; a Lesson's lists only Lessons (GLOSSARY.md, Lesson).
const nextItems = (prose: string) => {
  const lines = prose.split('\n')
  const at = lines.findIndex((l) => /^## /.test(l) && glassboxTermId(l.slice(3)) === glassboxLessonIds.whereNext)
  return at < 0 ? [] : lines.slice(at + 1).filter((l) => l.startsWith('- '))
}

function nextProblems(prose: string, lesson: boolean): string[] {
  const next = nextItems(prose)
  const problems = next.length > cap ? [`Where next lists ${next.length} pages, more than ${cap}`] : []
  // A Lesson counts as read once Where next scrolls into view (GLOSSARY.md, Reading progress), so every one needs it.
  if (lesson && !next.length) problems.push('Where next has no links')
  if (next.slice(0, -1).some((l) => l.includes('](/t/journal'))) problems.push('Where next lists a Journal page before its end')
  if (lesson && next.some((l) => l.includes('](/t/glassbox/guide/walkthroughs/'))) problems.push('Where next on a Lesson lists a Walkthrough')
  return problems
}

// Caps keep each `title` and `description` short wherever pages are listed (writing-pages.md, Pin).
const lengths = { lesson: { title: 28, description: 120 }, walkthrough: { title: 36, description: 140 } }
const lessonTitleWords = 4
// A Lesson's body, frontmatter left out (GLOSSARY.md, Lesson): over `hard` fails the tests, over `soft` asks glassbox-update for a split proposal.
export const glassboxLessonWords = { soft: 1700, hard: 2000 }
const rawWords = (text: string) => text.split(/\s+/).filter(Boolean).length
export const bodyWords = (source: string) => rawWords(splitFrontmatter(source).body)

function lengthProblems(route: string, frontmatter: Record<string, unknown>, bodyWordCount: number): string[] {
  const limit = glassboxSubjectOf(route) ? lengths.lesson : glassboxWalkthroughOf(route) ? lengths.walkthrough : undefined
  if (!limit) return []
  const titleWords = rawWords(String(frontmatter.title ?? ''))
  const wordProblems = [
    ...(glassboxSubjectOf(route) && titleWords > lessonTitleWords ? [`title "${frontmatter.title}" is ${titleWords} words, more than ${lessonTitleWords}`] : []),
    ...(glassboxSubjectOf(route) && bodyWordCount > glassboxLessonWords.hard ? [`body is ${bodyWordCount} words, more than ${glassboxLessonWords.hard}: split the lesson`] : []),
  ]
  const missing = frontmatter.teaches === undefined ? ['no teaches'] : []
  return [...wordProblems, ...missing, ...(['title', 'description'] as const).flatMap((field) => {
    const text = String(frontmatter[field] ?? '')
    return text.length > limit[field] ? [`${field} "${text}" is ${text.length} chars, more than ${limit[field]}`] : []
  })]
}

/** `file` is relative to its Space's `pages/`. */
export function glassboxPageProblems(file: string, source: string, site: GlassboxSite, git: GlassboxGit, space: string): string[] {
  const { frontmatter, body } = splitFrontmatter(source)
  const { prose } = readBody(body)
  const refs = glassboxPageRefs(body)
  const problems = placeProblems(file)
  const route = `/${contentRoute(file)}`
  problems.push(...glassboxStopProblems(body, glassboxWalkthroughOf(route), space === 'guide' && route === '/', site.cites))
  if (glassboxSubjectOf(route)) problems.push(...lessonProblems(file, body, prose, space))
  if (glassboxSubjectOf(route) || glassboxWalkthroughOf(route)) problems.push(...nextProblems(prose, Boolean(glassboxSubjectOf(route))))
  // Drafts are set aside (GLOSSARY.md, Three spaces); a page moved to the guide meets its caps.
  if (space === 'guide') problems.push(...lengthProblems(route, frontmatter, rawWords(body)))

  const { revision, revisionDate } = frontmatter
  if (typeof revision === 'string') problems.push(...gitProblems(revision, revisionDate, refs.files, prose, git))
  else problems.push('no revision')

  const pages = new Set(site.pages)
  const journal = new Set(site.journal)
  const guide = glassboxSitePath('guide', 'index.md')
  const nextLinks = new Set(nextItems(prose).flatMap((l) => [...l.matchAll(/\[\]\(([^)\s]+)\)/g)].map((m) => m[1])))
  for (const [, text, link] of prose.matchAll(/\[([^[\]]*)\]\((\/t\/(?:glassbox\/[a-z0-9]+|journal)(?:\/[^)\s#?]*)?)/g)) {
    const path = link!.replace(/\/$/, '')
    // A link quoting its target's title goes stale when the title changes; lowercase text is running prose (#2114).
    // A bare link `[](…)` in Where next renders the title itself (glassboxNextList), so it cannot go stale; elsewhere nothing fills it.
    const title = site.titles[path]
    if (text === '') {
      if (!nextLinks.has(link!) || !path.startsWith(`${guide}/`)) problems.push(`bare link ${link} must sit in Where next and point into this Space: nothing else fills its title`)
    } else if (space === 'guide' && title !== undefined && !/^[a-z]/.test(text!) && text !== title) problems.push(`link text "${text}" is not the title "${title}" of ${path}`)
    // The guide stands alone; drafts may lean on it (GLOSSARY.md, Three spaces).
    if (space === 'guide' && path.startsWith('/t/glassbox/') && path !== guide && !path.startsWith(`${guide}/`)) problems.push(`guide page links outside the guide: ${link}`)
    else if (path.startsWith('/t/glassbox/') ? !pages.has(path) : !journal.has(path)) problems.push(`link ${link} resolves to no page`)
  }
  // With one range, Excerpt.vue numbers only the runs that touch its ends.
  for (const ref of refs.files) {
    const gaps = ref.excerpt?.split('\n').filter((l) => glassboxExcerptGap.test(l)).length ?? 0
    if (ref.lines && !ref.runs && gaps > 1) problems.push(`the Excerpt of ${ref.path} has ${gaps} gaps: give lines one range per run`)
    // Excerpt.vue counts runs from the gap lines, so none may be empty but the last.
    if (ref.runs && ref.excerpt !== undefined && excerptRuns(ref.excerpt).slice(0, -1).some((r) => !r.length)) problems.push(`the Excerpt of ${ref.path} opens with a gap or has two in a row`)
    // writing-pages.md, Excerpts teach: end on a whole statement.
    const last = ref.excerpt === undefined ? undefined : excerptRuns(ref.excerpt).flat().filter((l) => l.trim()).at(-1)
    if (last && /[{[(]\s*$/.test(last)) problems.push(`the Excerpt of ${ref.path} ends on an open bracket: end it on a whole statement`)
  }
  for (const [, a, b] of prose.matchAll(/\blines=(?:"([^"]*)"|'([^']*)')/g)) {
    if (!parseLineRanges(a ?? b)) problems.push(`lines="${a ?? b}" is not one or more comma-separated ranges`)
  }
  for (const id of refs.terms) if (!site.terms.includes(id)) problems.push(`:term ${id} has no entry in terms`)
  for (const [link] of prose.matchAll(/github\.com\/feffef\/terrarium\/(?:blob|tree\/(?!main\/[\w-]+\/?(?:\s|$|\)))\S*)\S*/g)) problems.push(`hand-written link ${link}: use :file (a plain live /tree/main/<folder> link is fine)`)
  return problems
}

// A reviewer's call, so these warn and never fail (#2701); glassbox-curate's
// orientation reads these warnings.
export const glassboxMotiveWarning = 'In Terrarium may give a motive ("so"); check it states mechanism'

// The owner's rule (owner-decisions.md): a glossary term is lowercase mid-sentence in body text.
// A reviewer's call (a proper noun in running prose is fine), so it warns.
export const glassboxTermCaseWarning = 'glossary term is capitalised mid-sentence; owner-decisions.md says lowercase'

// Tool names that keep their capital; an all-caps word (ADR) is an acronym and is never listed.
const properNouns = new Set(['Biome', 'Nitro'])

/** The words the lowercase rule covers: the headings of the root and Glass Box glossaries (where agents copy the capital from) and every `terms` entry's name. */
export function glassboxGlossaryWords(projectRoot = root): string[] {
  const headings = ['GLOSSARY.md', 'layers/glassbox/GLOSSARY.md'].flatMap((f) => [...readFileSync(join(projectRoot, f), 'utf8').matchAll(/^### (.+)$/gm)].map((m) => m[1]!.replace(/\s*\(.*\)$/, '')))
  const names = Object.values(glassboxTerms(projectRoot)).map((t) => t.term ?? '')
  return [...new Set([...headings, ...names])].filter((w) => w && w !== w.toUpperCase() && !properNouns.has(w))
}

/** Each glossary word written capitalised mid-sentence in a body line's prose, headings included. Code, links, quotes and italic titles are skipped
 *  so a name that must keep its capital can wear one (writing-pages.md, Check). A `:term[…]` shows its text, so it is checked. */
export function glassboxCapitalisedTerms(body: string, words: string[]): string[] {
  const found: string[] = []
  const patterns = words.map((w) => new RegExp(`(?<![\\w-])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:s|es)?(?![\\w-])`, 'gi'))
  let inBlock = false
  for (const line of readBody(body).prose.split('\n')) {
    if (line.startsWith('::')) inBlock = line.trim() !== '::'
    if (inBlock || line.startsWith('::') || !line.trim()) continue
    const text = line.replace(/:file\[[^\]]*\](\{[^}]*\})?/g, '').replace(/:term\[([^\]]*)\](\{[^}]*\})?/g, '$1').replace(/\[[^\]]*\]\([^)]*\)/g, '').replace(/"[^"\n]*"/g, '').replace(/(?<![*\w])\*(?!\*)[^*\n]+\*(?![*\w])/g, '')
    for (const re of patterns) {
      for (const m of text.matchAll(re)) {
        if (m[0][0] === m[0][0]!.toLowerCase()) continue
        const before = text.slice(0, m.index).replace(/^[\s>#*\-\d.)]+|\*+|_/g, '').trim()
        if (!before || /[.!?]["')\]]*$/.test(before)) continue
        found.push(`${glassboxTermCaseWarning}: "${m[0]}" in: ${line.trim().slice(0, 100)}`)
      }
    }
  }
  return found
}

const excerptMaxLines = 15
const stopMaxWords = 80
const linkOnlyMaxWords = 3
const commentLine = /^\s*(?:\/\/|#|--|\/?\*|\*\/|<!--)/
const wordCount = (text: string) => text.split(/\s+/).filter((w) => /\w/.test(w)).length

/** What a reviewer should look at on a page: a "so" clause in In Terrarium, long or
 *  comment-only Excerpts, long Walkthrough stops, Why bullets that are only a link and,
 *  given `glossaryWords`, a capitalised glossary term. */
export function glassboxPageWarnings(source: string, glossaryWords: string[] = []): string[] {
  const { body } = splitFrontmatter(source)
  const warnings = [...motiveLines(body, 'so').map((l) => `${glassboxMotiveWarning}: ${l}`), ...glassboxCapitalisedTerms(body, glossaryWords)]
  for (const ref of glassboxPageRefs(body).files) {
    const lines = ref.excerpt?.split('\n') ?? []
    if (lines.length > excerptMaxLines) warnings.push(`the Excerpt of ${ref.path} renders ${lines.length} lines, more than ${excerptMaxLines}: cut it to the code that makes the decision`)
    if (lines.some((l) => l.trim()) && lines.every((l) => !l.trim() || commentLine.test(l))) warnings.push(`the Excerpt of ${ref.path} holds only comments: show the code that makes the decision`)
  }
  for (const s of readBody(body).sections.filter((s) => glassboxStopNumber(s.title))) {
    const n = wordCount(s.text.split(/^::lessons/m)[0]!)
    if (n > stopMaxWords) warnings.push(`stop "${s.title}" has ${n} words, more than ${stopMaxWords}: move detail to the Lessons it links`)
  }
  for (const bullet of whyItems(readBody(body).prose)) {
    const lead = bullet.match(/^- \*\*([^*]+)\*\*/)
    const own = bullet.slice(lead?.[0].length ?? 2).replace(/\[[^\]]*\]\([^)]*\)|:file\[[^\]]*\]|\bADR-\d{4}\b/g, '')
    if (lead && wordCount(own) <= linkOnlyMaxWords) warnings.push(`Why it's built this way bullet "${lead[1]}" is only a link: give the reason in its own words`)
  }
  return warnings
}

/** Each guide page, by file under `pages/`, that no other page links to; the overview is the root. */
export const glassboxOrphanText = 'no other guide page links to it'

export function glassboxOrphans(sources: Record<string, string>): string[] {
  const linked = new Set<string>()
  for (const [file, source] of Object.entries(sources)) {
    for (const [, path] of source.matchAll(/\]\((\/t\/glassbox\/guide\/[^)\s#?]*)/g)) {
      if (path!.replace(/\/$/, '') !== glassboxSitePath('guide', file)) linked.add(path!.replace(/\/$/, ''))
    }
  }
  return Object.keys(sources).filter((f) => f !== 'index.md' && !linked.has(glassboxSitePath('guide', f))).sort()
}

/** A Lesson that few other pages list in Where next is hard to reach from the page a reader is on;
 *  a reviewer's call like the other warnings, so it never fails. */
const glassboxFewNextMin = 2

export function glassboxFewNextLinks(sources: Record<string, string>): { file: string, count: number }[] {
  const listedBy = new Map<string, Set<string>>()
  for (const [file, source] of Object.entries(sources)) {
    for (const item of nextItems(readBody(splitFrontmatter(source).body).prose)) {
      for (const [, path] of item.matchAll(/\]\((\/t\/glassbox\/guide\/[^)\s#?]*)/g)) {
        const target = path!.replace(/\/$/, '')
        if (target !== glassboxSitePath('guide', file)) listedBy.set(target, (listedBy.get(target) ?? new Set()).add(file))
      }
    }
  }
  return Object.keys(sources)
    .filter((file) => glassboxSubjectOf(`/${contentRoute(file)}`))
    .map((file) => ({ file, count: listedBy.get(glassboxSitePath('guide', file))?.size ?? 0 }))
    .filter(({ count }) => count < glassboxFewNextMin)
    .sort((a, b) => a.file.localeCompare(b.file))
}

export const glassboxFewNextText = (count: number) => `only ${count} other ${count === 1 ? 'page lists' : 'pages list'} it in Where next, fewer than ${glassboxFewNextMin}`

/** Each guide Lesson, by file under `pages/`, whose body is over the soft limit, longest first. */
export function glassboxLongLessons(sources: Record<string, string>): { file: string, words: number }[] {
  return Object.entries(sources)
    .filter(([file]) => glassboxSubjectOf(`/${contentRoute(file)}`))
    .map(([file, source]) => ({ file, words: bodyWords(source) }))
    .filter(({ words }) => words > glassboxLessonWords.soft)
    .sort((a, b) => b.words - a.words || a.file.localeCompare(b.file))
}

export const glassboxLongText = ({ words }: { words: number }) => `${words} words, over the soft limit of ${glassboxLessonWords.soft} (hard limit ${glassboxLessonWords.hard}): propose a split, or a cut where none is logical`

/** One warning line per `glassboxLongLessons` entry. */
export function glassboxLongWarnings(sources: Record<string, string>): string[] {
  return glassboxLongLessons(sources).map((l) => `WARNING guide/pages/${l.file}: ${glassboxLongText(l)}`)
}

/** Each guide page's title, title-word and description cap problems, a Lesson body over the hard limit and a missing teaches, by file under `pages/`. */
export function glassboxLengthProblems(sources: Record<string, string>): string[] {
  return Object.entries(sources).flatMap(([file, source]) => lengthProblems(`/${contentRoute(file)}`, splitFrontmatter(source).frontmatter, bodyWords(source)).map((p) => `guide/pages/${file}: ${p}`)).sort()
}

const guideSources = () => {
  const guide = join(root, 'layers/glassbox/content/guide/pages')
  return Object.fromEntries(globSync('**/*.md', { cwd: guide }).map((f) => [f, readFileSync(join(guide, f), 'utf8')]))
}

/** What the plain CLI run prints. `sources` are the guide's pages. */
export function glassboxRunWarnings(sources = guideSources()): string[] {
  const content = join(root, 'layers/glassbox/content')
  const words = glassboxGlossaryWords()
  const lines: string[] = []
  // The glossary's capitalised headings are where agents copy a term's capital from, so its prose is scanned too.
  for (const warning of glassboxCapitalisedTerms(readFileSync(join(root, 'layers/glassbox/GLOSSARY.md'), 'utf8'), words)) lines.push(`layers/glassbox/GLOSSARY.md: ${warning}`)
  for (const file of globSync('*/pages/**/*.md', { cwd: content }).sort()) {
    for (const warning of glassboxPageWarnings(readFileSync(join(content, file), 'utf8'), file.startsWith('guide/') ? words : [])) lines.push(`${file}: ${warning}`)
  }
  for (const file of glassboxOrphans(sources)) lines.push(`guide/pages/${file}: ${glassboxOrphanText}`)
  for (const { file, count } of glassboxFewNextLinks(sources)) lines.push(`guide/pages/${file}: ${glassboxFewNextText(count)}`)
  for (const warning of glassboxLongWarnings(sources)) lines.push(warning)
  return lines
}

// Usage: pnpm exec tsx layers/glassbox/page-checks.ts [--lengths | --long]: with --long, prints each Lesson over the soft word limit
// (glassbox-update runs it); otherwise prints every page's warnings, the guide's
// orphans, the Glass Box glossary's capitalised terms and the --long lines; with --lengths, fails on a title or description over its cap, a Lesson body over the hard limit or a missing teaches, so `pnpm validate:content` catches it.
runIfMain(import.meta.url, () => {
  if (process.argv.includes('--lengths')) {
    const problems = glassboxLengthProblems(guideSources())
    for (const p of problems) console.error(p)
    process.exit(problems.length ? 1 : 0)
  }
  if (process.argv.includes('--long')) {
    for (const warning of glassboxLongWarnings(guideSources())) console.log(warning)
    return
  }
  for (const line of glassboxRunWarnings()) console.log(line)
})

interface GlassboxTermEntry { term?: string, source?: string, lesson?: string }

/** Every entry in the `terms` Collection, by id. */
export function glassboxTerms(projectRoot = root): Record<string, GlassboxTermEntry> {
  const dir = join(projectRoot, 'layers/glassbox/content/guide/terms')
  return Object.fromEntries(globSync('**/*.yml', { cwd: dir }).map((f) => [f.replace(/\.yml$/, ''), parseDocument(join(dir, f)) as GlassboxTermEntry]))
}

/** A term links its Lesson or, with none, its glossary: never both. */
export function glassboxTermProblems(terms: Record<string, GlassboxTermEntry>, exists: (path: string) => boolean, pages: string[]): string[] {
  return Object.entries(terms).flatMap(([id, t]) => [
    ...(t.source && !exists(t.source) ? [`term ${id}: source ${t.source} does not exist`] : []),
    ...(t.lesson && !pages.includes(t.lesson) ? [`term ${id}: lesson ${t.lesson} is not a page`] : []),
    ...(t.lesson && t.source ? [`term ${id}: has a lesson, so drop its source`] : []),
  ])
}
