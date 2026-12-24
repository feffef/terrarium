// audit-skills step 5 writes prose into a Skill Inventory entry; hand-folded
// text broke `validate:content` (a line ending in `word-`) and re-stringifying
// the document re-flows every other folded note. This appends the new
// `observations` entry, and optionally sets `auditSummary` (added if missing)
// and replaces `role`, by editing only those ranges of the source text.
// Refuses a result the Inventory schema rejects or `validate-skill-cadence`
// would (a Routine's schedule restated), or a note outside 300-500 words;
// nothing is written then. The summary is not cadence-checked, as in that
// check.
//
// Usage: tsx .agents/skills/audit-skills/scripts/append-note.ts <skill>
//   --note TEXT|- [--summary TEXT] [--role TEXT] [--today YYYY-MM-DD]
//   `<skill>` is the entry's file name without `.yml`; `-` reads the note from
//   stdin. `--today` (default: today, UTC) dates the note and the summary.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isMap, isScalar, isSeq, parseDocument } from 'yaml'
import { skillSchema } from '../../../../layers/journal/tenant.config.ts'
import { fail, flagValue, root, runIfMain } from '../../../../scripts/lib/cli.ts'
import { findCadenceViolations } from '../../../../scripts/gate/validate-skill-cadence.ts'
import { INVENTORY_DIR } from '../../../../scripts/session/audit-skills.ts'
import { NOTE_WORDS, wordCount } from './prune-observations.ts'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const WIDTH = 80

interface Changes {
  today: string
  note: string
  summary?: string
  role?: string
}

/** A `>-` block at `indent` spaces. A word ending in `x-` stays on its line
 *  with the next one: the fold would turn the break into a space and split
 *  the word (`foldedHyphens` in validate-content-schema.ts). */
export function fold(text: string, indent: number): string {
  const pad = ' '.repeat(indent)
  const tokens: string[] = []
  for (const word of text.match(/\S+/g) ?? []) {
    if (tokens.length && /[A-Za-z0-9]-$/.test(tokens.at(-1)!)) tokens[tokens.length - 1] += ` ${word}`
    else tokens.push(word)
  }
  if (/[A-Za-z0-9]-$/.test(tokens.at(-1) ?? '')) throw new Error('text must not end in a hyphen after an alphanumeric: the fold would split it')
  const lines: string[] = []
  for (const token of tokens) {
    const last = lines.length - 1
    if (last >= 0 && lines[last]!.length + 1 + token.length <= WIDTH) lines[last] += ` ${token}`
    else lines.push(pad + token)
  }
  return lines.join('\n') + '\n'
}

const field = (key: string, value: string) => `${key}: >-\n${fold(value, 2)}`

/** Replaces the whole `key: value` pair; throws if the key is absent. */
function replacePair(text: string, key: string, block: string): string {
  const doc = parseDocument(text)
  const pair = isMap(doc.contents) ? doc.contents.items.find((p) => isScalar(p.key) && p.key.value === key) : undefined
  const keyRange = isScalar(pair?.key) ? pair.key.range : undefined
  const valueRange = (pair?.value as { range?: [number, number, number] } | null)?.range
  if (!keyRange || !valueRange) throw new Error(`entry has no \`${key}\``)
  const end = text[valueRange[2]] === '\n' ? valueRange[2] + 1 : valueRange[2]
  return text.slice(0, keyRange[0]) + block + text.slice(end)
}

/** The entry's new text; throws when the result fails the schema or the cadence check. */
export function appendNote(text: string, changes: Changes): string {
  const { today, note, summary, role } = changes
  if (!ISO_DATE.test(today)) throw new Error(`today must be YYYY-MM-DD, got ${today}`)
  const item = `  - date: "${today}"\n    note: >-\n${fold(note, 6)}`
  const obs = parseDocument(text).get('observations', true)
  let result: string
  if (isSeq(obs) && obs.items.length && obs.range) {
    const end = obs.range[2]
    result = text.slice(0, end) + (text[end - 1] === '\n' ? '' : '\n') + item + text.slice(end)
  } else result = replacePair(text, 'observations', `observations:\n${item}`)
  if (summary !== undefined) {
    const block = `auditSummary:\n  date: "${today}"\n  text: >-\n${fold(summary, 4)}`
    result = parseDocument(result).has('auditSummary')
      ? replacePair(result, 'auditSummary', block)
      : result.replace(/^observations:/m, (key) => block + key)
  }
  if (role !== undefined) result = replacePair(result, 'role', field('role', role))

  const parsed = skillSchema.safeParse(parseDocument(result).toJS())
  if (!parsed.success) throw new Error(`schema refuses the result:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`)
  const cadence = [note, role ?? ''].flatMap((t) => findCadenceViolations(t))
  if (cadence.length) throw new Error(`restates a Routine's schedule ("${cadence[0]!.match}"): see validate-skill-cadence`)
  return result
}

/** Throws when the note is outside the word range the Skill asks for. */
export function checkNoteLength(note: string): void {
  const n = wordCount(note)
  if (n < NOTE_WORDS.min || n > NOTE_WORDS.max) throw new Error(`note has ${n} words (${NOTE_WORDS.min}-${NOTE_WORDS.max})`)
}

function main(): void {
  try {
    const argv = process.argv.slice(2)
    const skill = argv[0]
    if (!skill || skill.startsWith('--')) throw new Error('usage: append-note.ts <skill> --note TEXT|- [--summary TEXT] [--role TEXT] [--today YYYY-MM-DD]')
    const noteArg = flagValue(argv, '--note')
    if (noteArg === undefined) throw new Error('--note is required')
    const path = join(root, INVENTORY_DIR, `${skill}.yml`)
    const changes: Changes = {
      today: flagValue(argv, '--today') ?? new Date().toISOString().slice(0, 10),
      note: noteArg === '-' ? readFileSync(0, 'utf8') : noteArg,
      summary: flagValue(argv, '--summary'),
      role: flagValue(argv, '--role'),
    }
    checkNoteLength(changes.note)
    writeFileSync(path, appendNote(readFileSync(path, 'utf8'), changes))
    console.log(`append-note: updated ${join(INVENTORY_DIR, `${skill}.yml`)}`)
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err))
  }
}

runIfMain(import.meta.url, main)
