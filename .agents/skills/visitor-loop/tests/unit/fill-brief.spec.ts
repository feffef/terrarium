// Unit tests for the brief filler's pure core: the blind brief must never
// carry the context file, and no placeholder may survive.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fillBriefs } from '../../scripts/fill-brief.ts'

const dir = join(import.meta.dirname, '../..')
const read = (f: string) => readFileSync(join(dir, f), 'utf8')
const args = { focus: 'glassbox', url: 'http://localhost:3000', contextFile: '/tmp/ctx.md', out: '/tmp/out' }

describe('fillBriefs()', () => {
  const briefs = fillBriefs(read('visitor-brief.md'), read('SKILL.md'), args)

  it('gives the blind brief no context path and the informed ones their own', () => {
    expect(briefs.blind).not.toContain('/tmp/ctx.md')
    expect(briefs.blind).not.toContain('Informed access')
    expect(briefs.ui).toContain('/tmp/ctx.md')
    expect(briefs.ui).not.toContain('Blind access')
  })

  it('leaves no placeholder and fills the focus and lens rows', () => {
    for (const text of Object.values(briefs)) expect(text).not.toMatch(/\{[A-Z_]+\}/)
    expect(briefs.editor).toContain('http://localhost:3000/t/glassbox/guide')
    expect(briefs.editor).toContain('Leave the `drafts` Space alone.')
    expect(briefs.ui).toContain('/tmp/out/visitor-ui')
  })
})
