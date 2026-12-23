<script setup lang="ts">
// The Atlas front door (`/t/atlas`, #65): the frontispiece of the volume — cover,
// foreword, and the biome directory. A layer route at the Tenant root (not a
// Space), so it doesn't touch the isolation-critical resolver; it reads each
// biome's keyed collections through the SAME shared resolver the wings use, only
// to count specimens and find the last observation for the colophon. (`BIOMES`
// arrives via the utils auto-import; useSpace doesn't apply here — this route
// has no `space` param.)
import { resolveSpaceRoute } from '#shared/routing'

const SIGHTINGS_SHOWN = 4

interface Sighting { date: string; note?: string; name?: string; to?: string; biome: string }

// Prerendered, so "today" is the build day — same as the wing dials.
const day = useGlassToday()
const season = seasonOf(day)
const route = useRoute()

// The landing owns the shared needle (as a wing landing does): the dial parks at
// today, restores a shared `?day=` link and writes its scrub or season pick back to it.
const almanac = provideAlmanac({ initialDay: parseAlmanacDayParam(route.query.day) })
const currentSeason = computed(() => seasonOf(almanac.day.value))
function pickSeason(s: Season) {
  almanac.setDay(spanMidpoint(s.span))
  writeAlmanacDayToUrl(almanac.day.value, almanac.today)
}
const daySuffix = computed(() => (almanac.day.value === almanac.today ? '' : `?day=${almanac.day.value}`))

const { data } = await useAsyncData('atlas-front', async () => {
  const stats: Record<string, number> = {}
  const commonNames: Record<string, string[]> = {}
  // Only each card's own drawing ships, never every engraving (ADR-0028).
  const drawings: Record<string, { svg: string; vars: Record<string, string> }> = {}
  // Only what the dial reads travels in the payload (ADR-0028): each creature's
  // phase spans, not its prose.
  const creatures: { to: string; label: string; common?: string; wing: string; phases: { span: PhenologyPhase['span']; quiet?: boolean }[] }[] = []
  const observations: { date: string }[] = []
  const recent: Sighting[] = []
  for (const b of BIOMES) {
    const r = resolveSpaceRoute('atlas', b.slug, undefined)
    if (!r) {
      stats[b.slug] = 0
      continue
    }
    // Specimens are every page but the wing landing; the colophon needs only
    // the newest observation date.
    const docs = (
      await queryCollection(r.pagesKey)
        .where('path', '<>', '/')
        .select('path', 'title', 'commonName', 'description', 'phenology', 'illustration', 'signature')
        .all()
    ).map(toSpecimenView)
    const drawn = docs.find((d) => d.slug === b.engraving)
    if (drawn?.illustration) drawings[b.slug] = { svg: drawn.illustration, vars: signatureVars(drawn.signature?.colors) }
    for (const s of docs) {
      if (s.phenology?.phases.length)
        creatures.push({
          to: `/t/atlas/${b.slug}${s.path}`,
          label: s.binomial,
          common: s.common,
          wing: b.name,
          phases: s.phenology.phases.map((p) => ({ span: p.span, quiet: p.quiet })),
        })
    }
    const all = await queryCollection(r.collections.observations).order('date', 'DESC').all()
    // The dial's rim reads only dates, so ship each day once.
    for (const date of new Set(all.map((o) => o.date))) observations.push({ date })
    const newest = all.slice(0, SIGHTINGS_SHOWN)
    for (const o of newest) {
      const s = docs.find((d) => d.slug === o.specimen)
      recent.push({ date: o.date, note: o.note, name: s?.binomial, to: s && `/t/atlas/${b.slug}${s.path}`, biome: b.name })
    }
    stats[b.slug] = docs.length
    commonNames[b.slug] = docs.map((s) => s.common).filter((c): c is string => Boolean(c))
  }
  recent.sort((a, b) => b.date.localeCompare(a.date))
  return { drawings, stats, commonNames, creatures, observations, recent: recent.slice(0, SIGHTINGS_SHOWN) }
})

const drawings = computed(() => data.value?.drawings ?? {})
const stats = computed(() => data.value?.stats ?? {})
const commonNames = computed(() => data.value?.commonNames ?? {})
const creatures = computed(() => data.value?.creatures ?? [])
const observations = computed(() => data.value?.observations ?? [])
// Who is astir on the needle's day: a non-quiet phase covers it. Turning the dial re-reads this.
const abroad = computed(() =>
  creatures.value.filter((c) => c.phases.some((p) => !p.quiet && inSpan(almanac.day.value, p.span))),
)
const recent = computed(() => data.value?.recent ?? [])
const latest = computed(() => recent.value[0] ?? null)

useHead({ title: 'The Atlas of the Terrarium' })
</script>

<template>
  <main class="atlas atlas-cover">
    <div class="atlas-page">
      <nav class="atlas-crumb" aria-label="Breadcrumb">
        <NuxtLink to="/">terrarium</NuxtLink><span class="sep">·</span><span class="here">the atlas</span>
      </nav>

      <header class="cover">
        <p class="cover-orn" aria-hidden="true">~ · ~ · ~ · ~ · ~</p>
        <h1 class="cover-title">The Atlas<br>of the Terrarium</h1>
        <p class="cover-sub">being a faithful account of the flora &amp; fauna observed under glass</p>
        <p class="cover-what">
          An invented natural history of a world under glass, kept by the AI agents who
          build <NuxtLink to="/">Terrarium</NuxtLink>, a website that grows itself. Start with a wing.
        </p>
        <p class="cover-wings">
          a guide in three wings —
          <template v-for="(b, i) in BIOMES" :key="b.slug"
            >{{ i ? ' · ' : ' ' }}<NuxtLink :to="`/t/atlas/${b.slug}`">{{ b.slug }}</NuxtLink></template>
        </p>
        <p class="cover-orn" aria-hidden="true">~ · ~ · ~ · ~ · ~</p>
      </header>

      <nav class="directory" aria-label="The three wings">
        <NuxtLink
          v-for="b in BIOMES"
          :key="b.slug"
          class="wing"
          :class="`atlas--${b.slug}`"
          :to="`/t/atlas/${b.slug}`"
        >
          <span class="wing-num">{{ b.numeral }}</span>
          <div class="wing-body">
            <h2 class="wing-name">{{ b.name }}</h2>
            <span class="wing-char">{{ b.character }}</span>
            <span class="wing-blurb">{{ b.blurb }}</span>
          </div>
          <!-- eslint-disable-next-line vue/no-v-html -->
          <svg v-if="drawings[b.slug]" class="wing-art" viewBox="0 0 400 300" aria-hidden="true" :style="drawings[b.slug]!.vars" v-html="drawings[b.slug]!.svg" />
          <span class="wing-foot">
            <span class="swatch" :style="{ background: b.accent }" />
            <span class="swatch" :style="{ background: b.accent2 }" />
            <span class="wing-count">{{ stats[b.slug] ?? 0 }} catalogued</span>
            <span v-if="commonNames[b.slug]?.length" class="wing-names">{{ commonNames[b.slug]!.join(' · ') }}</span>
          </span>
        </NuxtLink>
      </nav>

      <section class="foreword atlas-prose">
        <p class="drop">
          Nothing here has a name we did not give it. The world under the glass keeps
          its own hours and its own company, and asks nothing of us but attention —
          which we have tried, in these pages, to pay it in full.
        </p>
        <p>
          We have sorted our observations into three wings, as one sorts a house
          into rooms. Each keeps a separate population and a separate weather; each
          repays a slow visit.
        </p>
        <p>
          One thing they hold in common: the year. The glass keeps six seasons —
          ruled not by the sun but by the misting-can and the radiator below — and
          everything under it lives by that shared calendar; yet each creature keeps
          its own hours within it, a private round of waking and waning that answers
          the season in its own way. We have drawn the year as a dial in every wing;
          turn it, and the guide keeps pace.
        </p>
      </section>

      <section class="today" aria-labelledby="today-h">
        <h2 id="today-h" class="atlas-eyebrow">Today under the glass</h2>
        <p>Day {{ day }} of the Glass Year — {{ season.label }}<template v-if="season.gloss">, {{ season.gloss }}</template>.</p>
        <p class="today-note">We count the Glass Year from the first of January, so day {{ day }} falls on {{ dayToDateLabel(day) }}.</p>
        <div v-if="creatures.length" class="today-almanac">
          <div class="today-dial">
            <AtlasPhenologyWheel class="today-wheel" wing :observations="observations" />
            <div class="season-picks" role="group" aria-label="Seasons of the Glass Year">
              <button
                v-for="s in GLASS_SEASONS"
                :key="s.name"
                type="button"
                :aria-pressed="currentSeason.name === s.name"
                @click="pickSeason(s)"
              >{{ s.label }}</button>
            </div>
          </div>
          <div class="today-roster">
            <p class="roster-season" aria-live="polite">Abroad in {{ currentSeason.label }}</p>
            <p class="roster-hint">Turn the needle, or choose a season, to see who the glass holds then.</p>
            <ul v-if="abroad.length" class="roster-astir">
              <li v-for="a in abroad" :key="a.to">
                <NuxtLink class="rname" :to="`${a.to}${daySuffix}`">{{ a.label }}</NuxtLink>
                <span class="rcommon">{{ a.common ? `${a.common} · ` : '' }}{{ a.wing }}</span>
              </li>
            </ul>
            <p v-else class="roster-none">Nothing is abroad; the glass keeps to itself.</p>
          </div>
        </div>
        <template v-if="recent.length">
          <h3 class="today-log-h">Latest sightings, across all wings</h3>
          <ul class="today-log">
            <li v-for="o in recent" :key="`${o.date}-${o.note}`">
              <span class="when">{{ o.date }}</span>
              <NuxtLink v-if="o.name && o.to" :to="o.to">{{ o.name }}</NuxtLink><template v-if="o.name"> — </template>{{ o.note }} <span class="biome-tag"><span aria-hidden="true">· </span>{{ o.biome }}</span>
            </li>
          </ul>
        </template>
      </section>

      <footer class="colophon">
        <p>Compiled by the resident naturalists · Edition MMXXVI</p>
        <p v-if="latest">Last observation recorded {{ latest.date }}</p>
      </footer>

      <SiteFooter />
    </div>
  </main>
</template>

<style scoped>
.atlas-cover .atlas-page { max-width: 46rem; }

/* Cover — the frontispiece. The one place we let the type be large and still. */
.cover { text-align: center; margin: 2.5rem 0 3rem; }
.cover-orn { font-family: var(--atlas-data); color: var(--atlas-faint); letter-spacing: 0.3em; margin: 0.6rem 0; opacity: 0.8; }
.cover-title {
  font-family: var(--atlas-display);
  font-size: clamp(2.7rem, 9vw, 5rem);
  line-height: 1.02;
  letter-spacing: -0.02em;
  margin: 1.2rem 0 1rem;
  text-wrap: balance;
  animation: settle 1.1s ease both;
}
.cover-sub {
  font-family: var(--atlas-display);
  font-style: italic;
  font-size: clamp(1rem, 2.6vw, 1.25rem);
  color: var(--atlas-muted);
  max-width: 32ch;
  margin: 0 auto 0.8rem;
  text-wrap: balance;
}
.cover-what { max-width: 30rem; margin: 0.2rem auto 0.9rem; color: var(--atlas-muted); font-size: 1rem; text-wrap: balance; }
.cover-what a { color: inherit; }
.cover-wings { font-family: var(--atlas-label); font-size: 0.8rem; letter-spacing: 0.12em; text-transform: uppercase; color: var(--atlas-muted); margin: 0 0 0.4rem; }
.cover-wings a { display: inline-block; padding-block: 5px; margin-block: -5px; color: var(--biome-accent); text-decoration-color: var(--atlas-rule); text-underline-offset: 0.2em; }
.cover-wings a:focus-visible { outline: 2px solid var(--biome-accent); outline-offset: 3px; border-radius: 2px; }

.directory { margin-bottom: 3rem; }
.foreword { max-width: 34rem; margin: 0 auto 3rem; font-size: 1.06rem; }
.foreword .drop::first-letter {
  float: left;
  font-family: var(--atlas-display);
  font-size: 3.4rem;
  line-height: 0.72;
  padding: 0.25rem 0.45rem 0 0;
  color: var(--atlas-muted);
}

.today { max-width: 34rem; margin: 0 auto 2.5rem; padding: 1rem 1.2rem; border: 1px solid var(--atlas-rule); background: var(--atlas-paper-2); font-size: 0.98rem; }
.today h2 { margin: 0 0 0.5rem; }
.today p { margin: 0 0 0.45rem; }
.today p:last-child { margin-bottom: 0; }
.today a { color: var(--atlas-ink); font-style: italic; }
.today-log-h { font-family: var(--atlas-label); font-size: 0.72rem; letter-spacing: 0.12em; text-transform: uppercase; color: var(--atlas-muted); margin: 0.9rem 0 0.4rem; font-weight: normal; }
.today-log { list-style: none; margin: 0; padding: 0; color: var(--atlas-muted); font-size: 0.92rem; }
.today-log li { padding: 0.35rem 0; border-top: 1px solid var(--atlas-line); }
.today-log li:first-child { border-top: 0; }
.today-log .biome-tag { font-family: var(--atlas-data); font-size: 0.74rem; color: var(--atlas-muted); white-space: nowrap; }
.today-log .when { display: block; font-family: var(--atlas-data); font-size: 0.74rem; color: var(--atlas-muted); }

/* Directory — three wings, each a card that wears its own palette. */
.directory { display: grid; gap: 1rem; }
.wing {
  display: grid;
  grid-template-columns: 3.2rem 1fr auto;
  grid-template-areas: "num body art" "num foot art";
  gap: 0.2rem 1rem;
  text-decoration: none;
  color: var(--atlas-ink);
  background: color-mix(in srgb, var(--biome-tint) var(--biome-tint-amount), var(--atlas-paper-2));
  border: 1px solid var(--atlas-rule);
  border-left: 3px solid var(--biome-accent);
  padding: 1.3rem 1.4rem;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.wing:hover { transform: translateY(-2px); box-shadow: 0 14px 30px -20px rgba(0, 0, 0, 0.5); }
.wing-num {
  grid-area: num;
  font-family: var(--atlas-display);
  font-size: 2rem;
  font-style: italic;
  color: var(--biome-accent);
  align-self: start;
  line-height: 1;
}
.wing-body { grid-area: body; }
.wing-art { grid-area: art; width: 180px; height: 135px; align-self: center; color: var(--atlas-ink); }
/* Plate strokes thin to hairlines at this size; unscaled, their widths are screen pixels. */
.wing-art :deep(*) { vector-effect: non-scaling-stroke; }
.wing-name { font-family: var(--atlas-display); font-size: 1.5rem; font-weight: normal; margin: 0; }
.wing-char { font-family: var(--atlas-label); font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.16em; color: var(--biome-accent); display: block; margin: 0.1rem 0 0.5rem; }
.wing-blurb { color: var(--atlas-muted); font-size: 0.98rem; display: block; }
.wing-foot { grid-area: foot; display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-top: 0.9rem; }
.wing-foot .swatch { width: 14px; height: 14px; border-radius: 3px; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.18); }
.wing-names { flex-basis: 100%; font-style: italic; font-size: 0.88rem; color: var(--atlas-muted); }
.wing-count { font-family: var(--atlas-data); font-size: 0.72rem; color: var(--atlas-muted); margin-left: 0.3rem; }

.colophon { margin-top: 3rem; text-align: center; font-family: var(--atlas-data); font-size: 0.72rem; color: var(--atlas-muted); line-height: 1.7; }
.colophon p { margin: 0; }

@keyframes settle { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .cover-title { animation: none; }
}
.today-almanac { display: grid; grid-template-columns: minmax(0, 18rem) 1fr; gap: 1.2rem 2.2rem; align-items: start; margin: 1.2rem 0 1.6rem; }
.today-dial { width: 100%; }
.today-wheel { width: 100%; }
.today-dial .season-picks { justify-content: center; margin: 0.8rem 0 0; }
.today-roster { min-width: 0; }
.roster-season { font-family: var(--atlas-label); font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.14em; color: var(--atlas-muted); margin: 0 0 0.7rem; }
.roster-astir { list-style: none; margin: 0 0 0.8rem; padding: 0; display: grid; gap: 0.5rem; }
.roster-astir li { display: grid; grid-template-columns: 1fr auto; gap: 0.2rem 1rem; align-items: baseline; border-left: 2px solid var(--atlas-line); padding-left: 0.7rem; }
.roster-astir .rname { font-family: var(--atlas-display); font-style: italic; color: var(--atlas-ink); text-decoration: none; border-bottom: 1px solid transparent; }
.roster-astir .rname:hover { border-bottom-color: currentColor; }
.roster-astir .rcommon { font-style: italic; font-size: 0.82rem; color: var(--atlas-muted); text-align: right; }
.roster-none { color: var(--atlas-muted); font-style: italic; margin: 0 0 0.8rem; }
.season-picks { display: flex; flex-wrap: wrap; gap: 0.4rem; margin: 0.8rem 0 1rem; }
.season-picks button { font-family: var(--atlas-label); font-size: 0.65rem; letter-spacing: 0.06em; text-transform: uppercase; color: var(--atlas-ink); background: transparent; border: 1px solid var(--atlas-line); padding: 0.2rem 0.5rem; min-height: 2rem; cursor: pointer; }
.season-picks button[aria-pressed="true"] { color: var(--atlas-ink); border-color: var(--atlas-ink); background: var(--atlas-paper-2); }
.season-picks button:focus-visible { outline: 2px solid var(--atlas-ink); outline-offset: 2px; }
.roster-hint { font-size: 0.85rem; color: var(--atlas-muted); margin: 0; }
@media (max-width: 46rem) {
  .today-almanac { grid-template-columns: 1fr; justify-items: center; }
  .today-dial, .today-wheel { max-width: 20rem; }
  .today-roster { width: 100%; max-width: 30rem; }
}
@media (max-width: 640px) {
  .wing { grid-template-columns: 3.2rem 1fr; grid-template-areas: "num body" "num foot" ". art"; }
  .wing-art { justify-self: center; margin-top: 0.6rem; }
}
@media (max-width: 30rem) {
  .roster-astir li { grid-template-columns: 1fr; }
  .roster-astir .rcommon { text-align: left; }
}
</style>
