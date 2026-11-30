// Curator prose cites issues and pull requests as `#N`, and may link a phrase to
// a page on this site as `[words](/t/...)`; both are linked at render time so
// authored Sites and Artifacts stay untouched (issue #2719). GitHub redirects an
// issue URL to the pull request of the same number. The href is plain text from
// the curator: nothing here reads another Tenant's data (ADR-0025). Keep link
// text free of glossary terms and backticks: gloss and code splits run first
// and would cut the link apart.
import { REPO_URL } from '../../../../app/utils/repo'

export type MiddenIssueRefPart = string | { ref: string; href: string } | { text: string; to: string }

// A site-relative link (not `//host`) or a plain `#N`.
const LINK_OR_REF = /\[([^\]]+)\]\((\/(?!\/)[^)\s]*)\)|(?<![\w/&#])#(\d+)(?!\w)/g

export function middenIssueRefParts(text: string): MiddenIssueRefPart[] {
  const parts: MiddenIssueRefPart[] = []
  let last = 0
  for (const m of text.matchAll(LINK_OR_REF)) {
    parts.push(text.slice(last, m.index))
    parts.push(m[1] ? { text: m[1], to: m[2]! } : { ref: `#${m[3]}`, href: `${REPO_URL}/issues/${m[3]}` })
    last = m.index + m[0].length
  }
  parts.push(text.slice(last))
  return parts.filter((p) => p !== '')
}

/** The note with each `[words](/path)` reduced to its words, for the list hook. */
export function middenStripLinks(text: string): string {
  return middenIssueRefParts(text)
    .map((p) => (typeof p === 'string' ? p : 'to' in p ? p.text : p.ref))
    .join('')
}
