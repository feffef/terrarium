// Drift gate for pre-rendered mermaid SVGs (issue #379, ADR-0024). Part of the
// always-run gate FLOOR (package.json `gate`; scripts/gate/gate.ts FLOOR), alongside
// `verify:skills-lock`. Mirrors that drift-check pattern: it re-derives each
// diagram's content-hash key from the source and fails if the committed SVG is
// missing (a diagram changed or was added but `pnpm render:mermaid` wasn't run),
// empty, orphaned (an SVG with no live source), drawn by another mermaid version
// than the installed one, or unsafe to v-html (app/utils/svg.ts). It reads files
// ONLY — it never launches a browser, so it runs in the FLOOR before CI installs
// Chromium, and in the prod container, which has none (#379).
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { svgHazard } from '../../app/utils/svg.ts'
import { committedSvgKeys, discoverDiagrams, svgPathFor } from './mermaid-files.ts'
import { root, runIfMain } from '../lib/cli.ts'

export interface MermaidDrift {
  /** Source diagrams whose committed SVG is absent — render is stale/missing. */
  missing: { file: string; key: string }[]
  /** Committed SVGs with no matching live source — delete them. */
  orphaned: string[]
}

/** Pure reconciliation (no fs, so unit-testable): given the live diagram keys
 *  (+ their source files) and the on-disk SVG keys, report missing + orphaned. */
export function diffMermaid(
  live: { file: string; key: string }[],
  onDiskKeys: string[],
): MermaidDrift {
  const onDisk = new Set(onDiskKeys)
  const liveKeys = new Set(live.map((d) => d.key))
  return {
    missing: live.filter((d) => !onDisk.has(d.key)).map((d) => ({ file: d.file, key: d.key })),
    orphaned: onDiskKeys.filter((k) => !liveKeys.has(k)).sort(),
  }
}

/** The version that drew `svg`, when it isn't the installed one. */
export function staleVersion(svg: string, installed: string): string | undefined {
  const drawn = /data-mermaid-version="([^"]*)"/.exec(svg)?.[1] ?? 'unknown'
  return drawn === installed ? undefined : drawn
}

async function main(): Promise<void> {
  const diagrams = await discoverDiagrams()
  const onDisk = committedSvgKeys()
  const drift = diffMermaid(diagrams, onDisk)
  const installed = (JSON.parse(readFileSync(join(root, 'node_modules/mermaid/package.json'), 'utf8')) as { version: string }).version
  const svgs = onDisk.map(svgPathFor).map((file) => ({ file, svg: readFileSync(join(root, file), 'utf8') }))
  const unsafe = svgs.map(({ file, svg }) => ({ file, hazard: svgHazard(svg) })).filter((u) => u.hazard)
  // Empty files are reported as EMPTY below.
  const stale = svgs
    .filter(({ svg }) => svg)
    .map(({ file, svg }) => ({ file, drawn: staleVersion(svg, installed) }))
    .filter((s) => s.drawn)

  // A `missing` entry means no SVG for that key; separately guard a present-but-
  // zero-byte file (a botched write) that `missing` wouldn't catch.
  const empty = diagrams
    .map((d) => svgPathFor(d.key))
    .filter((rel) => existsSync(join(root, rel)) && statSync(join(root, rel)).size === 0)

  if (drift.missing.length === 0 && drift.orphaned.length === 0 && empty.length === 0 && unsafe.length === 0 && stale.length === 0) {
    console.log(`validate-mermaid-svgs: PASS — ${diagrams.length} diagram(s) match their committed SVGs`)
    return
  }

  console.error('\nvalidate-mermaid-svgs: FAIL — committed mermaid SVGs are out of sync (ADR-0024).')
  for (const m of drift.missing) console.error(`  MISSING   ${svgPathFor(m.key)} — for ${m.file}`)
  for (const f of empty) console.error(`  EMPTY     ${f} — committed SVG is zero bytes`)
  for (const s of stale) console.error(`  STALE     ${s.file} — drawn by mermaid ${s.drawn}, installed ${installed}`)
  for (const u of unsafe) console.error(`  UNSAFE    ${u.file} — ${u.hazard}`)
  for (const k of drift.orphaned) {
    console.error(`  ORPHANED  ${svgPathFor(k)} — no live \`\`\`mermaid source hashes to this SVG`)
  }
  console.error('\nRegenerate with `pnpm render:mermaid` (author-time; drives Chromium), then commit the SVGs.\n')
  process.exit(1)
}

runIfMain(import.meta.url, main)
