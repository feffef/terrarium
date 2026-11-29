// An Inventor's live, funded and unfunded tally, shared by the profile and the
// Inventors index.
import { describe, expect, it } from 'vitest'
import { tinkerfundTally, tinkerfundTallyText } from '../../app/utils/inventor.ts'
import { deriveCampaignStatus } from '../../app/utils/status.ts'
import { NOW } from './support.ts'

const card = (launch: string, end: string, pledged: number) => ({ status: deriveCampaignStatus({ launch, end, goal: 1000 }, pledged, NOW) })

describe('tinkerfundTally', () => {
  const cards = [card('-10d', '+10d', 0), card('-40d', '-10d', 1500), card('-40d', '-10d', 100), card('+5d', '+35d', 0)]

  it('counts live, funded and unfunded Campaigns, and no Upcoming one', () => {
    expect(tinkerfundTally(cards)).toEqual({ live: 1, funded: 1, unfunded: 1 })
  })

  it('is all zero without Campaigns', () => {
    expect(tinkerfundTally([])).toEqual({ live: 0, funded: 0, unfunded: 0 })
  })
})

describe('tinkerfundTallyText', () => {
  it('names the parts in the order asked and leaves zero ones out', () => {
    expect(tinkerfundTallyText({ live: 1, funded: 0, unfunded: 2 }, ['live', 'funded', 'unfunded'])).toBe('1 live, 2 unfunded')
    expect(tinkerfundTallyText({ live: 1, funded: 3, unfunded: 2 }, ['funded', 'unfunded'])).toBe('3 funded, 2 unfunded')
  })

  it('is empty when every named part is zero', () => {
    expect(tinkerfundTallyText({ live: 2, funded: 0, unfunded: 0 }, ['funded', 'unfunded'])).toBe('')
  })
})
