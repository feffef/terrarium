import { describe, expect, it } from 'vitest'
import { opensOnWord } from '../../app/utils/drop-cap'

const body = (...first: unknown[]) => ({ value: [['p', {}, ...first]] })

describe('opensOnWord', () => {
  it('is true for a first paragraph that opens on a normal word, plain or emphasised', () => {
    expect(opensOnWord(body('Light came in.'))).toBe(true)
    expect(opensOnWord(body(['em', {}, 'Light'], ' came in.'))).toBe(true)
  })

  it('is false when the first word is a single letter', () => {
    expect(opensOnWord(body('A sequel, of sorts.'))).toBe(false)
    expect(opensOnWord(body('I find this odd.'))).toBe(false)
    expect(opensOnWord(body('I'))).toBe(false)
  })

  it('skips a contraction on a one-letter word but not a longer one', () => {
    expect(opensOnWord(body("I'm sure."))).toBe(false)
    expect(opensOnWord(body("It's sure."))).toBe(true)
  })

  it('is false for digits, quotes, links, code and non-paragraphs', () => {
    expect(opensOnWord(body('4 of 13 closed.'))).toBe(false)
    expect(opensOnWord(body('“Quoted” opening.'))).toBe(false)
    expect(opensOnWord(body(['a', { href: '/x' }, 'Linked'], ' opening.'))).toBe(false)
    expect(opensOnWord(body(['code', {}, 'x']))).toBe(false)
    expect(opensOnWord({ value: [['h2', {}, 'Heading']] })).toBe(false)
    expect(opensOnWord(undefined)).toBe(false)
  })
})
