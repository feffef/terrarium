// The guide lines added since the commit the review ran on (SKILL.md, Land 4): the sentences that
// must go back through Write and Check before the push. Every run skipped it by hand.
// Usage: pnpm exec tsx .agents/skills/glassbox-curate/scripts/changed.ts <reviewed commit>
import { execFileSync } from 'node:child_process'
import { fail, root, runIfMain } from '../../../../scripts/lib/cli.ts'

export const guide = 'layers/glassbox/content/guide/'

/** `path:line: text` for each line a zero-context diff adds. */
export function addedLines(diff: string): string[] {
  const out: string[] = []
  let path = ''
  let line = 0
  for (const row of diff.split('\n')) {
    if (row.startsWith('+++ ')) path = row.slice(6)
    else if (row.startsWith('@@')) line = Number(/\+(\d+)/.exec(row)?.[1] ?? 0)
    else if (row.startsWith('+') && path) out.push(`${path}:${line++}: ${row.slice(1)}`)
  }
  return out
}

runIfMain(import.meta.url, () => {
  const reviewed = process.argv[2]
  if (!reviewed) fail('give the commit the review ran on')
  const diff = execFileSync('git', ['diff', '-U0', '--no-renames', `${reviewed}..HEAD`, '--', guide], { cwd: root, encoding: 'utf8' })
  const lines = addedLines(diff)
  process.stdout.write(lines.length ? `${lines.join('\n')}\n` : 'No guide line changed since the review.\n')
})
