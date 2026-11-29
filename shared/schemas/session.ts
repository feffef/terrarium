// The `session` collection kind's shared schema (ADR-0009 / ADR-0025). A session
// log is one append-only, honest self-report per Claude session — the Platform's
// primary self-documentation signal. It moved here from the Journal manifest when
// `session` became a first-class **collection kind** (ADR-0025): a session log is
// a Platform contract, not Tenant-private content, and now that the Commons
// Timeline reads sessions across the Catalog, the shape is a genuine cross-consumer
// contract that wants a single home. Journal's `sessions` collection references it
// via `kind: 'session'`; `scripts/session/log-session.ts` validates authored logs against
// it; the Timeline projects it. Behaviour is unchanged from the pre-move inline
// schema — same fields, same `.strict()`.
import { z } from 'zod'
// The string-not-`z.date()` rationale lives with the shared refinement.
import { utcTimestamp } from './timestamp'

// A subagent's percent of the session's tokens, main session plus every
// subagent, each weighted by its price relative to fresh input whatever the
// model: a rough cost indicator, not a bill. The main session has the rest.
// Weights: scripts/session/transcript-trace.ts (`weightOf`).
const tokenShare = z.number().min(0).max(100)

export const usefulVerdict = z.enum(['yes', 'partly', 'no'])
export const ruleVerdict = z.object({ path: z.string(), reason: z.string(), useful: usefulVerdict })
export type UsefulVerdict = z.infer<typeof usefulVerdict>
export type RuleVerdict = z.infer<typeof ruleVerdict>
export const adrHint = z.object({
  adr: z.number().int().positive(),
  via: z.enum(['path', 'text']),
  readAfter: z.boolean(),
  by: z.enum(['main', 'subagent']),
})
export type AdrHint = z.infer<typeof adrHint>
// One rule load: `start` when it loaded at session start (an always-loaded
// rule, rated like the rest so moving a rule into or out of that set can be
// measured, #3020), `native` when the harness loaded it for a path, `hint` when
// a hint hook injected it, `read` when the agent read the rule file itself; `trigger` is the file whose access loaded it, from
// the InstructionsLoaded ledger when that survived (#3009). Logs before #3020
// record no `start` or `read` loads.
export const ruleLoad = z.object({ rule: z.string(), via: z.enum(['start', 'native', 'hint', 'read']), trigger: z.string().optional() })
export type RuleLoad = z.infer<typeof ruleLoad>
// A rule or doc an agent reported. A rule always carries a value, a doc never;
// what each value means: `ruleUseAsk` in scripts/session/rule-use.ts. `backed`
// is the legacy value of logs before the six-value scale; no agent is offered it.
export const ruleValue = z.enum(['steered', 'confirmed', 'unrelated', 'missed', 'duplicate', 'in-scope', 'backed'])
export type RuleValue = z.infer<typeof ruleValue>
/** The fixed first words of `why` for the values that need one, so reports can
 *  count why a rule was confirmed, missed or a duplicate. */
export const valueWords = {
  confirmed: ['agreed', 'n/a'],
  missed: ['late', 'skipped'],
  duplicate: ['brief', 'claude-md', 'skill', 'hook', 'habit', 'other'],
} as const satisfies Partial<Record<RuleValue, readonly string[]>>
/** Set on a reported rule no agent loaded: it precedes the rest of the `why`. */
export const NO_LOAD_WHY = '(no load recorded)'
export const reportedEntry = z.object({ path: z.string(), value: ruleValue.optional(), why: z.string().optional() })
export type ReportedEntry = z.infer<typeof reportedEntry>
/** The one test of whether a reported path is a rule, which alone takes a value. */
export const isRulePath = (path: string) => path.includes('.claude/rules/')
export const reportedEntryHasItsValue = (e: ReportedEntry) => isRulePath(e.path) === (e.value !== undefined)
/** The first word of `why`, past the not-loaded mark, when `value` needs one. */
export const whyWord = (why = '') => /^([^:\s]+):/.exec(why.startsWith(`${NO_LOAD_WHY} `) ? why.slice(NO_LOAD_WHY.length + 1) : why)?.[1]
/** The fixed words `value` needs in its `why`, `undefined` when it needs none. */
export const wordsFor = (value?: string): readonly string[] | undefined => (value && value in valueWords ? valueWords[value as keyof typeof valueWords] : undefined)
export const reportedEntryHasItsWord = (e: ReportedEntry) => {
  const words = wordsFor(e.value)
  return !words || words.includes(whyWord(e.why) ?? '')
}
export const REPORTED_MESSAGE =
  'a rule takes a value (steered | confirmed | unrelated | missed | duplicate | in-scope), a doc none; ' +
  'confirmed, missed and duplicate need a why that starts with their word and a colon (agreed|n/a, late|skipped, brief|claude-md|skill|hook|habit|other)'
/** The two checks every reported entry passes, wherever it is validated. */
export const withReportedChecks = <T extends z.ZodType<ReportedEntry>>(entry: T) =>
  entry.refine(reportedEntryHasItsValue, { message: REPORTED_MESSAGE }).refine(reportedEntryHasItsWord, { message: REPORTED_MESSAGE })
// Per agent: what loaded, and for the main agent whether it answered the
// rule-use ask and which rules and docs it reported. A loaded rule it left out
// has no value, which counts against it. A subagent has an entry when it loaded
// a rule; the main agent when it loaded a rule or named something. DEPRECATED
// for a subagent entry (#3741): `answered` and `reported` are no longer written
// (always `false` and `[]`); older logs keep their ratings. Nothing is removed
// (ADR-0009).
export const ruleUseEntry = z.object({
  by: z.string(), // `main`, or the subagent's agent type (`workflow` when it has none)
  // A subagent's index in `subagents`; absent on `main`, on logs before #3019,
  // and on an agent no dispatch or transcript metadata names.
  subagent: z.number().int().nonnegative().optional(),
  answered: z.boolean(),
  loads: z.array(ruleLoad),
  reported: z.array(withReportedChecks(reportedEntry)),
})
export type RuleUseEntry = z.infer<typeof ruleUseEntry>

/**
 * The grow-only `sessions` schema (ADR-0009). `status`/`kind` are queryable spines;
 * `frictions` is a required list (may be []) forcing reflection. Strict → L1
 * validation. Length hints in comments are intent only — a friction log must
 * never fail the build over word count.
 */
export const sessionSchema = z
  .object({
    // Absent ⇒ 1. A breaking change adds a v2 object with z.literal(2) and makes
    // this z.union([v1, v2]); never .default(1), which would blur absent ⇒ v1.
    // Readers tolerate older or unknown versions. Policy: ADR-0009.
    schemaVersion: z.literal(1).optional(),
    session: z.string(), // Claude session id — stable identity
    startedAt: utcTimestamp, // UTC ISO-8601 — session start (ordering anchor)
    endedAt: utcTimestamp, //   UTC ISO-8601 — session end / log authored
    // Autonomy spectrum, judged by who prompted — canonical definitions:
    // the log-session Skill.
    kind: z.enum(['interactive', 'delegated', 'autonomous']),
    goal: z.string(), // short plain headline — what the session worked on
    // `in-review`: the session opened a gated PR that hasn't merged, the norm at
    // closure. `completed` is for work that landed or needed no PR; the session
    // re-logs as `completed` when its PR merges (close-session Skill).
    status: z.enum(['completed', 'in-review', 'partial', 'blocked', 'abandoned']),
    outcome: z.string(), // one-liner — prose nuance on `status`
    summary: z.string(), // the fuller narrative; sizing guidance: log-session Skill
    prs: z.array(z.string()).default([]), // 0..N already-landed work-PR refs
    // docsRead/skillsUsed merge the agent's entries with derived ones, folded in
    // with a placeholder `reason` (ADR-0009). `useful` is no longer written
    // (`ruleUse` replaced it, #3009); the key stays so older logs validate.
    docsRead: z
      .array(z.object({ path: z.string(), reason: z.string(), useful: usefulVerdict.optional() }))
      .default([]),
    skillsUsed: z.array(z.object({ name: z.string(), reason: z.string() })).default([]),
    // Mechanical trace — derived from the transcript by scripts/session/transcript-trace.ts
    // when the landing script runs (ADR-0009), never self-reported. All optional: absent ⇒
    // an older, authored-only log. Additive per the schema-evolution policy.
    durationSec: z.number().int().nonnegative().optional(),
    models: z.record(z.string(), z.number().int()).optional(), // model id → assistant-turn count
    toolCounts: z.record(z.string(), z.number().int()).optional(), // tool name → call count
    filesEdited: z.array(z.string()).optional(),
    // DEPRECATED — no longer written; `ruleUse` loads replaced it (#3019). Read
    // both through `loadedRules`. The key stays so older logs validate (ADR-0009).
    rulesLoaded: z.array(z.string()).optional(),
    // Rules with no `paths`, which load at session start.
    rulesGlobal: z.array(z.string()).optional(),
    // The subset of the rule lists whose ADR was read after the rule loaded.
    rulesFollowedUp: z.array(z.string()).optional(),
    // Each ADR `scripts/hooks/adr-read-hint.ts` pointed to, how the write matched
    // it, and whether that agent read it in full afterwards. One entry per
    // (adr, via, by); workflow agents count as `subagent`.
    adrHints: z.array(adrHint).optional(),
    // DEPRECATED like `rulesLoaded` (#3019): rules only a subagent loaded.
    rulesLoadedBySubagents: z.array(z.string()).optional(),
    // The `docsRead` instruction docs only a subagent or workflow agent read (#1941).
    docsReadBySubagents: z.array(z.string()).optional(),
    // DEPRECATED — no longer written; `ruleUse` replaced it (#3009). The key
    // stays so older logs validate (ADR-0009).
    ruleVerdicts: z.array(ruleVerdict).optional(),
    ruleUse: z.array(ruleUseEntry).optional(),
    // DEPRECATED — no longer written; shell reads fold into `docsRead`. The key
    // stays so older logs validate (ADR-0009).
    docsReadViaShell: z.array(z.string()).optional(),
    subagents: z
      .array(
        z.object({
          type: z.string().optional(),
          task: z.string().optional(),
          model: z.string().optional(),
          durationSec: z.number().int().nonnegative().optional(),
          toolCalls: z.number().int().nonnegative().optional(),
          modelCalls: z.number().int().nonnegative().optional(),
          tokenShare: tokenShare.optional(),
          // The dispatch's tool result was an error and no subagent ran (in
          // practice a guard denial), so it has no stats. The Journal card hides it.
          denied: z.literal(true).optional(),
        }),
      )
      .optional(),
    gitBranch: z.string().optional(),
    entrypoint: z.string().optional(),
    cliVersion: z.string().optional(),
    // The Skill that started the run: the slash command a Routine's first turn
    // expanded (else that turn's first line). Derived by transcript-trace.ts's
    // deriveTrigger ONLY when entrypoint is 'remote_trigger' (issue #449 Gap 1);
    // absent for every other session. The Journal ties ideas to it.
    trigger: z.string().optional(),
    // Marks a log authored by an EXTERNAL harness — a different agent / toolchain /
    // environment (first seen on fork PR #631's Hermes/Grok run, entrypoint
    // `external_hermes`). ABSENT ⇒ internal (our Claude Code harness); only an
    // external contributor's log ever sets it, so every existing internal log
    // stays valid under `.strict()`. Mining skips it (ADR-0009):
    // `frictions-to-fixes` and `audit-skills` skip an
    // external session entirely — its frictions/skill-usage reflect a toolchain
    // our fixes don't touch — while the ideas data layer still surfaces its `ideas`
    // (a good idea is toolchain-agnostic) and drops only its `learnings`.
    external: z.boolean().optional(),
    // True ONLY on the synthetic placeholder the landing script's recoverDroppedScratch
    // lands when a scratch was authored then lost before it could land (issue #449
    // Gap 3). Gives consumers a structured way to exclude/label it. Absent on every
    // genuinely agent-authored log.
    droppedScratchRecovery: z.literal(true).optional(),
    // Which hook registration performed this landing (`Stop`, `SessionEnd`,
    // `SessionStart`): the evidence for retiring the two fallbacks (ADR-0009,
    // When to revisit). Absent on a hand-landed or pre-#865 log.
    landedBy: z.string().optional(),
    // List EVERY friction — not just one or two. No `tag`: the Friction Ledger
    // groups frictions by cause instead (GLOSSARY.md).
    frictions: z.array(
      z.object({
        description: z.string(), // ~20 words — honest description
        solution: z.string(), // possible fix / what would have helped
        severity: z.enum(['nit', 'minor', 'moderate', 'major', 'blocker']),
      }),
    ),
    // Two OPTIONAL authored notes — see the Session and Idea glossary entries
    // (GLOSSARY.md). `.optional()`, not `.default([])`, so an empty log stays
    // truly empty.
    learnings: z.array(z.string()).optional(),
    ideas: z.array(z.string()).optional(),
    // Field names a back-catalog sweep (issue #449 Gap 5) suspects were silently
    // truncated by the pre-#367 unquoted-`#` bug but couldn't repair with
    // confidence. Absent on every log the sweep didn't flag.
    historicallyTruncated: z.array(z.string()).optional(),
  })
  .strict()

/** True when a raw (parsed, not-yet-validated) session log was authored by an
 *  EXTERNAL harness — the `external: true` flag above. Single home for that check,
 *  shared by every self-improvement consumer that must exclude external sessions
 *  (visitor-loop's `ideas.ts`, `scripts/session/audit-skills.ts`, `scripts/session/extract-frictions.ts`;
 *  ADR-0009). Absent/false/non-object ⇒ internal. */
export function isExternalSession(raw: unknown): boolean {
  return typeof raw === 'object' && raw !== null && (raw as Record<string, unknown>).external === true
}

/** The path-scoped rules a log records as loaded by the main agent and only by
 *  subagents: the deprecated lists on a log that has them, else derived from
 *  `ruleUse` (#3019). Always-loaded rules are in neither. */
export function loadedRules(log: {
  rulesLoaded?: string[]
  rulesLoadedBySubagents?: string[]
  ruleUse?: RuleUseEntry[]
}): { main: string[]; bySubagents: string[] } {
  if (log.rulesLoaded || log.rulesLoadedBySubagents || !log.ruleUse) {
    return { main: log.rulesLoaded ?? [], bySubagents: log.rulesLoadedBySubagents ?? [] }
  }
  const rulesIn = (entries: RuleUseEntry[]) => [...new Set(entries.flatMap((e) => e.loads.filter((l) => l.via !== 'start').map((l) => l.rule)))]
  const main = rulesIn(log.ruleUse.filter((e) => e.by === 'main'))
  return { main, bySubagents: rulesIn(log.ruleUse.filter((e) => e.by !== 'main')).filter((r) => !main.includes(r)) }
}
