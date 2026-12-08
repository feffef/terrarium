// ADR-0017 provenance guard. Blocks a GitHub write (MCP, or Bash `gh api` /
// `curl`) whose text lacks a session URL naming THIS session, in the shape its
// surface prescribes: a first-line `🤖 [Model](<session-url>)` header on a body,
// a last-lines `Claude-Session:` trailer on an MCP-API commit message (no local
// git hook sees those). Prose alone failed five times (#387, #605, #628, #723,
// #788), so the deny message teaches the format and is the rule's agent-facing
// home. Findings: `missing`, `mismatch`, `malformed`, and `unverified` /
// `uninspectable` (ground truth or a Bash body can't be read: fail CLOSED).
// Also denies a bare `<...>` span in a title or body, which GitHub silently
// strips (#886). A posted comment can't be fixed here: post a visible correction.
//
// The Bash entry (#1900) fail-opens on: `gh api` or `curl` run by a script,
// alias, `xargs` or a shell other than `sh`/`bash`/`zsh`/`dash -c` or `eval`;
// GraphQL mutations and `gh issue` / `gh pr --body`; shell-built curl URLs,
// combined short flags (`-sd`), a file changed after the check; lines after a
// quoted `<<WORD` (`shell-reads.ts` takes it for a heredoc); payloads the `sh`
// pre-filter drops (it forwards only `gh … api` or `api.github.com`).
//
// Usage (normally the PreToolUse hook, payload on stdin):
//   tsx scripts/hooks/github-provenance-guard.ts
//   sh scripts/hooks/github-provenance-guard.sh     # the Bash hook entry
import { readFileSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { sessionUrl } from '../../shared/session-url.ts'
import { SESSION_TRAILER } from '../lib/git.ts'
import { buildDenyOutput, denyUninspectable, prop, readHookPayload, runGuard, type DenyOutput } from './hook-io.ts'
import { provenanceFooter } from '../session/commit-trailer.ts'
import { provenanceHeader, readProvenanceHeader, sessionIdsIn } from '../lib/provenance-header.ts'
import { resolveGroundTruthFromTranscript } from '../session/transcript-trace.ts'
import { shellSegments, type Token } from '../session/shell-reads.ts'

const LABEL = 'provenance guard'
const REF = 'ADR-0017'

/** `SESSION_TRAILER` with `g` for `matchAll`; the shared one gets `.test()`,
 *  which `g` would make stateful. */
const SESSION_TRAILER_GLOBAL = new RegExp(SESSION_TRAILER.source, 'g')

/** A commit message renders no markdown, so it takes a trailer; a body takes the
 *  header, the one position the harness's own footer never claims. */
export type ProvenanceSurface = 'body' | 'commit'

/** One tool call that can carry agent-authored provenance. Take field names from
 *  the tool's real schema (`ToolSearch`), never from its name (#628). */
export interface ProvenanceTool {
  tool: string
  /** Default `body`. `message` for the MCP-API commit tools. */
  field?: string
  /** Default `body`. */
  surface?: ProvenanceSurface
  /** Default: always. Set for a call that may legitimately carry no text. */
  required?: (input: Record<string, unknown>) => boolean
}

/** Every tool call an agent uses to publish authored text. */
export const GITHUB_PROVENANCE_TOOLS: readonly ProvenanceTool[] = [
  { tool: 'mcp__github__add_issue_comment' },
  { tool: 'mcp__github__add_reply_to_pull_request_comment' },
  { tool: 'mcp__github__add_comment_to_pending_review' },
  // `body` is optional in the schema, but an empty PR body is a miss (#737).
  { tool: 'mcp__github__create_pull_request' },
  { tool: 'mcp__github__issue_write', required: (input) => input.method === 'create' },
  { tool: 'mcp__github__update_pull_request', required: () => false },
  { tool: 'mcp__github__pull_request_review_write', required: () => false },

  // MCP-API commits bypass `.githooks/commit-msg` (#723).
  { tool: 'mcp__github__create_or_update_file', field: 'message', surface: 'commit' },
  { tool: 'mcp__github__push_files', field: 'message', surface: 'commit' },
  // `merge_pull_request` is absent: `scripts/github/merge-pr.ts` is the sole
  // merge path and passes no commit message.
]

/** `missing`: no session URL (#737). `mismatch`: another session's (#628).
 *  `malformed`: this session's, in the wrong shape (#788). `unverified`: ground
 *  truth unresolvable. `found` is set only on a `mismatch`. */
export interface ProvenanceFinding {
  kind: 'missing' | 'mismatch' | 'malformed' | 'unverified' | 'uninspectable'
  tool: string
  surface: ProvenanceSurface
  found?: string
  expected?: string
  /** Only on `uninspectable`. */
  detail?: string
}

/** `slotId` is the id read from the surface's header or trailer, if any. */
function adjudicate(
  slotId: string | undefined,
  text: string,
  truth: string,
  tool: string,
  surface: ProvenanceSurface,
): ProvenanceFinding | null {
  if (slotId !== undefined) {
    return slotId === truth ? null : { kind: 'mismatch', tool, surface, found: slotId, expected: truth }
  }
  const ids = sessionIdsIn(text)
  if (ids.length === 0) return { kind: 'missing', tool, surface, expected: truth }
  if (ids.includes(truth)) return { kind: 'malformed', tool, surface, expected: truth }
  return { kind: 'mismatch', tool, surface, found: ids.at(-1)!, expected: truth }
}

/** The pure core. `null` only for a compliant or out-of-scope call; anything
 *  else, unresolvable ground truth included, is a finding. */
export function checkGithubProvenance(
  toolName: string,
  toolInput: unknown,
  groundTruthId: string | null | undefined,
  registry: readonly ProvenanceTool[] = GITHUB_PROVENANCE_TOOLS,
): ProvenanceFinding | null {
  const entry = registry.find((r) => r.tool === toolName)
  if (!entry) return null
  if (toolInput === null || typeof toolInput !== 'object') return null
  const input = toolInput as Record<string, unknown>
  const surface = entry.surface ?? 'body'
  const raw = input[entry.field ?? 'body']
  const text = typeof raw === 'string' ? raw : ''

  if (text.trim() === '') {
    // Before the ground-truth check, so an exempt no-text call passes.
    return (entry.required ?? (() => true))(input)
      ? { kind: 'missing', tool: toolName, surface, expected: groundTruthId ?? undefined }
      : null
  }

  // Fail closed (ADR-0017).
  if (!groundTruthId) return { kind: 'unverified', tool: toolName, surface }

  // Judge the surface's slot alone: a quoted foreign URL must neither satisfy
  // nor break the check (#692).
  if (surface === 'commit') {
    // The last trailer is the message's own; earlier ones are citations.
    const trailer = [...text.matchAll(SESSION_TRAILER_GLOBAL)].at(-1)
    return adjudicate(trailer?.[1], text, groundTruthId, toolName, surface)
  }
  return adjudicate(readProvenanceHeader(text)?.sessionId, text, groundTruthId, toolName, surface)
}

/** Built from the helpers the rest of the repo writes with, so the guard never
 *  teaches a shape the codebase doesn't produce. */
function prescribedMarker(surface: ProvenanceSurface, url: string): string {
  return surface === 'commit'
    ? `${provenanceFooter('<your model name>', url)}\n\n...as the LAST lines of the commit message.`
    : `${provenanceHeader('<your model name>', url)}\n\n...as the FIRST line of the body, its own paragraph. ` +
      `The bracketed label is free text — only the URL is checked — so write \`Claude\` there if ` +
      `you must not name your model (#1422).`
}

/** Names the tool, the real session id and the marker to paste, so it works for
 *  an agent that has read no doc. */
export function formatGuardMessage(f: ProvenanceFinding): string {
  const message = formatFinding(f)
  return f.tool.startsWith('Bash') ? `${message}\n\n${WRITE_PATH}` : message
}

const WRITE_PATH =
  'Write GitHub bodies through the GitHub tools (`mcp__github__*`) if present, else `gh api` ' +
  'with an inline body or `-F body=@/absolute/path` (docs/agents/github-integration.md).'

function formatFinding(f: ProvenanceFinding): string {
  const head = `Blocked by the ADR-0017 provenance guard: \`${f.tool}\``

  if (f.kind === 'uninspectable') {
    const header = f.expected ? `\n\n${prescribedMarker(f.surface, sessionUrl(f.expected))}` : ''
    return (
      `${head} sends a GitHub body this guard cannot read (${f.detail}), so its provenance cannot ` +
      `be checked. The guard fails CLOSED (ADR-0017).${header}`
    )
  }

  if (f.kind === 'unverified') {
    return (
      `${head} publishes authored text, but this session's ground-truth id could not be resolved ` +
      `(no CLAUDE_CODE_REMOTE_SESSION_ID and no readable transcript), so provenance cannot be ` +
      `verified. This guard fails CLOSED (ADR-0017) — an unverifiable post does not ` +
      `proceed. Do not hand-write a session id to get past this: a fabricated one is the exact ` +
      `failure this guard exists for (#387, #605, #628, #723). Surface the resolution failure to ` +
      `the user instead.`
    )
  }

  // Never paste `.../undefined` as a session URL.
  const url = f.expected ? sessionUrl(f.expected) : '<the session URL resolved from your system prompt>'
  const paste = prescribedMarker(f.surface, url)
  const verbatim = f.expected
    ? `Use ${url} verbatim — this hook already resolved it from ground truth; never predict or ` +
      `reconstruct a session id from memory.`
    : `Ground truth was not resolvable here, so resolve the session URL from your system prompt's ` +
      `own commit-footer template — never reconstruct one from memory.`

  if (f.kind === 'missing') {
    return (
      `${head} carries no session URL, so its authorship would not be recoverable from the ` +
      `content (#737). Add:\n\n${paste}\n\n${verbatim}` +
      (f.surface === 'body' ? ' Leave any footer the harness appends alone.' : '')
    )
  }
  if (f.kind === 'malformed') {
    return (
      `${head} names the right session, but not in the shape this surface requires (#788) — a ` +
      `marker only counts where a reader looks for it. Rewrite it as:\n\n${paste}\n\n` +
      `The id is already correct; only the shape and position change.` +
      (f.surface === 'body' ? ' Leave any footer the harness appends alone.' : '')
    )
  }
  return (
    `${head} names session ${f.found}, but this session's resolved ground-truth id is ` +
    `${f.expected} (#628). ${verbatim}\n\n${paste}`
  )
}

/** `null` when nothing should be blocked. */
export function denyOutputFor(finding: ProvenanceFinding | null): DenyOutput | null {
  return finding ? buildDenyOutput(formatGuardMessage(finding)) : null
}

// --- Angle-bracket stripping (issue #886) -----------------------------------

/** A span GitHub renders rather than drops. Denying these would wedge a
 *  legitimate post. */
const RENDERED = /^(?:https?:\/\/|mailto:|\/?(?:details|summary|br|img|kbd|sub|sup)\b)/i

/** Single-line only: a negated class that crosses newlines over-matches. */
const ANGLE_SPAN = /<([^<>\n]+)>/g

/** The first bare `<...>` span in `text`, or `null`. Code and HTML comments are
 *  stripped first: GitHub publishes them verbatim. */
export function bareAngleBracketSpan(text: string): string | null {
  const withoutCode = text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]*`/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
  for (const match of withoutCode.matchAll(ANGLE_SPAN)) {
    if (!RENDERED.test(match[1] ?? '')) return match[0]
  }
  return null
}

export interface AngleBracketFinding {
  tool: string
  field: string
  span: string
}

/** Only the `body` surface is at risk: scanning a commit message denied every
 *  compliant MCP-API commit, since the footer carries `<noreply@…>`. */
export function checkAngleBrackets(
  toolName: string,
  toolInput: unknown,
  registry: readonly ProvenanceTool[] = GITHUB_PROVENANCE_TOOLS,
): AngleBracketFinding | null {
  const entry = registry.find((r) => r.tool === toolName)
  if (!entry || (entry.surface ?? 'body') !== 'body') return null
  if (toolInput === null || typeof toolInput !== 'object') return null
  const input = toolInput as Record<string, unknown>

  for (const field of ['body', 'title']) {
    const raw = input[field]
    if (typeof raw !== 'string') continue
    const span = bareAngleBracketSpan(raw)
    if (span) return { tool: toolName, field, span }
  }
  return null
}

/** A bare-backtick wrap did not hold (#886); a fenced block does. */
export function formatAngleBracketMessage(f: AngleBracketFinding): string {
  return (
    `Blocked by the provenance guard's angle-bracket check (#886): \`${f.tool}\`'s \`${f.field}\` contains a bare ` +
    `angle-bracket span, \`${f.span}\` — GitHub renders that as an unknown HTML tag and silently drops ` +
    `it, no error shown. Wrap it in a fenced code block:\n\n` +
    '```\n' +
    `${f.span}\n` +
    '```'
  )
}

// --- Bash `gh api` and `curl` writes (issue #1900) ---------------------------

type BashBody = { text: string } | { uninspectable: string }

/** `cwd` is `undefined` after a `cd` the guard cannot follow. */
function fileBody(path: Pick<Token, 'text' | 'dynamic'>, cwd: string | undefined): BashBody {
  if (path.dynamic) return { uninspectable: 'its file path is built by the shell' }
  if (path.text === '-') return { uninspectable: 'it is read from standard input' }
  if (cwd === undefined && !isAbsolute(path.text)) return { uninspectable: `\`${path.text}\` is relative to a directory the guard cannot follow` }
  try {
    return { text: readFileSync(resolve(cwd ?? '/', path.text), 'utf8') }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      return {
        uninspectable:
          `\`${path.text}\` does not exist yet; a file written in the same command is never created, ` +
          'because the guard blocks the command first. Write it first (Write tool or an earlier Bash call), then run `gh api` alone',
      }
    }
    return { uninspectable: `\`${path.text}\` could not be read` }
  }
}

function jsonBody(raw: BashBody): BashBody | null {
  if ('uninspectable' in raw) return raw
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.text)
  } catch {
    return { uninspectable: 'the request data is not JSON' }
  }
  const body = prop(parsed, 'body')
  if (body === undefined) return null
  return typeof body === 'string' ? { text: body } : { uninspectable: 'its `body` is not a string' }
}

const DYNAMIC = { uninspectable: 'the shell builds it from a variable or command' }

/** Only `-F`/`--field` read `@path`, as in gh itself. */
function ghApiBodies(args: Token[], cwd: string | undefined): BashBody[] {
  const bodies: BashBody[] = []
  for (let j = 0; j < args.length; j++) {
    const a = args[j]!.text
    const field = /^(?:(-[fF])|(--(?:raw-)?field)(?:=|$))(.*)$/s.exec(a)
    const input = /^--input(?:=(.*))?$/s.exec(a)
    if (field) {
      const attached = field[3] !== '' || a.includes('=')
      const value = attached ? { text: field[3]!, dynamic: args[j]!.dynamic } : args[++j]
      if (!value) continue
      const eq = value.text.indexOf('=')
      const key = eq < 0 ? value.text : value.text.slice(0, eq)
      const keyUnknown = value.dynamic && /[$`]/.test(key)
      if (key !== 'body' && !keyUnknown) continue
      if (value.dynamic) {
        bodies.push(DYNAMIC)
        continue
      }
      const text = value.text.slice(eq + 1)
      const typed = field[1] === '-F' || field[2] === '--field'
      bodies.push(typed && text.startsWith('@') ? fileBody({ text: text.slice(1), dynamic: false }, cwd) : { text })
    } else if (input) {
      const path = input[1] !== undefined ? { text: input[1], dynamic: args[j]!.dynamic } : args[++j]
      const body = path && jsonBody(fileBody(path, cwd))
      if (body) bodies.push(body)
    }
  }
  return bodies
}

function curlBodies(args: Token[], cwd: string | undefined): BashBody[] {
  if (!args.some((w) => w.text.includes('api.github.com'))) return []
  const bodies: BashBody[] = []
  for (let j = 0; j < args.length; j++) {
    const a = args[j]!.text
    const flag = /^(?:-d|--json|--data(?:-raw|-binary|-ascii|-urlencode)?)(?==|$)|^-d(?=.)/.exec(a)
    if (!flag) continue
    const rest = a.slice(flag[0].length).replace(/^=/, '')
    const attached = rest !== '' || a.includes('=')
    const value = attached ? { text: rest, dynamic: args[j]!.dynamic } : args[++j]
    if (!value) continue
    const fromFile = value.text.startsWith('@') && flag[0] !== '--data-raw'
    const body = value.dynamic
      ? DYNAMIC
      : jsonBody(fromFile ? fileBody({ text: value.text.slice(1), dynamic: false }, cwd) : { text: value.text })
    if (body) bodies.push(body)
  }
  return bodies
}

/** The Bash half: judged as an MCP body is; a body it cannot read is
 *  `uninspectable`. */
export function checkBashGithubWrite(
  command: string,
  groundTruthId: string | null | undefined,
  cwd: string | undefined,
): ProvenanceFinding | null {
  for (const { tokens, dir } of shellSegments(command, cwd)) {
    // A script handed to a shell or `eval` is a command line of its own.
    const sh = tokens.findIndex((w, n) => SHELL.test(w.text) && /^-[a-z]*c$/.test(tokens[n + 1]?.text ?? ''))
    const script = sh >= 0 ? tokens[sh + 2]?.text : tokens[0]?.text === 'eval' ? tokens.slice(1).map((w) => w.text).join(' ') : undefined
    const nested = script === undefined ? null : checkBashGithubWrite(script, groundTruthId, dir)
    if (nested) return nested

    const gh = tokens.findIndex((w, k) => /(?:^|\/)gh$/.test(w.text) && tokens[k + 1]?.text === 'api')
    const curl = tokens.findIndex((w) => /(?:^|\/)curl$/.test(w.text))
    const [tool, bodies] =
      gh >= 0 ? ['Bash: gh api', ghApiBodies(tokens.slice(gh + 2), dir)] : curl >= 0 ? ['Bash: curl', curlBodies(tokens.slice(curl + 1), dir)] : ['', []]
    for (const body of bodies) {
      const finding =
        'uninspectable' in body
          ? { kind: 'uninspectable' as const, tool, surface: 'body' as const, detail: body.uninspectable, expected: groundTruthId ?? undefined }
          : checkGithubProvenance(tool, { body: body.text }, groundTruthId, [{ tool }])
      if (finding) return finding
    }
  }
  return null
}

const SHELL = /(?:^|\/)(?:ba|z|da)?sh$/

/** Ground truth is resolved even with no `transcript_path`: the env var may
 *  carry it. */
export function main(): void {
  const result = readHookPayload()
  if (result.kind === 'none') return
  if (result.kind === 'invalid') return denyUninspectable(LABEL, REF, 'the hook payload was not valid JSON')
  if (result.kind === 'no-tool') return denyUninspectable(LABEL, REF, 'the hook payload named no tool')
  const { payload } = result

  let transcriptJsonl = ''
  if (payload.transcript_path) {
    try {
      transcriptJsonl = readFileSync(payload.transcript_path, 'utf8')
    } catch {
      /* unreadable — the env var is still consulted below */
    }
  }

  const groundTruthId = resolveGroundTruthFromTranscript(transcriptJsonl)
  const angle = checkAngleBrackets(payload.tool_name, payload.tool_input)
  const command = prop(payload.tool_input, 'command')
  const cwd = prop(payload, 'cwd')
  const bash =
    payload.tool_name === 'Bash' && typeof command === 'string'
      ? checkBashGithubWrite(command, groundTruthId, typeof cwd === 'string' ? cwd : process.cwd())
      : null
  const output =
    denyOutputFor(checkGithubProvenance(payload.tool_name, payload.tool_input, groundTruthId) ?? bash) ??
    (angle && buildDenyOutput(formatAngleBracketMessage(angle)))
  if (output) process.stdout.write(JSON.stringify(output))
}

runGuard(import.meta.url, { main, label: LABEL, ref: REF })
