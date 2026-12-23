// The Almanac — the shared reactive state under the specimen page's almanac
// dial (#282, map #279), and THE contract the dial-driven MDC components
// (`::almanac`, `:season`, `::phase-note`, `::sighting`) build against. On a
// specimen the dial drives that creature's own phenology PHASES: the shared
// `day` decides which phase the needle rides, and each `::phase-note` shows only
// in its own phase, so turning the dial swaps the prose. The six shared seasons
// stay on the rim as informational context, not the content axis. Auto-imported
// layer-wide (.claude/rules/tenant-layers.md).
//
// ── The contract ─────────────────────────────────────────────────────────────
// The specimen page owns the state and provides it once in its setup:
//
//   const almanac = provideAlmanac({
//     phases: () => specimen.value?.phenology?.phases ?? [], // live getter
//     initialDay: parseAlmanacDayParam(route.query.day),     // null → today
//   })
//
// Any descendant — the wheel itself, or an MDC component arbitrarily deep
// inside `<ContentRenderer>` — injects it:
//
//   const almanac = useAlmanac()   // Almanac | null
//
// `useAlmanac()` returns **null** (never throws) when no ancestor provided the
// state, so an MDC component pasted into a non-specimen Document degrades
// gracefully instead of crashing the page — always null-check.
//
// Typical usage: a `::phase-note{of="x"}` shows while the needle sits in that
// phase (collapsing to the needle's phase on mount — see PhaseNote); a
// `::sighting{date}` does `register({ id: useId(), day: dateToDay(date),
// kind: 'sighting' })` in setup and `unregister(id)` in `onUnmounted`. Marks
// registered by components that render after the wheel (everything inside the
// essay does) appear on the dial reactively — client-side, post-hydration — by
// design, so the server-rendered markup stays mismatch-free.
//
// ── Extensions ───────────────────────────────────────────────────────────────
// `focusPulse`/`focusDay(day)` — the clickable-tick path: tapping a dial tick
// moves the needle to that exact day AND bumps `focusPulse`, and the matching
// `::sighting` watches the pulse to scroll its quote into view. Distinct from
// the silent `setDay` so a descendant reacts only to a deliberate "take me
// there", not to every drag that crosses its day.
// `observations`/`findSighting(date)` — the biome's dated ledger, provided by
// the page alongside `phases`, so a `::sighting{date}` can quote the
// observation's own note without retyping it (single-homed; lookup semantics
// in utils/almanacState.ts's findObservationOn).
//
// ── SSR / hydration (#279 decision 4) ────────────────────────────────────────
// `today` is computed once per request on the server and carried to the client
// in the Nuxt payload (`useState`), so a request served across midnight — or a
// server in another timezone — cannot park the SSR needle on one day and the
// hydrating client's on another. The state itself is created in the page's
// setup, i.e. per request: nothing leaks across requests. The mark-list and
// parsing semantics are pure functions in `utils/almanacState.ts`, unit-tested
// in `layers/atlas/tests/unit/almanac-state.spec.ts`.
import type { InjectionKey, MaybeRefOrGetter, Ref } from 'vue'

/** The Almanac contract — what `useAlmanac()` returns (protocol in the file
 *  header above). */
export interface Almanac {
  /** The needle's current day-of-year, always normalized to 0..364. Reactive
   *  and shared: the wheel writes it on drag, `::phase-note`/`:season` read it. */
  day: Ref<number>
  /** Move the needle. Rounds + normalizes onto the wheel (365 → 0, -1 → 364). */
  setDay: (d: number) => void
  /** The real current day-of-year — the needle's home/reset position. */
  today: number
  /** The specimen's phenology phases (empty array when it has none) — the dial's
   *  hatched inner arcs. A Ref because the catch-all page instance can be reused
   *  across specimens. */
  phases: Readonly<Ref<PhenologyPhase[]>>
  /** The specimen's display name (binomial), so the dial can label its phase
   *  arcs as this creature's own — distinct from the shared seasons on the rim.
   *  Undefined off a specimen (e.g. the biome-landing season dial). */
  specimenLabel: Readonly<Ref<string | undefined>>
  /** Marks registered by descendants, deduped by id and sorted by day (then
   *  id) — see `withAlmanacMark` in utils/almanacState.ts. */
  marks: Readonly<Ref<AlmanacMark[]>>
  /** Register (or re-register — same id replaces) a mark. Call in setup. */
  register: (mark: AlmanacMark) => void
  /** Remove a mark by id — call on unmount. Unknown ids are a no-op. */
  unregister: (id: string) => void
  /** A monotonic pulse bumped by `focusDay` — the "take me to this exact day
   *  AND draw the reader's eye there" signal the clickable dial ticks fire. A
   *  `::sighting` watches it and scrolls its quote into view when its own day
   *  is the target, so it reacts to a deliberate tap on its tick, not to every
   *  drag that happens to cross its day. */
  focusPulse: Readonly<Ref<number>>
  /** Move the needle to `day` (engaging the dial) and bump `focusPulse` — the
   *  clickable-tick path, distinct from the silent `setDay`. */
  focusDay: (day: number) => void
  /** This biome's dated field-log observations (empty when none provided) —
   *  the ledger a `::sighting{date}` quotes. */
  observations: Readonly<Ref<AlmanacObservation[]>>
  /** The ledger's entry for a real date ('YYYY-MM-DD'): an observation of this
   *  page's own specimen when there is one, else any in-biome entry of that
   *  date; `undefined` when the ledger is silent. Reactive when called inside
   *  a computed (it reads `observations`). */
  findSighting: (date: string) => AlmanacObservation | undefined
}

export interface ProvideAlmanacOptions {
  /** The specimen's phases; a getter/ref keeps it live across page reuse. */
  phases?: MaybeRefOrGetter<PhenologyPhase[] | undefined>
  /** The specimen's display name, for the dial's phase-vs-season legend. */
  specimenLabel?: MaybeRefOrGetter<string | undefined>
  /** Where the needle parks initially — a parsed `?day=` param when present.
   *  `null`/`undefined` mean "no override": park at today. */
  initialDay?: number | null
  /** This biome's dated observations, for `findSighting` — a getter/ref keeps
   *  it live across page reuse (#283 extension). */
  observations?: MaybeRefOrGetter<AlmanacObservation[] | undefined>
  /** The page's own specimen slug — `findSighting` prefers its observations
   *  over another inhabitant's on the same date. */
  specimen?: MaybeRefOrGetter<string | undefined>
}

const almanacInjectionKey: InjectionKey<Almanac> = Symbol('atlas-almanac')

/** Create the Almanac state, `provide()` it to descendants, and return it.
 *  Call once from the owning page's setup. */
export function provideAlmanac(options: ProvideAlmanacOptions = {}): Almanac {
  const today = normalizeDay(Math.round(useGlassToday()))
  const day = ref(normalizeDay(Math.round(options.initialDay ?? today)))
  const markList = ref<AlmanacMark[]>([])
  const focusPulse = ref(0)
  const observations = computed(() => toValue(options.observations) ?? [])

  const almanac: Almanac = {
    day,
    setDay: (d: number) => {
      day.value = normalizeDay(Math.round(d))
    },
    today,
    phases: computed(() => toValue(options.phases) ?? []),
    specimenLabel: computed(() => toValue(options.specimenLabel)),
    marks: computed(() => markList.value),
    register: (mark: AlmanacMark) => {
      markList.value = withAlmanacMark(markList.value, mark)
    },
    unregister: (id: string) => {
      markList.value = withoutAlmanacMark(markList.value, id)
    },
    focusPulse,
    focusDay: (d: number) => {
      day.value = normalizeDay(Math.round(d))
      focusPulse.value++
    },
    observations,
    findSighting: (date: string) =>
      findObservationOn(observations.value, date, toValue(options.specimen)),
  }
  provide(almanacInjectionKey, almanac)
  return almanac
}

/** The Almanac provided by an ancestor, or null when none was — degrade
 *  gracefully (render static, register nothing) rather than assume. */
export function useAlmanac(): Almanac | null {
  return inject(almanacInjectionKey, null)
}

/** Today as a Glass-Year day (0..364), SSR-stable: computed on the server,
 *  payload-carried, identical during hydration. */
export function useGlassToday(): number {
  return useState('atlas-glass-today', () => glassDayOf(new Date())).value
}

/** Mirror the needle's day into `?day=` (shareable, zero new routes). Parked at
 *  today, the default, the param comes off. vue-router's `history.state` is kept,
 *  with `current` updated: its next `push()` rewrites this entry to that URL, and
 *  a stale one would drop `?day=` (#4296). */
export function writeAlmanacDayToUrl(day: number, today: number) {
  if (import.meta.server) return
  const url = new URL(window.location.href)
  if (day === today) url.searchParams.delete('day')
  else url.searchParams.set('day', String(day))
  const current = url.pathname + url.search + url.hash
  history.replaceState({ ...history.state, current }, '', url.toString())
}
