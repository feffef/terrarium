// WCAG AA (4.5:1) for the Blog's grey text and selected Tag chip, in both
// schemes (#4329). Reads theme.css so the stylesheet stays the only home of the
// colours; Persona accents used as text are not covered.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../../app/assets/theme.css', import.meta.url), 'utf8')

type Vars = Record<string, string>

const declarations = (body: string): Vars =>
  Object.fromEntries([...body.matchAll(/(--bl-[\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!]))

const light = declarations(/^:root \{([\s\S]*?)^\}/m.exec(css)![1]!)
const dark = { ...light, ...declarations(/^ {2}:root \{([\s\S]*?)^ {2}\}/m.exec(css)![1]!) }

/** A token's hex value, following `var()` aliases. */
function hex(v: Vars, name: string): string {
  const value = v[name]!
  const alias = /^var\((--[\w-]+)\)$/.exec(value)
  return alias ? hex(v, alias[1]!) : value
}

function luminance(colour: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const s = parseInt(colour.slice(i, i + 2), 16) / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

describe.each([['light', light], ['dark', dark]] as const)('blog %s theme text', (_, v) => {
  it.each([
    ['--bl-faint', '--bl-bg'],
    ['--bl-faint', '--bl-surface'],
    ['--bl-muted', '--bl-bg'],
    ['--bl-muted', '--bl-surface'],
    ['--bl-on-accent', '--bl-accent'],
  ])('%s on %s reaches 4.5:1', (fg, bg) => {
    expect(contrast(hex(v, fg), hex(v, bg))).toBeGreaterThanOrEqual(4.5)
  })
})

describe('the selected Tag chip', () => {
  it('takes its text colour from --bl-on-accent', () => {
    expect(css).toMatch(/\.tag-chip\.active \{ color: var\(--bl-on-accent\);/)
  })
})

// A fade lowers the rendered contrast below what the tokens promise.
describe('tag counts and meanings', () => {
  it.each(['tag-count', 'tag-meaning'])('.%s is not faded', (name) => {
    const rules = [...css.matchAll(new RegExp(`\\.${name} \\{[^}]*\\}`, 'g'))]
    expect(rules.length).toBeGreaterThan(0)
    for (const [rule] of rules) expect(rule).not.toContain('opacity')
  })
})
