// Guard for issues #3580 and #4408: deny a `code-review` Skill call whose args
// name no head sha, or a 40-hex one that is no commit in the payload's `cwd` (a
// mistyped sha). `merge-pr.ts` finds the reviewed sha in the call's args
// (`review-proof.ts`) and refuses a verdict without it, so the session otherwise
// learns of it at merge and reruns the whole review. Out of scope: short shas, a
// stale sha or a HEAD match, and the `/code-review` command. The commit check
// allows the call when git can't run or `cwd` is no repository.
//
// Runs unattended, so it is human-only to merge (ADR-0004). Plumbing shared via
// `hook-io.ts` (issue #1080).
//
// Usage:
//   tsx scripts/hooks/review-call-sha-guard.ts                     # hook: payload on stdin
//   tsx scripts/hooks/review-call-sha-guard.ts --dry-run --tool Skill \
//       [--input '<json>']
import {
  denyUninspectable,
  buildDenyOutput,
  printDryRunResult,
  prop,
  readHookPayload,
  requireToolFlag,
  resolveDryRunInput,
  runGuard,
} from './hook-io.ts'
import { reviewCallShas } from '../session/review-proof.ts'
import { tryGit } from '../lib/git.ts'

const LABEL = 'Review-call sha guard'
const REF = 'issues #3580, #4408'

const message = (fault: string): string =>
  `Blocked by the ${LABEL} (${REF}): this \`code-review\` call's args ${fault}, so \`merge-pr.ts\` ` +
  `would refuse the verdict and the review would have to rerun.\n\n` +
  `Run \`pnpm exec tsx scripts/github/verdict-line.ts --review-call\` and paste the printed args whole, ` +
  `sha included, as this call's \`args\`.`

export const GUARD_MESSAGE = message('name no head sha')

const shasOf = (toolInput: unknown): string[] | null =>
  reviewCallShas(toolInput !== null && typeof toolInput === 'object' ? (toolInput as Record<string, unknown>) : {})

/** The pure predicate: `true` for a `code-review` call with no sha in its args,
 *  judged by merge-pr's own scan (`reviewCallShas`). Never throws. */
export function lacksReviewSha(toolInput: unknown): boolean {
  return shasOf(toolInput)?.length === 0
}

/** The deny message for this call, or null to allow it. */
export function denyReason(toolInput: unknown, cwd: string): string | null {
  if (lacksReviewSha(toolInput)) return GUARD_MESSAGE
  const full = shasOf(toolInput)?.filter((s) => s.length === 40) ?? []
  // Asked apart from `cat-file`, which exits 128 outside a repository too.
  if (full.length === 0 || !tryGit(['rev-parse', '--git-dir'], cwd).ok) return null
  // A status of -1 means git never ran.
  const unknown = full.find((s) => tryGit(['cat-file', '-e', `${s}^{commit}`], cwd).status > 0)
  return unknown ? message(`name ${unknown}, which is no commit in ${cwd}`) : null
}

function dryRun(argv: string[]): void {
  const tool = requireToolFlag(argv, 'usage: --dry-run --tool Skill [--input <json>]')
  const reason = denyReason(resolveDryRunInput(argv), process.cwd())
  printDryRunResult({ tool, decision: reason ? 'deny' : 'allow', reason: reason ?? undefined })
}

/** Always exits 0 — the deny travels in stdout, not the exit code. */
export function main(): void {
  const result = readHookPayload()
  if (result.kind === 'none') return
  if (result.kind === 'invalid') return denyUninspectable(LABEL, REF, 'the hook payload was not valid JSON')
  if (result.kind === 'no-tool') return denyUninspectable(LABEL, REF, 'the hook payload named no tool')

  const cwd = prop(result.payload, 'cwd')
  const reason = denyReason(result.payload.tool_input, typeof cwd === 'string' ? cwd : process.cwd())
  if (reason) process.stdout.write(JSON.stringify(buildDenyOutput(reason)))
}

runGuard(import.meta.url, { main, dryRun, label: LABEL, ref: REF })
