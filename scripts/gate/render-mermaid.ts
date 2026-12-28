// Author-time mermaid pre-renderer (issue #379, ADR-0024). Renders each fenced
// ```mermaid block in the content tree to a committed, theme-adaptive inline SVG
// so the browser ships ZERO mermaid JS. This is the ONLY step that drives a
// browser — CI and prod only read the committed `.svg` files (the prod container
// has no browser, the hard constraint). Re-run it whenever a diagram changes;
// `verify:mermaid` (in the gate floor) fails if you forget.
//
//   pnpm render:mermaid          # render any diagram whose SVG is missing/stale
//   pnpm render:mermaid --force  # re-render every diagram
//   pnpm render:mermaid --check  # render to memory, report drift, write nothing
//
// How theming survives as a static SVG: render with `theme: 'base'` and each
// colour token (DIAGRAM_TOKENS) set to a unique sentinel hex, then rewrite each
// sentinel → `var(<css-var>, <fallback>)`. The result re-resolves against the
// host Tenant's `--diagram-*` palette and `prefers-color-scheme: dark` with no
// JS. Font family/size are baked (they drive getBBox layout geometry): each
// diagram is drawn in its Tenant's font — see app/utils/mermaid.ts.
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchChromium } from '../lib/chromium.ts'
import { DIAGRAM_TOKENS, DIAGRAM_TOKEN_FALLBACKS, type MermaidFont } from '../../app/utils/mermaid.ts'
import {
  type Diagram,
  committedSvgKeys,
  discoverDiagrams,
  svgPathFor,
  SVG_DIR,
} from './mermaid-files.ts'
import { diffMermaid } from './validate-mermaid-svgs.ts'
import { root, runIfMain } from '../lib/cli.ts'

// A unique, deliberately-unusual sentinel hex per colour token — far from any
// palette or author `classDef` colour so the rewrite can't hit a real value.
const TOKEN_NAMES = Object.keys(DIAGRAM_TOKENS)
export const SENTINELS: Record<string, string> = Object.fromEntries(
  TOKEN_NAMES.map((name, i) => [name, `#f0${(0xa0 + i).toString(16).padStart(2, '0')}01`]),
)

function themeVariables(font: MermaidFont): Record<string, string> {
  return {
    ...Object.fromEntries(TOKEN_NAMES.map((name) => [name, SENTINELS[name]!])),
    fontFamily: font.fontFamily,
    fontSize: font.fontSize,
  }
}

/** Rewrite each sentinel hex in a rendered SVG to its live `var(--diagram-*, fallback)`. */
export function themeSvg(svg: string): string {
  let out = svg
  for (const name of TOKEN_NAMES) {
    const sentinel = SENTINELS[name]!
    const cssVar = DIAGRAM_TOKENS[name]!
    const fallback = DIAGRAM_TOKEN_FALLBACKS[name]!
    out = out.replaceAll(sentinelPattern(sentinel), `var(${cssVar}, ${fallback})`)
  }
  return out
}

/** Mermaid 13 marks the SVG `role="img"`, which hides its labels from screen
 *  readers because the drawing has no accessible name. Keep them readable. */
export function exposeLabels(svg: string): string {
  return svg.replace(/(<svg [^>]*?)role="img"/, '$1role="graphics-document document"')
}

/** Any of this run's actual theme sentinels (SENTINELS) still present in the
 *  rendered SVG — a signal a token leaked into a derived shade the rewrite missed.
 *  Derived from SENTINELS itself, not a fixed `#f0aX01` pattern, so it can't
 *  silently stop matching once a 17th token pushes a sentinel past `#f0af01`, and
 *  it never false-flags a non-sentinel hex in that family (issue #346 review). */
export function leftoverSentinels(svg: string): string[] {
  return Object.values(SENTINELS).filter((sentinel) => sentinelPattern(sentinel).test(svg))
}

/** Colours mermaid computes from another colour, declared on the root `<svg>`.
 *  One computed from a sentinel is no sentinel, so it would ignore the Tenant:
 *  name its theme variable in DIAGRAM_TOKENS. */
export function derivedColours(svg: string): string[] {
  const root = svg.slice(0, svg.indexOf('>'))
  return [...root.matchAll(/(--[\w-]+):var\((--mermaid-[\w-]+),color\(from/g)].map((m) => m[2]!)
}

// d3/mermaid write a sentinel as hex, sometimes upper-cased, or as `rgba()`
// with an alpha of its own (the edge-label wrapper), which the token replaces.
function sentinelPattern(sentinel: string): RegExp {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(sentinel.slice(i, i + 2), 16))
  return new RegExp(`${sentinel}|rgba\\(${r}, ?${g}, ?${b}, ?[\\d.]+\\)`, 'gi')
}

async function renderOne(page: import('playwright-core').Page, diagram: Diagram): Promise<string> {
  const raw = await page.evaluate(
    async ({ code, id, themeVariables }) => {
      // `mermaid` is set on the global by the UMD bundle addScriptTag injected
      // below; this callback runs in-browser, where globalThis === window.
      const mermaid = (globalThis as unknown as { mermaid: typeof import('mermaid').default }).mermaid
      // `layout` and `flowchart` pin looks the repo's diagrams were drawn with,
      // which mermaid 12 and 13 changed: layout engine, wrapping width, curves
      // (issue #1550, #4428).
      mermaid.initialize({
        startOnLoad: false,
        theme: 'base',
        themeVariables,
        securityLevel: 'strict',
        layout: 'dagre',
        flowchart: { wrappingWidth: 200, minNodeWidth: 0, curve: 'basis' },
      })
      const { svg, warnings } = await mermaid.render(id, code)
      // An ignored config key or theme variable changes the drawing silently.
      if (warnings.length) throw new Error(warnings.map((w) => w.message).join('; '))
      return svg
    },
    { code: diagram.source, id: `d-${diagram.key}`, themeVariables: themeVariables(diagram.font) },
  )
  return `${exposeLabels(themeSvg(raw)).trim()}\n`
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  const force = argv.includes('--force')
  const check = argv.includes('--check')

  const diagrams = await discoverDiagrams()
  if (diagrams.length === 0) {
    console.log('render-mermaid: no ```mermaid blocks found in content — nothing to render')
    return
  }

  const mermaidUmd = join(root, 'node_modules/mermaid/dist/mermaid.min.js')
  if (!existsSync(mermaidUmd)) {
    throw new Error(`render-mermaid: mermaid dist not found at ${mermaidUmd} (run \`pnpm install\`)`)
  }

  // Measure against the SAME webfont the browser will display (each Tenant's
  // woff2, under the family its page serves) — the build container has no
  // matching font installed, so without this mermaid's getBBox measures a
  // fallback and the baked geometry is wrong for real readers (issue #379).
  // Inline as a data: URI so the render never touches the network.
  // `format('woff2')` is only a support hint; Chromium applies a variable
  // file's weight axis under it just as under `woff2-variations`.
  const fonts = [...new Map(diagrams.map((d) => [d.font.face, d.font])).values()]
  const fontCss = fonts
    .map((font) => {
      const woff2 = join(root, font.woff2)
      if (!existsSync(woff2)) throw new Error(`render-mermaid: diagram font not found at ${woff2}`)
      return (
        `@font-face{font-family:'${font.face}';font-style:normal;font-weight:${font.weight};` +
        `src:url(data:font/woff2;base64,${readFileSync(woff2).toString('base64')}) format('woff2');}`
      )
    })
    .join('')

  const browser = await launchChromium()
  const drift: string[] = []
  try {
    const page = await browser.newPage()
    await page.setContent('<!doctype html><html><body></body></html>')
    await page.addStyleTag({ content: fontCss })
    // Block until the face is actually parsed and loadable, or mermaid's first
    // getBBox races the font swap and measures the fallback anyway. `document`
    // is reached via globalThis (this callback runs in-browser, but is typed in
    // the Node context, which has no DOM lib — same cast the render callback uses).
    await page.evaluate(async (specs) => {
      const fonts = (
        globalThis as unknown as {
          document: { fonts: { load(f: string): Promise<unknown>; ready: Promise<unknown> } }
        }
      ).document.fonts
      for (const spec of specs) await fonts.load(spec)
      await fonts.ready
    }, fonts.map((font) => `${font.fontSize} '${font.face}'`))
    await page.addScriptTag({ content: readFileSync(mermaidUmd, 'utf-8') })

    mkdirSync(join(root, SVG_DIR), { recursive: true })
    for (const diagram of diagrams) {
      const outAbs = join(root, svgPathFor(diagram.key))
      const svg = await renderOne(page, diagram)
      const leftover = leftoverSentinels(svg)
      if (leftover.length) {
        throw new Error(
          `render-mermaid: unrewritten theme sentinels ${leftover.join(', ')} in ${diagram.file} — ` +
            'a colour token leaked into a mermaid-derived shade; extend DIAGRAM_TOKENS handling.',
        )
      }
      const derived = derivedColours(svg)
      if (derived.length) {
        throw new Error(
          `render-mermaid: ${diagram.file} has colours no Tenant token sets (${derived.join(', ')}) — ` +
            'add their theme variables to DIAGRAM_TOKENS.',
        )
      }
      const current = existsSync(outAbs) ? readFileSync(outAbs, 'utf-8') : null
      if (current === svg && !force) {
        console.log(`render-mermaid: up to date  ${svgPathFor(diagram.key)}  (${diagram.file})`)
        continue
      }
      if (check) {
        drift.push(svgPathFor(diagram.key))
        console.log(`render-mermaid: WOULD WRITE ${svgPathFor(diagram.key)}  (${diagram.file})`)
        continue
      }
      writeFileSync(outAbs, svg)
      console.log(`render-mermaid: wrote        ${svgPathFor(diagram.key)}  (${diagram.file})`)
    }
  } finally {
    await browser.close()
  }

  const { orphaned } = diffMermaid(diagrams, committedSvgKeys())
  for (const key of orphaned) {
    if (check) {
      drift.push(svgPathFor(key))
      console.log(`render-mermaid: WOULD REMOVE ${svgPathFor(key)}  (orphaned)`)
      continue
    }
    unlinkSync(join(root, svgPathFor(key)))
    console.log(`render-mermaid: removed      ${svgPathFor(key)}  (orphaned)`)
  }

  if (check && drift.length) {
    console.error(`\nrender-mermaid --check: ${drift.length} SVG(s) out of date — run \`pnpm render:mermaid\``)
    process.exit(1)
  }
}

runIfMain(import.meta.url, main)
