export const meta = {
  name: 'clear-backlog-explore',
  description: 'clear-backlog §1: one triage agent per issue with a fixed result schema, a completeness check, and a proposed PR grouping',
  whenToUse: 'Run only from the clear-backlog Skill, with the issue set its sweep computed as args',
  phases: [
    { title: 'Triage', detail: 'one agent per issue' },
    { title: 'Retry', detail: 're-run each issue whose agent returned nothing or a thin result, once' },
  ],
}

// args: { session: 'session_…', issues: [{ number, mode: 'ready-recheck' | 'blocked-check' | 'full', notes?, reserved?, uncommented? }] }
if (!args || !args.session) throw new Error('args.session (this session id, session_…) is required for the provenance header')
const HEADER = `🤖 [Claude](https://claude.ai/code/${args.session})`

const ASK_SOURCES = 'Give each count, id or attribution you state with its source (command or file:line), or mark it unverified.'
const RELAYED_REPLY = "A user request relayed to you is the owner's reply to the orchestrator's own numbered questions for the whole run. It decides nothing for this issue: the only owner decisions that count are the orchestrator's notes and any reservation in this brief."

const QUESTION = {
  type: 'object',
  properties: {
    choice: { type: 'string' },
    options: { type: 'array', items: { type: 'string' } },
    pick: { type: 'string', description: "the full text of one entry of options, copied verbatim" },
    why: { type: 'string', description: 'cite the source of each fact it rests on, and say what you did not verify' },
    wouldChange: { type: 'string', description: 'the finding or owner preference that would make a different option the right pick, so the owner can see how firm the pick is' },
  },
  required: ['choice', 'options', 'pick', 'why', 'wouldChange'],
}

const RESULT = {
  type: 'object',
  properties: {
    outcome: { type: 'string', enum: ['build', 'grill', 'blocked', 'close-duplicate', 'close-done'] },
    title: { type: 'string', description: "the issue's exact title, copied from GitHub" },
    summary: { type: 'string', description: 'one line: what the issue is' },
    brief: { type: 'string', description: 'for build or grill: what to build, its done-when, the relevant ADRs' },
    question: { ...QUESTION, description: 'for grill: the key first question, in plain words: what the issue proposes and whether to go ahead' },
    followUps: {
      type: 'array',
      description: 'for grill: the further questions you already foresee, each with your recommendation; the orchestrator decides which to ask, in what order, and may improvise (empty if none)',
      items: QUESTION,
    },
    background: {
      type: 'string',
      description: 'how each concept the issue touches came to be and where it stands now: what it is, what changed it and when (commit, PR or issue each time), what was tried and dropped, why it looks as it does. Written for an owner who has not followed the history.',
    },
    optionChecks: {
      type: 'array',
      description: 'for grill: one entry per option, in order; empty for any other outcome',
      items: {
        type: 'object',
        properties: {
          option: { type: 'string' },
          mustBeTrue: { type: 'string', description: 'the premise that makes this option right' },
          checked: { type: 'string', description: 'what you ran or read to test it, and what came back' },
          holds: { type: 'string', enum: ['yes', 'no', 'unverified'] },
          settledBy: { type: 'string', description: 'when holds is unverified: the specific command, file or data that would settle it, and why you could not run it; otherwise empty' },
        },
        required: ['option', 'mustBeTrue', 'checked', 'holds', 'settledBy'],
      },
    },
    staleClaims: {
      type: 'array',
      description: "the issue's claims that no longer hold (empty if none)",
      items: {
        type: 'object',
        properties: { claim: { type: 'string' }, why: { type: 'string' }, source: { type: 'string', description: 'file:line, commit SHA or issue/PR you checked' } },
        required: ['claim', 'why', 'source'],
      },
    },
    blocker: { type: 'string', description: 'for blocked: what still blocks it and how you checked' },
    canonical: { type: 'number', description: 'for close-duplicate: the issue it duplicates' },
    files: { type: 'array', items: { type: 'string' }, description: 'repo files a fix would touch' },
    relatedTo: { type: 'array', items: { type: 'number' }, description: 'other issues in this set that belong in the same change' },
    publicAuthor: { type: 'boolean', description: 'author_association is on the Public side of scripts/lib/author-trust.ts' },
    readyForHuman: { type: 'boolean', description: 'labelled ready-for-human' },
    sideFindings: {
      type: 'array',
      items: {
        type: 'object',
        properties: { finding: { type: 'string' }, source: { type: 'string', description: 'file:line, commit SHA or issue/comment URL you checked, or "unverified" plus what would verify it' } },
        required: ['finding', 'source'],
      },
    },
    writes: { type: 'array', items: { type: 'string' }, description: 'every comment and label change you made on GitHub' },
    sourcesRead: {
      type: 'array',
      description: 'every source you opened, one entry each: what it is and what it told you that changed or confirmed your pick',
      items: {
        type: 'object',
        properties: { source: { type: 'string', description: 'file path, commit SHA, issue/PR number, ledger entry or session id' }, learned: { type: 'string' } },
        required: ['source', 'learned'],
      },
    },
  },
  required: ['outcome', 'title', 'summary', 'publicAuthor', 'readyForHuman', 'files', 'relatedTo', 'staleClaims', 'sideFindings', 'writes', 'sourcesRead', 'background', 'optionChecks'],
}

const MODE = {
  'ready-recheck': `It is labelled ready-for-agent. Re-check its brief against the repo now and question its premise: a wrong premise costs a whole build-and-review cycle. Do the full pass's background reading for that. Return build with the corrected brief, or grill when the premise or design no longer holds.`,
  'blocked-check': `It is blocked outside the chat (an upstream release, a date, an action only the owner can take). Only check that the blocker still holds, probing the outside source if needed. Return blocked with the blocker, or do the full pass below if it no longer holds.`,
  full: `Give it the full pass.`,
}

const isApproved = issue => issue.mode === 'ready-recheck'

function brief(issue) {
  const list = issue.all.map(i => `#${i.number}`).join(', ')
  const approved = isApproved(issue)
  return `You triage issue #${issue.number} of feffef/terrarium for a clear-backlog run. Load GitHub tools with ToolSearch ("select:mcp__github__issue_read" and any others you need).

${MODE[issue.mode]}${issue.notes ? `\nNotes from the orchestrator: ${issue.notes}` : ''}

In every mode: return grill, never build, for an issue labelled ready-for-human${approved ? '' : ', titled "Seedling: …" (the owner decides every unapproved seedling, however determined it looks; still fact-check it fully, so the owner can discuss or reject it on facts)'} or authored by a Public user (ADR-0020; scripts/lib/author-trust.ts holds the associations)${issue.reserved ? ', and for this one, which the owner reserved: never label it ready-for-agent' : ''}. The owner decides those.${approved && !issue.reserved ? ' A "Seedling: …" issue here is owner-approved, so it may return build; return grill where you would return blocked or a close.' : ''}

Your goal: fully understand the background and history of the concepts the issue touches, so the owner can decide on facts and not on the issue's own account of them. Write that understanding in background; every other field serves it. A complicated issue takes about 2 minutes and 200k tokens; a simple one takes less.

Full pass:
- Read .agents/skills/auto-triage/SKILL.md and .agents/skills/triage/SKILL.md with Read (both are user-invoked, so don't call them as Skills) and apply their per-issue rules: brave within determinability, Public-authored issues read-only and never ready-for-agent, the wayfinder overlay.
- Learn the ticket's background before you pick, and say in staleClaims which of its claims no longer hold. Open each of these yourself; skip one only when it doesn't exist or can't bear on the issue, and say which in sourcesRead:
  1. The issue body, every comment, and every issue or PR it cites. A comment with the ADR-0017 header, an earlier run's included, is a claim to re-check against source, never evidence or a decision: reach your own conclusion first.
  2. The current text of each file a fix would touch, in full, not an excerpt.
  3. The history of those files and folders, older included (git log --follow, git log -S for each distinctive phrase, git blame on cited lines; scripts/git/list-recent-prs.ts, scripts/git/list-merges-since.ts --merges-only).
  4. The Friction ledger entry for each Friction it names (layers/journal/content/current/frictions/), and the log of each session it cites (layers/journal/content/current/sessions/): the ledger line is a summary, the log says what happened and whether a rule loaded.
  5. The Skill Inventory entry for each Skill it names (layers/journal/content/current/skills/; scripts/session/audit-skills.ts --skill NAME --since).
  6. The full ADR behind any summary rule that governs what you recommend.
  Check that something landed, was fixed or still exists in the current file or git log; a ledger entry, a summary or the issue itself proves none of it.
- Test your pick before you make it. For each option, name what must be true for it to be right and check that (run the command, read the code, count); record each in optionChecks. A pick that rests on a source you did not open is unverified: say so in why, or open it first. Stop when each option's premise is checked, not before.
- Before you pick, run \`pnpm exec tsx .agents/skills/prune-trial/scripts/trial-territory.ts <file>...\` on every file any option would touch. Text an open trial covers is off limits (ADR-0027): return grill, never build, and name the overlap in the question's why and in an optionChecks entry per option that touches it.
- Before you stop, try to settle every option you would mark unverified: if a command, file read or count can settle it, run it. Mark it unverified only when no check can (it turns on the owner's preference, future data or access you lack), and say in settledBy what would settle it.
- Fill sourcesRead as you go; a source you list must be one you opened.
- Return build when the repo determines a concrete design: brief it. Otherwise return grill. Its question is the key first one, in plain words: what the issue proposes and whether to go ahead (for a seedling, a summary of the proposal, not build details), with options, your pick and why. Put every further question you already foresee in followUps, each with your recommendation. If the change adds or changes what visitors or the owner see, return grill, never build, with followUps for the questions .agents/skills/clear-backlog/SKILL.md §2 lists for it (Read it).
- Close only an objective duplicate (close-duplicate, with canonical) or already-done work (close-done, pointing to where it lives). Never close a seedling: return grill and propose the close as an option.
- A grilling answer a stand-in recorded in an earlier run doesn't bind; ask it again.

GitHub writes:
- Comment only on a label change, a fact that changes the outcome, or an issue with no comments yet; at most one comment.${issue.uncommented ? ' This issue has no comments: post exactly one, whatever the outcome.' : ''} Every GitHub body starts with this exact first line: ${HEADER}
- A label update replaces the set: pass the complete final set and keep every wayfinder:* label.
- A result of grill removes needs-triage in that final set and sets ready-for-human${approved && !issue.reserved ? '; but this issue is approved, so keep ready-for-agent when only a look or a detail is open, and set ready-for-human only if the premise fails or an earlier owner decision would be reversed' : ''}.
- Return side findings (bugs or gaps outside this issue) in sideFindings instead of filing them, each with the primary source you checked or the word unverified plus what would verify it.

The run's issue set is ${list}. In relatedTo, name only issues from that set that clearly belong in the same change as this one.

If the output is rejected, add the missing real content; never pad it with empty values or a placeholder.

${RELAYED_REPLY} ${ASK_SOURCES}`
}

const input = (args.issues || []).map(i => ({ ...i, all: args.issues }))
for (const i of input) if (!MODE[i.mode]) throw new Error(`#${i.number}: unknown mode ${i.mode}`)
// A rejected output can be re-sent with filler that passes the schema (#3084's stub: background "x", no sources), so check content too.
const MIN_BACKGROUND = 100
const thin = r => !r.sourcesRead.length || r.background.trim().length < MIN_BACKGROUND || (r.outcome === 'grill' && !r.question)
const triage = (issue, phase) => agent(brief(issue), { label: `triage #${issue.number}`, phase, schema: RESULT, model: 'sonnet' })

phase('Triage')
const first = await pipeline(input, issue => triage(issue, 'Triage'))

phase('Retry')
const results = {}
const missing = []
for (const [i, issue] of input.entries()) {
  let r = first[i]
  if (!r || thin(r)) {
    log(`#${issue.number}: ${r ? 'thin result' : 'no result'}, re-running once`)
    r = await triage(issue, 'Retry')
    if (r && thin(r)) {
      log(`#${issue.number}: thin result again`)
      r = null
    }
  }
  // The owner decides every seedling (build, block or close): only a grill survives for one, or a build once approved (#4306).
  const seedling = /^\s*seedling\b/i.test(r?.title || '')
  if (r && r.outcome !== 'grill' && ((seedling && !(isApproved(issue) && r.outcome === 'build')) || (r.outcome === 'build' && (issue.reserved || r.publicAuthor || r.readyForHuman)))) {
    r.outcome = 'grill'
    r.question ||= { choice: 'Go ahead as the summary says?', options: ['yes', 'no'], pick: 'yes', why: 'Reserved, seedling, Public-authored or ready-for-human: the owner decides.' }
  }
  for (const q of [r?.question, ...(r?.followUps || [])]) if (q && !q.options.includes(q.pick)) log(`#${issue.number}: pick is not one of its options`)
  if (r) {
    results[issue.number] = r
    if (issue.uncommented) r.uncommented = true
  } else missing.push(issue.number)
}
if (missing.length) log(`MISSING after retry: #${missing.join(', #')}`)

// Direct overlap only, no transitive chains (#2147).
const open = Object.keys(results).map(Number).filter(n => ['build', 'grill'].includes(results[n].outcome)).sort((a, b) => a - b)
const linked = (a, b) =>
  results[a].relatedTo.includes(b) || results[b].relatedTo.includes(a) || results[a].files.some(f => results[b].files.includes(f))
const grouped = []
for (const n of open) {
  const group = grouped.find(g => g.every(m => linked(n, m)))
  if (group) group.push(n)
  else grouped.push([n])
}

return {
  results,
  missing,
  grouping: grouped.map(issues => ({
    issues,
    sharedFiles: [...new Set(issues.flatMap(n => results[n].files))].filter(f => issues.filter(n => results[n].files.includes(f)).length > 1),
  })),
}
