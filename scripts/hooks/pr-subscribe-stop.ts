// Stop hook for #2961: blocks the stop once when this session opened a PR and
// never subscribed to its activity, which ADR-0003 requires. No exemption for a
// PR merged in the same turn: the hook only asks for the call or a stated reason.
// A PR opened with `gh api` counts too (#3824): the trace keys a shell call as
// just `Bash`, so the hook reads the command text itself. A PR a shell script
// opens (scripts/github/*.ts) stays invisible. A creating call whose result
// is an error does not count (#4125).
//
// Usage:
//   tsx scripts/hooks/pr-subscribe-stop.ts   # hook: Stop payload on stdin
import { prop, readHookJson, readTranscript } from './hook-io.ts'
import { isMain } from '../lib/cli.ts'
import { extractTrace, opensPrBlock } from '../session/transcript-trace.ts'

// A PR counts as opened by a creating call whose result is not an error; a call
// with no result yet still counts (#4125).
function opensPr(records: Record<string, unknown>[]): boolean {
  const blocks = records.flatMap((rec) => {
    const content = (rec.message as { content?: unknown } | undefined)?.content
    return Array.isArray(content) ? content : []
  })
  const failed = new Set(blocks.filter((b) => b?.type === 'tool_result' && b.is_error === true).map((b) => b.tool_use_id))
  return blocks.some((b) => opensPrBlock(b, failed))
}

export function main(): void {
  const read = readHookJson()
  if (read.kind !== 'ok' || prop(read.json, 'stop_hook_active') === true) return
  const path = prop(read.json, 'transcript_path')
  const records = readTranscript(typeof path === 'string' ? path : undefined) ?? []
  const names = Object.keys(extractTrace(records).toolCounts)
  if (opensPr(records) && !names.some((n) => n.endsWith('subscribe_pr_activity'))) {
    const reason = 'You opened a PR and never called subscribe_pr_activity (ADR-0003). Subscribe now, or say why you cannot.'
    process.stdout.write(JSON.stringify({ decision: 'block', reason }))
  }
}

if (isMain(import.meta.url)) main()
