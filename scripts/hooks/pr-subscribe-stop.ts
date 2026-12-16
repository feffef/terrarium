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
import { extractTrace } from '../session/transcript-trace.ts'

// `gh api` on repos/<owner>/<repo>/pulls itself (not pulls/N/...) that POSTs:
// an explicit POST method, or a -f/-F field with no method (which implies POST).
const PULLS = /\brepos\/[^/\s]+\/[^/\s]+\/pulls(?![\w/])/
const POST = /(?:-X|--method)[ =]?POST\b/i
const METHOD = /(?:-X|--method)\b/
const FIELD = /\s(?:-[fF]|--(?:raw-)?field|--input)\b/

// One `gh api` call, up to the next and-and, semicolon, pipe or newline (a
// backslash-newline continues it, a lone ampersand does not end it), so a flag
// of a chained command (`git push -f`) is not read as the call's.
const GH_API = /\bgh api\b(?:\\\n|[^\n;&|]|&(?!&))*/g

function opensPrViaGh(cmd: string): boolean {
  return (cmd.match(GH_API) ?? []).some(
    (seg) => PULLS.test(seg) && (POST.test(seg) || (!METHOD.test(seg) && FIELD.test(seg))),
  )
}

// A PR counts as opened by a creating call whose result is not an error; a call
// with no result yet still counts (#4125).
function opensPr(records: Record<string, unknown>[]): boolean {
  const blocks = records.flatMap((rec) => {
    const content = (rec.message as { content?: unknown } | undefined)?.content
    return Array.isArray(content) ? content : []
  })
  const failed = new Set(blocks.filter((b) => b?.type === 'tool_result' && b.is_error === true).map((b) => b.tool_use_id))
  return blocks.some((b) => {
    if (b?.type !== 'tool_use' || failed.has(b.id)) return false
    if (typeof b.name === 'string' && b.name.includes('create_pull_request')) return true
    return b.name === 'Bash' && typeof b.input?.command === 'string' && opensPrViaGh(b.input.command)
  })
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
