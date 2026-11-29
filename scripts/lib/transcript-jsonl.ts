// Leaf on purpose: it imports nothing from the repo, so the fail-closed
// Edit/Write/Bash guards can read a transcript without loading
// scripts/session/, whose breakage would lock a session out of repairing it
// (#3773).

/** Parse a transcript jsonl into records, skipping unparseable lines. */
export function parseTranscript(jsonl: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  for (const line of jsonl.split('\n')) {
    if (!line.trim()) continue
    try {
      out.push(JSON.parse(line))
    } catch {
      /* tolerate a torn final line */
    }
  }
  return out
}
