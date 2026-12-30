// Manifest for the Journal Tenant — the Platform's self-documentation (GLOSSARY.md).
// Declarative intent only (ADR-0002, ADR-0013).
import { z } from 'zod'
import { defineTenant } from '../../shared/manifest'
import { sessionSchema } from '../../shared/schemas/session'
import { utcTimestamp } from '../../shared/schemas/timestamp'

// A plain UTC calendar date. Used where
// a fact is date-scoped (at most one entry per day) rather than ordered within a
// day, so second-level precision would be unused precision, not extra safety.
const utcDate = z
  .string()
  .refine(
    (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)),
    'must be a UTC date, e.g. 2026-07-05',
  )

export const skillSchema = z
  .object({
    name: z.string(),
    category: z.enum(['platform-operation', 'general-engineering']),
    // How much the Skill matters when its kind of work comes up, not how often it
    // runs (ADR-0015). This is the grades' home:
    // - essential: broad; its absence is felt across many kinds of session.
    // - routine: it is a Routine's job and scheduled sessions run it.
    // - specialist: essential within one kind of work, even a rare one.
    // - supporting: useful, but work proceeds without it.
    // - peripheral: marginal or superseded.
    // A change needs at least two sessions as evidence.
    importance: z.enum(['essential', 'routine', 'specialist', 'supporting', 'peripheral']),
    // ≤ 12 words, plain language, no ADR/PR/session references — what a
    // first-time visitor reads before (optionally) opening `role` below.
    // Authored for `essential`/`routine`/`specialist` Skills, the ones
    // the Inventory page shows in full; `supporting`/`peripheral` skip it
    // (visitor-loop fix, 2026-09-26).
    gist: z.string().optional(),
    // The Skill's role and importance to this project, not a copy of its
    // own description, and free of PR/issue/session ids (ADR-0015). At most
    // about 50 words.
    role: z.string(),
    // Integrity pin for installed Skills only (those keyed in
    // skills-lock.json): sha256 of the installed `SKILL.md`, verified by
    // `pnpm verify:skills-lock` so an installed Skill can't be silently edited
    // (ADR-0015). Machine-managed — do NOT hand-edit; regenerate with
    // `pnpm verify:skills-lock --write`. Absent on our own Skills.
    installedSha256: z.string().optional(),
    // The goals `audit-skills` judges each run by: plain, checkable sentences.
    // The owner's, never edited by the audit (ADR-0015);
    // no PR/issue/session ids, like `role`. Not rendered on the site.
    watchFor: z
      .array(z.string().refine((v) => !/#\d+|session_01/.test(v), 'cites a PR, issue or session id; those go in observations'))
      .optional(),
    // The audit's overall verdict on how well the Skill does its job, shown on the
    // Skills page: two plain sentences, no ids or jargon.
    // `date` is when the verdict was last written, not when the Skill was last
    // examined; the page dims an old verdict (`auditIsStale`) so a past problem
    // doesn't read as current.
    auditSummary: z.object({ date: utcDate, text: z.string() }).optional(),
    // `audit-skills`' own record; its notes show only on the Skill's own page
    // (ADR-0015). Its memory between runs: what it examined, open suspicions,
    // rulings, where to look next. The newest `date` is when the Skill was last
    // examined, shown as "last audited". PR/issue/session ids go here, not in
    // `role`.
    observations: z.array(
      z.object({
        date: utcDate,
        note: z
          .string()
          .refine(
            (v) => !/session_01[0-9A-Za-z]{0,21}(?![0-9A-Za-z-])/.test(v),
            'cites a truncated session id; quote the full 24-character id',
          ),
      }),
    ),
  })
  .strict()

// One Routine's runs, with the cost each took (GLOSSARY.md, issue #2239).
// `audit-skills` appends rows from the session API's `usage`, which includes
// subagents' tokens, and `scripts/session/prune-routine-runs.ts` keeps the newest.
export const routineSchema = z
  .object({
    name: z.string(),
    runs: z.array(
      z
        .object({
          session: z.string(),
          startedAt: utcTimestamp,
          durationSeconds: z.number().int().nonnegative(),
          inputTokens: z.number().nonnegative(),
          outputTokens: z.number().nonnegative(),
          cacheReadTokens: z.number().nonnegative(),
          cacheWriteTokens: z.number().nonnegative(),
          costUsd: z.number().nonnegative(),
        })
        .strict(),
    ),
  })
  .strict()

// The Friction Ledger (GLOSSARY.md). `frictions-to-fixes`' SKILL.md holds its
// lifecycle. Counts and first/last-seen dates derive from `occurrences`;
// nothing here is a hand-written total.
export const frictionClusterSchema = z
  .object({
    name: z.string(),
    // One plain sentence a visitor can read (issue #2093).
    summary: z.string(),
    // For agents clustering Frictions: the root mechanism, then the signals
    // that identify a new occurrence.
    cause: z.string(),
    // Where a fix lands. `safe` is dispatchable; `guard-or-hook` and
    // `human-only` need a human-attended session or merge (ADR-0004,
    // docs/agents/guards.md); `outside` is the harness or a service this
    // repo cannot change.
    surface: z.enum(['safe', 'human-only', 'guard-or-hook', 'outside']),
    // The tracking state: `open`: no open issue or PR covers it. `tracked`:
    // one does. `on-trial`: inside a Prune Trial's territory (ADR-0027).
    // `accepted`: the owner accepts the cause as a cost, up to `acceptedSeverity`;
    // it shows over the fix state (issue #2148) until a fix is recorded:
    // `ledger-set.ts --fix` sets it back to `open`, and so does an occurrence
    // above that severity. Whether the merged PRs in `fixes` worked is not
    // stored: the page derives it (`ledgerFixState` in `app/utils/ledger.ts`).
    status: z.enum(['open', 'tracked', 'on-trial', 'accepted']),
    // The worst severity the owner accepted; set exactly when `status` is
    // `accepted` (`ledger-content.spec.ts` checks it: a refine would break the collection schema).
    acceptedSeverity: sessionSchema.shape.frictions.element.shape.severity.optional(),
    // Agents' notes on the status, shown on the Ledger page: the tracking issue or open PR,
    // the trial's territory match, what a fix left open, or the entry and fix a new
    // cause came from. Merged PRs that fix this entry go in `fixes`.
    ref: z.string().optional(),
    // Other clusters a Friction here could be mistaken for, each with the rule
    // that says when it goes there instead. Symmetric: the other cluster lists
    // this one (`ledger-content.spec.ts` checks it). The survey's `--summary`
    // shows them beside each entry (`prune-friction-ledger.ts`).
    related: z.array(z.object({ entry: z.string(), rule: z.string() })).default([]),
    // Agents' dated notes for later runs, shown on the Ledger page: above all
    // a designed solution a run dropped and why, so the next run doesn't
    // re-propose it without new evidence. One note per line, newest last.
    notes: z.string().optional(),
    // The merged PRs meant to fix (part of) the cause, oldest first: what the
    // Ledger shows as "Merged PRs to fix it"; a merge does not prove the fix held. `date` is the merge date.
    fixes: z
      .array(z.object({ pr: z.number().int().positive(), date: utcDate, summary: z.string() }))
      .default([]),
    // One per session, or a session read twice by overlapping windows would
    // inflate the recurrence count.
    occurrences: z
      .array(
        z.object({
          session: z.string(),
          date: utcDate,
          severity: sessionSchema.shape.frictions.element.shape.severity,
          // A copy of the session's friction this occurrence is about, whose
          // severity is `severity`, so a later run can re-cluster without
          // reading the session logs (`.agents/skills/frictions-to-fixes/scripts/print-ledger-occurrence.ts` prints it).
          description: z.string(),
          solution: z.string(),
        }),
      )
      .refine((occ) => new Set(occ.map((o) => o.session)).size === occ.length, 'a session is listed twice'),
  })
  .strict()

export default defineTenant({
  name: 'journal',
  // A lifecycle split: `current` is the live week, `archived` the older entries
  // (issue #868). It also exercises ADR-0004's L3 isolation invariant: this
  // layer's e2e checks an archived route doesn't leak `current` content.
  // `qa` holds fixture `frictions` and `skills` for the e2e tests, which must
  // not read content the archive sweeps move; no `pages` or `sessions`, so the
  // Catalog sees nothing of it (issue #3957).
  spaces: ['current', 'archived', 'qa'],
  collections: {
    // Rendered documentation pages — 1:1 file → route within the Space.
    pages: {
      type: 'page',
      kind: 'page', // opt into the cross-Tenant #catalog (ADR-0025)
      source: '**/*.md',
      // A Digest's one-line headline (`summary`) comes from the `page` kind's
      // contract (shared/kinds.ts, ADR-0025); the Journal home page lists it
      // live (ADR-0010). Ordinary pages omit it.
      schema: z.object({
        // `page` type already supplies path/title/description/body/seo.
        badge: z.string().optional(),
        // A Space root's short plain lead, shown above the "New here?" cards.
        lead: z.string().optional(),
        // Dashboard on-ramp opt-in (the "New here?" cards on the Space landing).
        // A page surfaces itself as a card by setting `onramp` to its sort order
        // (lowest first); `onrampLabel`/`onrampBlurb` carry the card's teaser copy,
        // kept distinct from the page's own title/description. Ordinary pages omit
        // all three. Consumed in app/pages/t/journal/[space]/index.vue.
        onramp: z.number().int().positive().optional(),
        onrampLabel: z.string().optional(),
        onrampBlurb: z.string().optional(),
      }),
    },
    // The Platform's Skill Inventory — structured data, not routed. Strict → L1.
    // Its purpose is NOT to restate each Skill's own description, but to record
    // its *role and importance to this project*. Installed Skills come wholesale
    // from `mattpocock/skills` (skills-lock.json), so this is where they get
    // Terrarium-specific context (ADR-0015). The
    // `audit-skills` Skill keeps our own Skills' entries current.
    skills: {
      type: 'data',
      source: '**/*.yml',
      schema: skillSchema,
    },
    // Session logs — one append-only, honest self-report per Claude session
    // (ADR-0009). The shape is now the shared **`session` collection kind**
    // (ADR-0025): its schema is single-homed in `shared/schemas/session.ts` and
    // referenced by `kind` here, so the Commons Timeline can read sessions across
    // the Catalog without re-declaring the schema. `scripts/session/log-session.ts`
    // validates authored logs against that same shared schema.
    sessions: { type: 'data', kind: 'session', source: '**/*.yml' },
    // Cost of each scheduled Routine run, kept apart from the Inventory because
    // only Skills a Routine runs have it.
    routines: {
      type: 'data',
      source: '**/*.yml',
      schema: routineSchema,
    },
    frictions: {
      type: 'data',
      source: '**/*.yml',
      schema: frictionClusterSchema,
    },
  },
})
