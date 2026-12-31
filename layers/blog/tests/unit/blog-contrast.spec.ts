// WCAG AA (4.5:1) for the Blog's grey text, selected Tag chip (#4329) and
// accent-coloured small text (#4520), in both schemes. Reads the sources so they
// stay the only home of the colours.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = (path: string) => readFileSync(new URL(`../../app/${path}`, import.meta.url), 'utf8')
const css = source('assets/theme.css')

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

// `color-mix(in srgb, a share%, b)`.
function mix(a: string, share: number, b: string): string {
  const channel = (i: number) => (parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (100 - share)) / 100
  return `#${[1, 3, 5].map((i) => Math.round(channel(i)).toString(16).padStart(2, '0')).join('')}`
}

const personaAccents = [...source('utils/personas.ts').matchAll(/name: '(\w+)', accent: '(#[0-9a-f]{6})'/g)]
  .map((m) => [m[1]!, m[2]!] as const)

const share = (text: string, accent: string) =>
  Number(new RegExp(`color-mix\\(in srgb, ${accent} (\\d+)%, var\\(--bl-ink\\)`).exec(text)?.[1])

describe('accent-coloured small text', () => {
  it('finds the four Persona accents', () => {
    expect(personaAccents).toHaveLength(4)
  })

  describe.each([['light', light], ['dark', dark]] as const)('%s', (_, v) => {
    const textShare = share(css, 'var\\(--bl-accent\\)')
    // The page wash sets --bl-accent to the theme's own on /t/blog.
    it.each([['theme', hex(v, '--bl-accent')] as const, ...personaAccents])('%s reaches 4.5:1', (_, accent) => {
      for (const bg of ['--bl-bg', '--bl-surface']) {
        expect(contrast(mix(accent, textShare, hex(v, '--bl-ink')), hex(v, bg))).toBeGreaterThanOrEqual(4.5)
      }
    })
  })

  // The "About me" label sits under the panel's white shine, which lowers
  // contrast in the dark scheme; take it at full strength.
  it.each(personaAccents)('keeps the %s label readable on the dark panel shine', (_, accent) => {
    const alpha = Number(/rgba\(255, 255, 255, ([\d.]+)\)/.exec(dark['--bl-glass-shine']!)?.[1])
    const shone = mix('#ffffff', alpha * 100, hex(dark, '--bl-surface'))
    const text = mix(accent, share(css, 'var\\(--bl-accent\\)'), hex(dark, '--bl-ink'))
    expect(contrast(text, shone)).toBeGreaterThanOrEqual(4.5)
  })

  it('takes the mix in theme.css, except for large text', () => {
    const raw = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => /(?<![-\w])color: var\(--bl-accent\);/.test(m[2]!))
      .map((m) => m[1]!.trim().replace(/\s+/g, ' '))
    expect(raw).toEqual([
      '.bl .feed .post-link:hover :is(h2, h3)',
      '.bl .prose--cap > p:first-child::first-letter, .bl .prose--cap > div > p:first-child::first-letter',
    ])
  })

  it.each([
    'components/blog/FeedItem.vue',
    'pages/t/blog/index.vue',
    'pages/t/blog/[space]/[...slug].vue',
    'components/blog/NotFound.global.vue',
  ])('takes the mix for Persona names in %s', (path) => {
    expect(source(path)).toContain(':style="{ color: personaTextColour(')
    expect(source(path)).not.toMatch(/color: personaMeta\(/)
  })

  it('mixes the same share in the script helper', () => {
    const textShare = share(css, 'var\\(--bl-accent\\)')
    expect(share(source('utils/personas.ts'), '\\$\\{personaMeta\\(slug\\)\\.accent\\}')).toBe(textShare)
  })

  it.each(personaAccents)('keeps white readable on the current %s card', (_, accent) => {
    const fill = Number(/color-mix\(in srgb, var\(--pa\) (\d+)%, black\)/.exec(source('components/blog/Network.vue'))?.[1])
    expect(contrast('#ffffff', mix(accent, fill, '#000000'))).toBeGreaterThanOrEqual(4.5)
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
