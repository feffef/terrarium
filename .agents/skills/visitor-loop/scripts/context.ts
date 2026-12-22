// Prints the pages section of a visit's context file (issue #3767): the URLs
// a focus's visitors can open. SKILL.md step 2 holds the rest of the file.
//
// Usage:  tsx .agents/skills/visitor-loop/scripts/context.ts <focus>
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fail, root, runIfMain } from '../../../../scripts/lib/cli.ts'

const FOCUSES = ['atlas', 'blog', 'journal', 'midden', 'tinkerfund', 'glassbox', 'homepage']

// Spaces SKILL.md's focus table leaves alone.
const EXCLUDED_SPACES: Record<string, string[]> = { glassbox: ['drafts'] }

// A route's Space when it is not the Tenant's first: the gallery shows only on qa.
const ROUTE_SPACE: Record<string, Record<string, string>> = { tinkerfund: { gallery: 'qa' } }

// Pages that only list others; a structural rule can't tell them from
// `account/index.vue`, a real page with a dynamic child.
const LISTING_ONLY: Record<string, string[]> = { tinkerfund: ['inventors'], journal: ['skills'] }

const PAGES_PER_FOLDER = 10

const NOTES: Record<string, string[]> = {
  glassbox: ['/t/glassbox redirects to /t/glassbox/guide'],
  tinkerfund: [
    '/t/tinkerfund redirects to /t/tinkerfund/prod',
    '/t/tinkerfund/qa is a component gallery, not a second shop',
    'the header search hides below 860px, its twin is in the menu: use input[type=search]:visible',
  ],
  midden: [
    "the Midden Trench's active cause chip is a link marked aria-current",
    'the Stores page lists its seasons twice by design (see layers/midden SectionColumn.vue)',
  ],
  blog: [
    'the Threads tab is /t/blog?view=threads; a wrong view silently shows the Latest list',
    'the index renders its tag list twice, one hidden by width: use only the visible one',
  ],
  journal: ['digests and sessions are in-page anchors, so a link crawl finds few pages'],
}

export interface FocusFiles {
  /** Space → its `pages` markdown files, relative to the pages folder. */
  spaces: Record<string, string[]>
  /** The Tenant's `app/pages/t/<tenant>` Vue files, relative to that folder. */
  routes: string[]
  /** Tenant → its first Space; the homepage focus links each (a bare `/t/<tenant>` may redirect). */
  tenants?: Record<string, string>
}

const stripPrefix = (segment: string) => segment.replace(/^\d+\./, '')

const DATED = /(^|\/)\d{4}-\d{2}-\d{2}[^/]*$/
const folderOf = (file: string) => file.slice(0, file.lastIndexOf('/') + 1)

// Dated files of one folder run newest first, so PAGES_PER_FOLDER keeps the newest.
function byListingOrder(a: string, b: string): number {
  const newestFirst = DATED.test(a) && DATED.test(b) && folderOf(a) === folderOf(b)
  const [x, y] = newestFirst ? [b, a] : [a, b]
  return x < y ? -1 : x > y ? 1 : 0
}

function pageUrl(tenant: string, space: string, file: string): string {
  const parts = file.replace(/\.md$/, '').split('/').map(stripPrefix)
  if (parts.at(-1) === 'index') parts.pop()
  return ['/t', tenant, space, ...parts].join('/')
}

function routeUrl(tenant: string, firstSpace: string, file: string): string | null {
  const parts = file.replace(/\.vue$/, '').split('/')
  // Catch-alls render the markdown pages, which are already printed.
  if (parts.some((p) => p.startsWith('[...'))) return null
  if (parts.at(-1) === 'index') parts.pop()
  const underSpace = parts[0] === '[space]'
  const space = underSpace ? (ROUTE_SPACE[tenant]?.[parts[1] ?? ''] ?? firstSpace) : undefined
  const rest = (underSpace ? parts.slice(1) : parts).map((p) => p.replace(/^\[(.+)\]$/, '<$1>'))
  return ['/t', tenant, ...(space ? [space] : []), ...rest].join('/')
}

/** The pages-section lines for `focus`: URLs, `…(+N more pages)` count lines, then `note:` lines. */
export function contextPages(focus: string, files: FocusFiles): string[] {
  if (focus === 'homepage') {
    return ['/', ...Object.entries(files.tenants ?? {}).map(([t, space]) => `/t/${t}/${space}`)]
  }
  const spaces = Object.keys(files.spaces).filter((s) => !EXCLUDED_SPACES[focus]?.includes(s))
  const urls = new Set<string>()
  for (const space of spaces) {
    urls.add(`/t/${focus}/${space}`)
    for (const file of [...files.spaces[space]!].sort(byListingOrder)) urls.add(pageUrl(focus, space, file))
  }
  // Long folders (a Digest archive) bury the links a visit follows; `urls` stays whole for the de-dup below.
  const counts = new Map<string, number>()
  const lines: string[] = []
  for (const u of urls) {
    const parent = u.slice(0, u.lastIndexOf('/'))
    const n = (counts.get(parent) ?? 0) + 1
    counts.set(parent, n)
    if (n <= PAGES_PER_FOLDER) lines.push(u)
  }
  for (const [parent, n] of counts) {
    if (n > PAGES_PER_FOLDER) lines.push(`${parent}/… (+${n - PAGES_PER_FOLDER} more pages)`)
  }
  // `[space]` routes print under the first Space in the routing map (the shop, not the gallery).
  for (const file of [...files.routes].sort()) {
    const url = spaces[0] ? routeUrl(focus, spaces[0], file) : null
    if (!url || urls.has(url)) continue
    urls.add(url)
    const listing = LISTING_ONLY[focus]?.some((name) => url.endsWith(`/${name}`))
    lines.push(listing ? `${url} (listing-only)` : url)
  }
  return [...lines, ...(NOTES[focus] ?? []).map((n) => `note: ${n}`)]
}

// ── FS shell ─────────────────────────────────────────────────────────────────

function listFiles(dir: string, ext: string): string[] {
  if (!existsSync(dir)) return []
  return (readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith(ext))
}

async function main(): Promise<void> {
  const focus = process.argv[2] ?? ''
  if (!FOCUSES.includes(focus)) fail(`unknown focus "${focus}": expected ${FOCUSES.join(' | ')}`)
  const mapFile = join(root, '.nuxt/routing.mjs')
  if (!existsSync(mapFile)) fail('.nuxt/routing.mjs is missing: run pnpm install')
  const { routingMap } = (await import(pathToFileURL(mapFile).href)) as {
    routingMap: Record<string, Record<string, unknown>>
  }
  const spaces: Record<string, string[]> = {}
  const tenants: Record<string, string> = {}
  if (focus === 'homepage') {
    for (const [t, map] of Object.entries(routingMap)) tenants[t] = Object.keys(map)[0]!
  } else {
    for (const space of Object.keys(routingMap[focus] ?? {})) {
      spaces[space] = listFiles(join(root, 'layers', focus, 'content', space, 'pages'), '.md')
    }
  }
  const routes = listFiles(join(root, 'layers', focus, 'app/pages/t', focus), '.vue')
  process.stdout.write(contextPages(focus, { spaces, routes, tenants }).join('\n') + '\n')
}

runIfMain(import.meta.url, main)
