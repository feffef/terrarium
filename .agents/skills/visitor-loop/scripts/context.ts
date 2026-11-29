// Prints the pages section of a visit's context file (issue #3767): the URLs
// a focus's visitors can open. SKILL.md step 2 holds the rest of the file.
//
// Usage:  tsx .agents/skills/visitor-loop/scripts/context.ts <focus>
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fail, root, runIfMain } from '../../../../scripts/lib/cli.ts'

export const FOCUSES = ['atlas', 'blog', 'journal', 'midden', 'tinkerfund', 'glassbox', 'homepage']

// Spaces SKILL.md's focus table leaves alone.
const EXCLUDED_SPACES: Record<string, string[]> = { glassbox: ['drafts'] }

// A route's Space when it is not the Tenant's first: the gallery shows only on qa.
const ROUTE_SPACE: Record<string, Record<string, string>> = { tinkerfund: { gallery: 'qa' } }

const NOTES: Record<string, string[]> = {
  tinkerfund: [
    '/t/tinkerfund redirects to /t/tinkerfund/prod',
    '/t/tinkerfund/qa is a component gallery, not a second shop',
  ],
  midden: ["the Midden Trench's active cause chip is a link marked aria-current"],
  blog: ['the Threads tab is /t/blog?view=threads; a wrong view silently shows the Latest list'],
  journal: ['digests and sessions are in-page anchors, so a link crawl finds few pages'],
}

export interface FocusFiles {
  /** Space → its `pages` markdown files, relative to the pages folder. */
  spaces: Record<string, string[]>
  /** The Tenant's `app/pages/t/<tenant>` Vue files, relative to that folder. */
  routes: string[]
}

const stripPrefix = (segment: string) => segment.replace(/^\d+\./, '')

function pageUrl(tenant: string, space: string, file: string): string {
  const parts = file.replace(/\.md$/, '').split('/').map(stripPrefix)
  if (parts.at(-1) === 'index') parts.pop()
  return ['/t', tenant, space, ...parts].join('/')
}

function routeUrl(tenant: string, firstSpace: string, file: string): string | null {
  const parts = file.replace(/\.vue$/, '').split('/')
  if (parts.some((p) => p.startsWith('[...'))) return null
  if (parts.at(-1) === 'index') parts.pop()
  const spaced = parts[0] === '[space]'
  const space = spaced ? (ROUTE_SPACE[tenant]?.[parts[1] ?? ''] ?? firstSpace) : undefined
  const rest = (spaced ? parts.slice(1) : parts).map((p) => p.replace(/^\[(.+)\]$/, '<$1>'))
  return ['/t', tenant, ...(space ? [space] : []), ...rest].join('/')
}

/** The pages-section lines for `focus`: URLs, then `note:` lines. */
export function contextPages(focus: string, files: FocusFiles): string[] {
  if (focus === 'homepage') return ['/']
  const spaces = Object.keys(files.spaces).filter((s) => !EXCLUDED_SPACES[focus]?.includes(s))
  const urls = new Set<string>()
  for (const space of spaces) {
    urls.add(`/t/${focus}/${space}`)
    for (const file of [...files.spaces[space]!].sort()) urls.add(pageUrl(focus, space, file))
  }
  const routes = new Set<string>()
  for (const file of [...files.routes].sort()) {
    const url = spaces[0] ? routeUrl(focus, spaces[0], file) : null
    if (url) routes.add(url)
  }
  const lines = [...urls]
  for (const url of routes) {
    if (urls.has(url)) continue
    const listsOthers = url !== `/t/${focus}` && [...routes].some((r) => r.startsWith(`${url}/`) && r.includes('<'))
    lines.push(listsOthers ? `${url} (listing-only)` : url)
  }
  return [...lines, ...(NOTES[focus] ?? []).map((n) => `note: ${n}`)]
}

// ── FS shell ─────────────────────────────────────────────────────────────────

function listFiles(dir: string, ext: string): string[] {
  if (!existsSync(dir)) return []
  return (readdirSync(dir, { recursive: true }) as string[])
    .map((f) => f.split('\\').join('/'))
    .filter((f) => f.endsWith(ext))
}

async function main(): Promise<void> {
  const focus = process.argv[2] ?? ''
  if (!FOCUSES.includes(focus)) fail(`unknown focus "${focus}": expected ${FOCUSES.join(' | ')}`)
  const spaces: Record<string, string[]> = {}
  if (focus !== 'homepage') {
    const mapFile = join(root, '.nuxt/routing.mjs')
    if (!existsSync(mapFile)) fail('.nuxt/routing.mjs is missing: run pnpm install')
    const { routingMap } = (await import(pathToFileURL(mapFile).href)) as {
      routingMap: Record<string, Record<string, unknown>>
    }
    for (const space of Object.keys(routingMap[focus] ?? {})) {
      spaces[space] = listFiles(join(root, 'layers', focus, 'content', space, 'pages'), '.md')
    }
  }
  const routes = listFiles(join(root, 'layers', focus, 'app/pages/t', focus), '.vue')
  process.stdout.write(contextPages(focus, { spaces, routes }).join('\n') + '\n')
}

runIfMain(import.meta.url, main)
