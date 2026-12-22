import { describe, expect, it } from 'vitest'
import { journalTabTitle } from '../../app/utils/tabTitle.ts'

describe('journalTabTitle', () => {
  it('ends a page title in the Journal\'s name, naming the Space only when it is not current', () => {
    expect(journalTabTitle('current', 'Ideas & learnings')).toBe('Ideas & learnings · The Journal')
    expect(journalTabTitle('archived', 'Ideas & learnings')).toBe('Ideas & learnings · archived · The Journal')
  })

  it('names the Space root by the site alone, never repeating a name', () => {
    expect(journalTabTitle('current')).toBe('The Journal')
    expect(journalTabTitle('archived')).toBe('archived · The Journal')
  })
})
