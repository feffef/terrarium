/** A Journal page's tab title; the Space root passes no page name, its own title being the site's. */
export function journalTabTitle(space: string, page?: string): string {
  return [page, space === 'current' ? '' : space, 'The Journal'].filter(Boolean).join(' · ')
}
