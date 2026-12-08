/** `qa` holds fixtures for the e2e tests: never indexed (issue #3957). */
export const journalRobots = (space: string) => (space === 'qa' ? 'noindex, nofollow' : undefined)
