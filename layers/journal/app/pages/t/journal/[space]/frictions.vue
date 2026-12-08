<script setup lang="ts">
// The Friction Ledger (GLOSSARY.md), rendered. A static segment, so it outranks
// the sibling `[...slug].vue`; reads only this Space's collections via useSpace.
import { routingMap } from '#routing'
import { resolveSpaceRoute } from '#shared/routing'

definePageMeta({ name: 'journal-frictions' })
const PAGE_TITLE = 'Friction Ledger'

const route = useRoute()
const router = useRouter()
const { space, collections } = useSpace('journal')
// Only two Spaces: a session not in this one was moved to the other.
const otherSpace = Object.keys(routingMap.journal).find((s) => s !== space) ?? space

const { data } = await useAsyncData(route.path, async () => {
  const clusters = await queryCollection(collections.frictions).all()
  // Only the sessions a cluster cites travel in the payload (ADR-0028).
  const cited = new Set(clusters.flatMap((c) => c.occurrences.map((o) => o.session)))
  const goals: Record<string, string> = {}
  const own: string[] = []
  const read = async (sessions: typeof collections.sessions, isOwn: boolean) => {
    for (const s of await queryCollection(sessions).select('session', 'goal').all()) {
      if (!cited.has(s.session) || s.session in goals) continue
      goals[s.session] = s.goal
      if (isOwn) own.push(s.session)
    }
  }
  await read(collections.sessions, true)
  // Archiving moved older sessions to the other Space; read it for what is still missing.
  const other = cited.size > own.length ? resolveSpaceRoute('journal', otherSpace, undefined) : null
  if (other && otherSpace !== space) await read(other.collections.sessions, false)
  return { clusters, goals, own }
})
// A merge is an attempt: the states say what happened after it, not that it worked.
// The legend under the intro passes only a state, so `since` and the severity are optional.
function stateHint(e: { state: string; since?: number; acceptedSeverity?: string }): string {
  if (e.state === 'still recurring') return `${e.since === undefined ? 'Occurrences' : `${e.since} occurrence(s)`} dated after the latest merged PR`
  if (e.state === 'likely fixed') return `Merged PR(s) and no occurrence for ${LEDGER_QUIET_DAYS}+ days`
  if (e.state === 'fix landed') return `Merged PR(s), no occurrence yet, under ${LEDGER_QUIET_DAYS} days old`
  if (e.state === 'accepted') return `The owner accepts this cost up to ${e.acceptedSeverity ?? 'a chosen severity'}; occurrences are still counted, and one above it reopens the cluster`
  return ''
}
// The server's date renders first so hydration matches; then the viewer's clock
// takes over, since a cached render's "today" can be old (ADR-0028).
// qa's fixtures pin it to their newest occurrence, so no window ages them out (issue #3957).
const pinnedToday = space === 'qa' ? data.value?.clusters.flatMap((c) => c.occurrences.map((o) => o.date)).sort().at(-1) : undefined
const isoToday = () => pinnedToday ?? new Date().toISOString().slice(0, 10)
const today = useState('journal-ledger-today', isoToday)
onMounted(() => (today.value = isoToday()))
const days = computed({
  get: () => LEDGER_WINDOWS.find((d) => String(d) === route.query.days) ?? LEDGER_DEFAULT_DAYS,
  set: (d) => router.replace({ query: { ...route.query, days: d === LEDGER_DEFAULT_DAYS ? undefined : String(d) } }),
})
const windowStart = computed(() => ledgerWindowStart(today.value, days.value))
const panels = computed(() =>
  ledgerPanels(data.value?.clusters ?? [], space, new Set(data.value?.own), otherSpace, data.value?.goals, windowStart.value),
)
// A fix that merged inside the window should show where it fell among the hits, so a row's
// "still recurring" or "likely fixed" can be read off its strip.
function dayStrip(e: { occurrences: { date: string }[]; fixDates: string[] }) {
  const cells = ledgerDayStrip(e.occurrences.map((o) => o.date), e.fixDates, windowStart.value, today.value)
  const max = Math.max(1, ...cells.map((c) => c.count))
  const hits = cells.filter((c) => c.count).map((c) => `${c.date} ${c.count}`).join(', ')
  const fixes = cells.filter((c) => c.fix).map((c) => c.date).join(', ')
  return {
    cells: cells.map((c) => ({ ...c, height: c.count ? 25 + (75 * c.count) / max : 0 })),
    label: `Sessions per day since ${windowStart.value}: ${hits || 'none'}${fixes ? `. A fix merged on ${fixes}` : ''}`,
  }
}
const STATES = ['fix landed', 'likely fixed', 'still recurring', 'accepted']
const sections = computed(() => [
  {
    id: 'severe-h',
    title: 'Most severe',
    intro: 'The two highest severities reached, ranked by worst severity, then how often it hit that, then total.',
    entries: panels.value.severe,
  },
  {
    id: 'frequent-h',
    title: 'Most frequent',
    intro: 'The other clusters, ranked by how many sessions hit them.',
    entries: panels.value.frequent,
  },
])

// Each section lists its first clusters until the viewer expands it.
const SECTION_LIMIT = 10
const expanded = ref(new Set<string>())
const expand = (id: string) => (expanded.value = new Set(expanded.value).add(id))
function shownEntries<T>(sec: { id: string; entries: T[] }): T[] {
  return expanded.value.has(sec.id) ? sec.entries : sec.entries.slice(0, SECTION_LIMIT)
}
// A link to a hidden cluster (`#cluster-<name>`) opens its section, then scrolls to it.
onMounted(async () => {
  const target = route.hash.slice(1)
  const sec = sections.value.find((s) => s.entries.some((e) => `cluster-${e.name}` === target))
  if (!sec) return
  expand(sec.id)
  await nextTick()
  document.getElementById(target)?.scrollIntoView()
})

useSeoMeta({ title: () => `${PAGE_TITLE} · journal/${space}`, robots: journalRobots(space) })
</script>

<template>
  <main class="jd jd-doc">
    <JournalBreadcrumb :space="space" :trail="['frictions']" />

    <article class="jd-prose">
      <h1>{{ PAGE_TITLE }}</h1>
      <p>
        What went wrong, grouped by root cause. Each cluster gathers the
        <strong>frictions</strong> agents logged in their session logs; the page opens
        on the last {{ LEDGER_DEFAULT_DAYS }} days. Click a cluster (▸) for its cause,
        merged PRs and sessions, or
        <NuxtLink to="/t/glassbox/guide/walkthroughs/a-friction-becomes-a-fix">see how a friction becomes a fix</NuxtLink>.
      </p>
      <ul class="legend" aria-label="What each state means">
        <li v-for="s in STATES" :key="s"><b>{{ s }}</b> {{ stateHint({ state: s }) }}</li>
      </ul>
      <p class="window">
        <label for="ledger-window">Frictions from the last</label>
        <select id="ledger-window" v-model.number="days">
          <option v-for="d in LEDGER_WINDOWS" :key="d" :value="d">{{ d }} days</option>
        </select>
        <span>Counts, severity and ranking use only those; merged PRs and fix states use all {{ LEDGER_HORIZON_DAYS }} days. The strip on each row shows the sessions that hit it per UTC day, as the agents reported them; a green line under a day marks a merged fix.</span>
      </p>

      <template v-for="sec in sections" :key="sec.id">
        <h2 :id="sec.id">{{ sec.title }} <span class="n">{{ sec.entries.length }}</span></h2>
        <p class="intro">{{ sec.intro }}</p>
        <ul v-if="sec.entries.length" class="ledger">
          <li v-for="e in shownEntries(sec)" :id="`cluster-${e.name}`" :key="e.name">
            <details>
              <summary>
                <span class="count">{{ e.count }}<small>{{ e.count === 1 ? 'session' : 'sessions' }}</small></span>
                <span class="summary">{{ e.summary }}</span>
                <span class="pills">
                  <span class="pill sev" :class="e.worst" :title="`Worst severity: ${e.worst}`">{{ e.worst }}</span>
                  <JournalHint class="pill status" :class="e.state.replace(' ', '-')" :text="stateHint(e)">
                    {{ e.state }}
                    <template v-if="e.state === 'still recurring'"> · {{ e.since }} since last fix</template>
                    <template v-else-if="e.fixes.length"> {{ e.fixes[0]!.date.slice(5) }}</template>
                    <template v-if="e.fixes.length">
                      · {{ e.fixes.length === 1 ? 'PR' : 'PRs' }}
                      <template v-for="(f, i) in e.fixes" :key="f.pr"><a :href="f.url" @click.stop>#{{ f.pr }}</a>{{ i < e.fixes.length - 1 ? ', ' : '' }}</template>
                    </template>
                  </JournalHint>
                  <JournalHint v-for="st in [dayStrip(e)]" :key="st.label" class="strip" align="end" :text="st.label">
                    <span class="cells" aria-hidden="true">
                      <span v-for="c in st.cells" :key="c.date" class="day" :class="{ fix: c.fix }">
                        <span v-if="c.count" class="bar" :style="{ height: `${c.height}%` }" />
                      </span>
                    </span>
                    <span class="vh">{{ st.label }}</span>
                  </JournalHint>
                </span>
              </summary>
              <p class="cause">{{ e.cause }}</p>
              <p v-if="e.ref" class="ref-text"><strong>References:</strong> {{ e.ref }}</p>
              <p v-if="e.notes" class="ref-text notes"><strong>Notes:</strong> {{ e.notes }}</p>
              <template v-if="e.fixes.length">
                <h3 class="occ-h">Merged PRs to fix it</h3>
                <p class="occ-intro">Newest first, up to {{ LEDGER_MAX_PRS }}. Merged to fix it, which does not prove it worked.</p>
                <ul class="sol">
                  <li v-for="f in e.fixes" :key="f.pr">
                    {{ f.summary }} <a :href="f.url">PR #{{ f.pr }}</a> <span class="fix-date">{{ f.date }}</span>
                  </li>
                </ul>
              </template>
              <h3 class="occ-h">Occurrences</h3>
              <p class="occ-intro">Newest first: date (links to the session log), the session's goal, then the friction with its severity as its agent logged it, and → the solution it proposed.</p>
              <ul class="occ">
                <li v-for="(o, i) in e.occurrences" :key="i">
                  <span class="dot" :class="o.severity" :title="o.severity" />
                  <NuxtLink :to="o.to" :aria-label="`Session log, ${o.date}, ${o.severity}`">{{ o.date }} →</NuxtLink>
                  <span class="occ-goal"><span class="occ-label">Goal:</span> {{ o.goal || 'not available' }}</span>
                  <span class="occ-text">
                    <span class="occ-label">{{ o.severity.charAt(0).toUpperCase() + o.severity.slice(1) }} friction:</span> {{ o.description }}
                    <span class="proposed">→ {{ o.solution }}</span>
                  </span>
                </li>
              </ul>
            </details>
          </li>
        </ul>
        <button
          v-if="sec.entries.length > SECTION_LIMIT && !expanded.has(sec.id)"
          type="button"
          class="show-all"
          @click="expand(sec.id)"
        >
          Show all {{ sec.entries.length }}
        </button>
        <p v-if="!sec.entries.length">No friction clusters in this window.</p>
      </template>
    </article>

    <SiteFooter />
  </main>
</template>

<style scoped>
.legend { list-style: none; display: flex; flex-wrap: wrap; gap: 0.4rem 0.6rem; padding: 0; margin: 0 0 1rem; font-size: 0.78rem; color: var(--jd-muted); }
.legend li { padding: 0.2rem 0.6rem; border: 1px solid var(--jd-line); border-radius: 999px; background: var(--jd-surface); margin: 0; }
.legend b { font-family: var(--jd-mono); color: var(--jd-ink); margin-right: 0.35rem; font-weight: 600; }
.jd-prose { max-width: 80ch; }
.n { color: var(--jd-faint); font-weight: 400; margin-left: 0.4rem; }
.intro { color: var(--jd-muted); font-size: 0.88rem; }
.window { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem 0.6rem; font-size: 0.88rem; }
.window span { color: var(--jd-muted); font-size: 0.8rem; flex-basis: 100%; }
.window select {
  font: inherit;
  color: var(--jd-ink);
  background: var(--jd-surface);
  border: 1px solid var(--jd-line);
  border-radius: 4px;
  padding: 0.1rem 0.3rem;
  min-height: 1.5rem;
}
.window select:focus-visible { outline: 2px solid var(--jd-accent); outline-offset: 2px; }
.show-all {
  font: inherit;
  font-size: 0.85rem;
  color: var(--jd-accent);
  background: none;
  border: 1px solid var(--jd-line);
  border-radius: 4px;
  padding: 0.2rem 0.7rem;
  margin-top: 0.5rem;
  cursor: pointer;
}
.show-all:focus-visible { outline: 2px solid var(--jd-accent); outline-offset: 2px; }
.ledger { list-style: none; padding: 0; margin: 0; }
.ledger > li { margin: 0; border-top: 1px solid var(--jd-line); }
.ledger > li:first-child { border-top: 0; }
summary {
  display: grid;
  grid-template-columns: 2.6rem 1fr;
  gap: 0.3rem 0.7rem;
  padding: 0.55rem 0;
  cursor: pointer;
  list-style: none;
  font-size: 0.92rem;
}
summary::-webkit-details-marker { display: none; }
summary:focus-visible { outline: 2px solid var(--jd-accent); outline-offset: 2px; border-radius: 4px; }
.count {
  grid-row: span 2;
  font-family: var(--jd-mono);
  font-size: 1.15rem;
  font-weight: 600;
  text-align: right;
  color: var(--jd-ink);
}
.count small { display: block; font-size: 0.6rem; font-weight: 400; letter-spacing: 0.04em; color: var(--jd-muted); }
.summary { overflow-wrap: anywhere; }
.summary::before { content: '▸'; display: inline-block; width: 1rem; color: var(--jd-muted); }
details[open] .summary::before { content: '▾'; }
.pills { display: flex; flex-wrap: wrap; gap: 0.35rem; }
.strip { position: relative; margin-left: 0.2rem; }
.cells { display: inline-flex; align-items: flex-end; gap: 2px; height: 1.1rem; }
.vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.day { position: relative; display: flex; align-items: flex-end; width: 5px; height: 100%; border-bottom: 1px solid var(--jd-line); }
.day.fix { border-bottom: 2px solid var(--jd-accent); }
.bar { display: block; width: 100%; background: var(--jd-muted); }
.pill {
  font-family: var(--jd-mono);
  font-size: 0.66rem;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  padding: 0.05rem 0.5rem;
  border: 1px solid var(--jd-line);
  border-radius: 999px;
  color: var(--jd-muted);
  white-space: nowrap;
  text-decoration: none;
}
.pill.sev::before, .dot {
  content: '';
  display: inline-block;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  margin-right: 0.35rem;
  background: var(--jd-sev-nit);
}
.pill.sev.minor::before, .dot.minor { background: var(--jd-sev-minor); }
.pill.sev.moderate::before, .dot.moderate { background: var(--jd-sev-moderate); }
.pill.sev.major::before, .dot.major { background: var(--jd-sev-major); }
.pill.sev.blocker::before, .dot.blocker { background: var(--jd-sev-blocker); }
.pill.status.likely-fixed { color: var(--jd-surface); background: var(--jd-accent); border-color: var(--jd-accent); }
.pill.status.fix-landed { color: var(--jd-accent); border-color: var(--jd-accent); }
.pill.status.still-recurring { color: var(--jd-ink); border-color: var(--jd-sev-moderate); background: color-mix(in srgb, var(--jd-sev-moderate) 18%, transparent); }
.pill.status.open { color: var(--jd-ink); border-color: var(--jd-ink); }
.cause, .ref-text { margin: 0 0 0.4rem 3.3rem; font-size: 0.8rem; color: var(--jd-muted); overflow-wrap: anywhere; }
.notes { white-space: pre-line; }
.jd-prose .occ-h { margin: 0.6rem 0 0.1rem 3.3rem; font-size: 0.8rem; color: var(--jd-ink); }
.occ-intro { margin: 0 0 0.4rem 3.3rem; font-size: 0.75rem; color: var(--jd-muted); }
.occ {
  list-style: none;
  margin: 0 0 0.7rem 3.3rem;
  padding: 0;
  display: grid;
  grid-template-columns: 1fr;
  gap: 0.25rem;
  font-family: var(--jd-mono);
  font-size: 0.75rem;
}
.occ li { margin: 0; }
/* About 20 lines, then scroll inside the list. */
.occ, .sol { max-height: 24rem; overflow-y: auto; overscroll-behavior: contain; }
.sol { margin: 0 0 0.7rem 3.3rem; padding-left: 1.1rem; font-size: 0.78rem; color: var(--jd-muted); overflow-wrap: anywhere; }
.sol li { margin-bottom: 0.35rem; }
.occ-text { display: block; margin: 0.15rem 0 0.35rem 1.1rem; font-family: var(--jd-serif); font-size: 0.78rem; color: var(--jd-muted); overflow-wrap: anywhere; }
.proposed { display: block; color: var(--jd-ink); }
.occ-label { font-family: var(--jd-mono); font-size: 0.7rem; color: var(--jd-faint); }
.jd-prose .sol a { color: var(--jd-faint); font-family: var(--jd-mono); font-size: 0.7rem; }
.pill.status { white-space: normal; border-radius: 0.9rem; }
.jd-prose .pill.status a, .jd-prose .sol a { display: inline-block; padding-block: 0.3rem; margin-block: -0.3rem; }
.jd-prose .pill.status a { color: inherit; text-decoration: underline; }
.fix-date { color: var(--jd-faint); font-family: var(--jd-mono); font-size: 0.7rem; }
.jd-prose .occ a {
  display: inline-block;
  padding-block: 0.3rem;
  margin-block: -0.3rem;
  color: var(--jd-ink);
  text-decoration: none;
}
.jd-prose .occ a:hover { color: var(--jd-accent); text-decoration: underline; }
.occ-goal { margin-left: 0.5rem; font-family: var(--jd-serif); font-size: 0.8rem; color: var(--jd-muted); }
@media (max-width: 560px) {
  .cause, .ref-text, .occ, .sol, .jd-prose .occ-h, .occ-intro { margin-left: 0; }
}
</style>
