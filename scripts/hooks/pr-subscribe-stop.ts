// Stop hook for #2961: blocks the stop once when this session opened a PR and
// never subscribed to its activity, which ADR-0003 requires. No exemption for a
// PR merged in the same turn: the hook only asks for the call or a stated reason.
// A PR opened with `gh api` counts too (#3824): the trace keys a shell call as
// just `Bash`, so the hook reads the command text itself. A PR a shell script
// opens (scripts/github/*.ts) stays invisible.
//
// Usage:
//   tsx scripts/hooks/pr-subscribe-stop.ts   # hook: Stop payload on stdin
import { prop, readHookJson, readTranscript } from './hook-io.ts'
import { isMain } from '../lib/cli.ts'
import { extractTrace } from '../session/transcript-trace.ts'

// `gh api` on repos/<owner>/<repo>/pulls itself (not pulls/N/...) that POSTs:
// an explicit POST method, or a -f/-F field with no method (which implies POST).
const PULLS = /\bgh api\b.*\brepos\/[^/\s]+\/[^/\s]+\/pulls(?![\w/])/s
const POST = /(?:-X|--method)[ =]POST\b/i
const METHOD = /(?:-X|--method)\b/
const FIELD = /\s(?:-[fF]|--(?:raw-)?field)\b/

function opensPrViaGh(records: Record<string, unknown>[]): boolean {
  return records.some((rec) => {
    const content = (rec.message as { content?: unknown } | undefined)?.content
    return (
      Array.isArray(content) &&
      content.some((b: { type?: string; name?: string; input?: { command?: unknown } }) => {
        const cmd = b?.type === 'tool_use' && b.name === 'Bash' ? b.input?.command : undefined
        return typeof cmd === 'string' && PULLS.test(cmd) && (POST.test(cmd) || (!METHOD.test(cmd) && FIELD.test(cmd)))
      })
    )
  })
}

export function main(): void {
  const read = readHookJson()
  if (read.kind !== 'ok' || prop(read.json, 'stop_hook_active') === true) return
  const path = prop(read.json, 'transcript_path')
  const records = readTranscript(typeof path === 'string' ? path : undefined) ?? []
  const names = Object.keys(extractTrace(records).toolCounts)
  const opened = names.some((n) => n.includes('create_pull_request')) || opensPrViaGh(records)
  if (opened && !names.some((n) => n.endsWith('subscribe_pr_activity'))) {
    const reason = 'You opened a PR and never called subscribe_pr_activity (ADR-0003). Subscribe now, or say why you cannot.'
    process.stdout.write(JSON.stringify({ decision: 'block', reason }))
  }
}

if (isMain(import.meta.url)) main()
