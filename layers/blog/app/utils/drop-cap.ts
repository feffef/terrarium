// The accent drop cap only suits a post whose first paragraph opens on plain
// (or emphasised) text whose first two characters are letters (theme.css): on a
// link or code span, ::first-letter would split it from its own first letter,
// and a one-letter word ("A", "I", also "I'm") reads as a stray big capital.
export function opensOnWord(body: { value?: unknown[] } | undefined): boolean {
  // Minimark node: [tag, props, ...children]; look through em/strong only.
  let node: unknown = body?.value?.[0]
  if (!Array.isArray(node) || node[0] !== 'p') return false
  node = node[2]
  while (Array.isArray(node) && (node[0] === 'em' || node[0] === 'strong')) node = node[2]
  return typeof node === 'string' && /^\p{L}{2}/u.test(node.trimStart())
}
