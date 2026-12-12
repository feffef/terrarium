<script setup lang="ts">
// The site (dig-report) entry (`/t/midden/trench/<site>`). Only `trench` has Sites
// — the `stores` Space has no `pages` Documents at all (GLOSSARY.md, "The Stores"),
// so this route resolves but never finds one there. Post-MVP simplification
// (owner-directed, this branch): the scroll-synced stratigraphy gauge is gone —
// the curator's prose with inline `::midden-artifact` embeds (each an open, flat
// find; see MiddenArtifact.vue) is the page. `land → read`. The margin the gauge
// occupied now holds the CONDITION KEY (owner-directed, final merged design): a
// slim, static, `position: sticky` sidebar defining only the grades present in
// THIS report's finds (MiddenConditionKey.vue) — the legend re-homed from the
// landing to where its words actually appear. On narrow viewports the key drops
// above the prose as a short strip instead of overlapping it.
//
// Isolation-respecting and presentation-only (ADR-0006): resolves through the SAME
// shared, unit-tested `resolveSpaceRoute` (via `useSpace`), then reads only this
// Space's own keyed pages/artifacts. The former `useMiddenTrenchData` composable
// was folded away in the simplification — the page's derived data (the compact
// meta line, the present-grade list) is computed straight from this same-Space load.
const route = useRoute()
const { space, path, pagesKey, collections } = useSpace('midden')
const siteSlug = computed(() => path.replace(/^\//, ''))

const { data, error } = await useAsyncData(route.path, async () => {
  const pages = await queryCollection(pagesKey).all()
  const site = pages.find((p) => p.path === path) ?? null
  // Only this site's own finds are needed — for the compact meta line below.
  const artifacts = await queryCollection(collections.artifacts).where('site', '=', siteSlug.value).all()
  // Same order as the trench landing's list (TrenchLanding.vue).
  const order = middenReportOrder(pages.filter((p) => p.path !== '/'), await queryCollection(collections.artifacts).all())
  const at = order.findIndex((p) => p.path === path)
  const link = (p?: (typeof pages)[number]) => (p ? { title: p.title ?? p.path.slice(1), href: `/t/midden/${space}${p.path}` } : null)
  return { site, artifacts, prev: at > 0 ? link(order[at - 1]) : null, next: at >= 0 ? link(order[at + 1]) : null }
})

const site = computed(() => data.value?.site ?? null)
const prev = computed(() => data.value?.prev ?? null)
const next = computed(() => data.value?.next ?? null)
const siteArtifacts = computed(() => data.value?.artifacts ?? [])

// Compact dig-report meta line: which season(s) it spans, the find count, and the
// assessed-date span — all derived from the REAL artifact data.
const touchedSeasons = computed(() => {
  const strata = new Set(siteArtifacts.value.map((a) => a.stratum))
  return DIG_SEASONS.filter((s) => strata.has(s.slug))
})
const seasonSummary = computed(() => {
  const t = touchedSeasons.value
  return t.length === 1 ? t[0]!.label : `${t.length} seasons`
})
const assessedSpan = computed(() => {
  const dates = siteArtifacts.value.map((a) => a.assessedAt).sort()
  if (dates.length === 0) return ''
  const lo = formatMiddenDate(dates[0]!)
  const hi = formatMiddenDate(dates[dates.length - 1]!)
  return lo === hi ? lo : `${lo} – ${hi}`
})

// "In this report": the finds in the order the prose embeds them, not query order.
// Walks the raw minimark body, `[tag, props, ...children]`, so nested embeds count.
const findList = computed(() => {
  const slugs: string[] = []
  const walk = (node: unknown) => {
    if (!Array.isArray(node)) return
    if (node[0] === 'midden-artifact') slugs.push(String((node[1] as { slug?: string }).slug))
    else node.slice(2).forEach(walk)
  }
  const body = site.value?.body as { value?: unknown[] } | undefined
  body?.value?.forEach(walk)
  return [...new Set(slugs)].flatMap((slug) => siteArtifacts.value.find((a) => a.stem === slug) ?? [])
})
// Open where there is room; on a phone it would push the first paragraph down (PR #1709).
const findsBox = ref<HTMLDetailsElement>()
onMounted(() => {
  if (findsBox.value && window.matchMedia('(max-width: 44rem)').matches) findsBox.value.open = false
})

// The grades present in THIS report's finds, in the canonical decay-then-
// orthogonal order (#523) — the condition key defines only these.
const presentGrades = computed<Grade[]>(() => {
  const present = new Set(siteArtifacts.value.map((a) => a.condition))
  return CONDITION_ORDER.filter((g) => present.has(g))
})

// First-use glosses across prose and the embedded finds' notes (issue #1463).
const glossed = computed(() => {
  const body = site.value?.body as { type?: string; value?: Parameters<typeof middenGlossBody>[0] } | undefined
  if (!site.value || body?.type !== 'minimark' || !body.value) return null
  const { nodes, notes } = middenGlossBody(body.value, Object.fromEntries(siteArtifacts.value.map((a) => [a.stem, a.catalogNote])))
  return { site: { ...site.value, body: { ...body, value: nodes } }, notes }
})
provide(MIDDEN_GLOSSED_NOTES, computed(() => glossed.value?.notes ?? {}))
// Passed by hand: @nuxt/content's built manifest only lists components the content itself names.
const glossComponents = { 'midden-gloss': resolveComponent('MiddenGloss') }

if (!site.value && !error.value) setResponseStatus(404)

useHead({ title: () => `${site.value?.title.replaceAll('`', '') ?? 'Not found'} · The Midden` })
</script>

<template>
  <main class="midden">
    <article v-if="site" class="midden-page midden-report">
      <header class="midden-report__head">
        <nav class="tech midden-crumb" aria-label="Breadcrumb">
          <NuxtLink to="/">terrarium</NuxtLink><span class="sep">/</span><NuxtLink to="/t/midden">the midden</NuxtLink><span class="sep">/</span><NuxtLink :to="`/t/midden/${space}`">{{ space }}</NuxtLink><span class="sep">/</span><span class="here">{{ site.title.replaceAll('`', '').toLowerCase() }}</span>
        </nav>

        <p class="sc midden-eyebrow">Dig report</p>
        <h1 class="doctitle midden-report__title"><MiddenTicks :text="site.title" /></h1>
        <p v-if="site.description" class="midden-report__dek"><MiddenTicks :text="site.description" /></p>

        <div v-if="siteArtifacts.length" class="tech midden-report__meta">
          <span>{{ seasonSummary }}</span><span class="midden-report__dot">·</span>
          <span>{{ siteArtifacts.length }} {{ siteArtifacts.length === 1 ? 'find' : 'finds' }}</span><span class="midden-report__dot">·</span>
          <span>assessed {{ assessedSpan }}</span>
        </div>

        <a v-if="findList.length >= 2" :href="`#artifact-${findList[0]!.stem}`" class="tech midden-report__jump">Jump to finds ↓</a>
        <details v-if="findList.length >= 2" ref="findsBox" open class="midden-report__finds">
          <summary class="tech">In this report · {{ findList.length }} finds</summary>
          <ol>
            <li v-for="a in findList" :key="a.stem">
              <a :href="`#artifact-${a.stem}`"><MiddenTicks :text="a.title" /></a>
              <span class="tech midden-report__find-grade">{{ conditionMeta(a.condition).label }}</span>
            </li>
          </ol>
        </details>
      </header>

      <MiddenConditionKey v-if="presentGrades.length" :grades="presentGrades" class="midden-report__key" />

      <div class="midden-report__prose">
        <ContentRenderer :value="glossed?.site ?? site" :components="glossComponents" />
      </div>

      <nav class="tech midden-report__pager" aria-label="Dig reports">
        <NuxtLink v-if="prev" :to="prev.href" rel="prev">← {{ prev.title }}</NuxtLink>
        <NuxtLink :to="`/t/midden/${space}`">all dig reports</NuxtLink>
        <NuxtLink v-if="next" :to="next.href" rel="next">{{ next.title }} →</NuxtLink>
      </nav>
    </article>

    <div v-else class="midden-page">
      <nav class="tech midden-crumb" aria-label="Breadcrumb">
        <NuxtLink to="/">terrarium</NuxtLink><span class="sep">/</span><NuxtLink to="/t/midden">the midden</NuxtLink><span class="sep">/</span><NuxtLink :to="`/t/midden/${space}`">{{ space }}</NuxtLink>
      </nav>
      <div class="midden-not-found">
        <h1 class="doctitle">Not catalogued</h1>
        <p>No site answers to <code>{{ path }}</code> in the {{ space }}. Perhaps it was never dug; perhaps it is simply elsewhere.</p>
        <p><NuxtLink :to="`/t/midden/${space}`">Back to the {{ space }}</NuxtLink></p>
      </div>
    </div>

    <div class="midden-page midden-report__foot"><SiteFooter /></div>
  </main>
</template>

<style scoped>
/* Two columns: the reading column plus the slim sticky condition key in the
   margin the old scroll-gauge occupied. The key's row starts BELOW the masthead
   so it aligns with the first prose, and `position: sticky` keeps it in view
   down the finds. Below 44rem the grid collapses and the key becomes a short
   strip above the prose — it never overlaps the text. */
.midden-report {
  display: grid;
  grid-template-columns: minmax(0, 44rem) 13.5rem;
  grid-template-rows: auto auto auto;
  column-gap: 3.4rem;
  justify-content: center;
  max-width: 64rem;
  padding-top: 2.4rem;
}
.midden-report__head { grid-column: 1; }
.midden-report__key {
  grid-column: 2;
  grid-row: 2;
  align-self: start;
  position: sticky;
  top: 2.2rem;
  margin-top: 2.8rem;
}
.midden-report__prose { grid-column: 1; grid-row: 2; }
.midden-report__pager {
  grid-column: 1;
  grid-row: 3;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.6rem 1.2rem;
  margin-top: 3rem;
  padding-top: 1rem;
  border-top: 1px solid var(--midden-rule);
}

@media (max-width: 44rem) {
  .midden-report { display: block; }
  .midden-report__key {
    position: static;
    margin: 2rem 0 0;
    padding-bottom: 1rem;
    border-bottom: 2px solid var(--midden-rule);
  }
}

.midden-report__title {
  margin: 0.35rem 0 0;
  font-size: clamp(2.4rem, 7vw, 3.2rem);
  line-height: 1.05;
  color: var(--midden-ink);
}

.midden-report__dek {
  margin: 0.7rem 0 0;
  font-family: var(--midden-serif);
  font-style: italic;
  font-size: 1.22rem;
  line-height: 1.45;
  color: var(--midden-muted);
}

.midden-report__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 8px;
  margin: 1rem 0 0;
  padding-bottom: 0.5rem;
  border-bottom: 1px solid var(--midden-rule);
  color: var(--midden-faint);
}
.midden-report__dot { opacity: 0.55; }

/* 24px tap targets (WCAG 2.5.8): padding makes up the height, the negative margin
   takes it back so nothing moves (as the breadcrumb does, theme.css). The jump
   link's margins are the old 0.6rem / 0.2rem less that 0.25rem each. */
.midden-report__jump { display: inline-block; padding: 0.25rem 0; margin: 0.35rem 0 -0.05rem; }
.midden-report__pager a { padding: 0.25rem 0; margin: -0.25rem 0; }
.midden-report__finds { margin: 0.9rem 0 0; color: var(--midden-muted); }
.midden-report__finds summary { cursor: pointer; color: var(--midden-faint); padding: 0.25rem 0; margin: -0.25rem 0; }
.midden-report__finds ol { margin: 0.5rem 0 0; padding-left: 1.4rem; font-family: var(--midden-serif); }
.midden-report__finds li { margin: 0.2rem 0; }
.midden-report__finds a { color: var(--midden-ink); display: inline-block; padding: 0.25rem 0; margin: -0.25rem 0; }
.midden-report__find-grade { margin-left: 0.5rem; color: var(--midden-faint); }

/* The report body is the curator speaking — the serif register; ids, dates and
   provenance inside the finds stay mono (theme.css's two-register split). */
.midden-report__prose {
  margin-top: 0.7rem;
  color: var(--midden-ink);
}
.midden-report__prose :deep(p) {
  font-family: var(--midden-serif);
  font-size: 1.07rem;
  line-height: 1.72;
  margin: 1.25rem 0 0;
}
.midden-report__prose :deep(em) { font-style: italic; }
.midden-report__prose :deep(p:not([class]) > a) { padding-block: 0.25rem; }
.midden-not-found p a { padding-block: 0.25rem; }
.midden-report__prose :deep(code) {
  font-family: var(--midden-mono);
  font-size: 0.88em;
  background: var(--midden-accent-soft);
  padding: 0.05em 0.35em;
  border-radius: 2px;
}

/* Left edge on the prose's: the report grid is 44rem + 3.4rem gap + 13.5rem key. */
.midden-report__foot { width: min(60.9rem, 100% - 3rem); max-width: none; padding: 0 0 5rem; }

.midden-not-found h1 {
  font-size: 2.2rem;
  margin: 0 0 0.6rem;
}
</style>
