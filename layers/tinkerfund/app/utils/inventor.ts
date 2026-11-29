import type { CampaignStatus } from './status'

export interface TinkerfundTally {
  live: number
  funded: number
  unfunded: number
}

/** How an Inventor's Campaigns stand; Upcoming ones count in none. */
export function tinkerfundTally(cards: { status: CampaignStatus }[]): TinkerfundTally {
  const count = (test: (s: CampaignStatus) => boolean) => cards.filter((c) => test(c.status)).length
  return {
    live: count((s) => s.state === 'live'),
    funded: count((s) => s.outcome === 'funded'),
    unfunded: count((s) => s.outcome === 'unfunded'),
  }
}

/** "1 live, 1 funded": the named parts of a tally, zero ones left out. */
export function tinkerfundTallyText(tally: TinkerfundTally, parts: (keyof TinkerfundTally)[]): string {
  return parts.filter((p) => tally[p]).map((p) => `${tally[p]} ${p}`).join(', ')
}
