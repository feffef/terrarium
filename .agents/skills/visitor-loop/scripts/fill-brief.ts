// Fills visitor-brief.md for the three visitors of a visit (SKILL.md step 2),
// taking the focus and lens rows from SKILL.md so each fact keeps one home.
//
// Usage:  tsx .agents/skills/visitor-loop/scripts/fill-brief.ts <focus> --url <URL> --context <file> --out <dir>
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { extractFlag, fail, root, runIfMain } from '../../../../scripts/lib/cli.ts'

const SKILL_DIR = join(root, '.agents/skills/visitor-loop')
const VISITORS = [
  { id: 'blind', lens: 'first-time visitor' },
  { id: 'editor', lens: 'content editor' },
  { id: 'ui', lens: 'UI tester' },
]

/** The cells of every table row in `md` whose first cell (or second, for the focus table) is `key`. */
function row(md: string, key: string, col: number): string[] | undefined {
  const cells = md.split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()))
  return cells.find((c) => c[col] === key)
}

export interface BriefArgs { focus: string; url: string; contextFile: string; out: string }

/** The three filled briefs, keyed by visitor id. */
export function fillBriefs(brief: string, skill: string, a: BriefArgs): Record<string, string> {
  const focusRow = row(skill, a.focus, 1)
  if (!focusRow) fail(`unknown focus "${a.focus}": not in SKILL.md's focus table`)
  const [entry, note] = [focusRow[2]!.replace(/`/g, ''), focusRow[4] ?? '']
  const out: Record<string, string> = {}
  for (const { id, lens } of VISITORS) {
    const lensRow = row(skill, lens, 0)
    if (!lensRow) fail(`lens "${lens}" is not in SKILL.md's lens table`)
    const drop = id === 'blind' ? 'Informed access.' : 'Blind access.'
    const values: Record<string, string> = {
      URL: a.url, ENTRY: entry, NOTE: note, LENS: lens, LOOKS_FOR: lensRow[2]!, CONTEXT_FILE: a.contextFile,
      SCRATCH_DIR: join(a.out, `visitor-${id}`), SCRIPT_DIR: join(root, '.throwaway', `visitor-${id}`),
    }
    const text = brief
      .split('\n\n')
      .filter((p) => !p.startsWith(`**${drop}**`))
      .join('\n\n')
      .replace(/\{([A-Z_]+)\}/g, (m, k: string) => values[k] ?? m)
    const left = text.match(/\{[A-Z_]+\}/)
    if (left) fail(`unfilled placeholder ${left[0]}`)
    out[id] = text
  }
  return out
}

function main() {
  const a1 = extractFlag(process.argv.slice(2), '--url')
  const a2 = extractFlag(a1.rest, '--context')
  const a3 = extractFlag(a2.rest, '--out')
  const [focus] = a3.rest
  if (!focus || !a1.value || !a2.value || !a3.value) fail('usage: fill-brief.ts <focus> --url <URL> --context <file> --out <dir>')
  const read = (f: string) => readFileSync(join(SKILL_DIR, f), 'utf8')
  const briefs = fillBriefs(read('visitor-brief.md'), read('SKILL.md'), {
    focus, url: a1.value, contextFile: resolve(a2.value), out: resolve(a3.value),
  })
  for (const [id, text] of Object.entries(briefs)) {
    const path = join(resolve(a3.value), `brief-${id}.md`)
    writeFileSync(path, text)
    console.log(path)
  }
}

runIfMain(import.meta.url, main)
