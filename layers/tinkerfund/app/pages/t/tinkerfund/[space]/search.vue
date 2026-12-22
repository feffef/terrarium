<script setup lang="ts">
// A new query remounts the page, so everything below reads it once.
definePageMeta({ viewTransition: true, key: (route) => route.fullPath })

const route = useRoute()
const q = String([route.query.q].flat()[0] ?? '').trim()
const search = useTinkerfundSearch()
const { space, link } = useTinkerfundSpace()
const found = useAsyncData(`tinkerfund-search-${space}-${q}`, () => search(q))
const [{ clock, cards }, { data: hits, status, error }] = await Promise.all([useTinkerfundCatalog(), found])
const results = computed(() => {
  const byPath = new Map(cards.value.map((c) => [c.path, c]))
  return (hits.value ?? []).flatMap((h) => byPath.get(h.path) ?? [])
})
// A miss offers what an empty Cart does.
const onMiss = computed(() => tinkerfundCartRecommendations(cards.value, []))

// A results page for any typed words is not worth indexing.
useSeoMeta(tinkerfundSeo({ kind: 'private', space, title: q ? `Search: ${q}` : 'Search' }))
</script>

<template>
  <TinkerfundShell>
    <header class="intro">
      <p class="tf-label">Search · {{ q ? tinkerfundCount(results.length, 'Campaign') : 'Campaigns and Inventors' }}</p>
      <h1 class="tf-h1">{{ q ? `Results for “${q}”` : 'Search' }}</h1>
      <TinkerfundShellSearchField class="field" :value="q" :autofocus="!q" />
    </header>

    <ul v-if="results.length" class="grid">
      <li v-for="c in results" :key="c.path"><TinkerfundBrowseCampaignCard :card="c" :clock="clock" /></li>
    </ul>
    <div v-else class="tf-empty paper tf-panel">
      <template v-if="q">
        <p class="tf-label">0 results</p>
        <h2>No Campaign matches “{{ q }}”</h2>
        <p>Try another word, an Inventor’s name, or browse every Campaign.</p>
      </template>
      <template v-else>
        <h2>Search the catalog</h2>
        <p>Type a Campaign or an Inventor’s name. Suggestions appear as you type.</p>
      </template>
      <NuxtLink class="tf-btn" :to="link('/discover')">Discover Campaigns</NuxtLink>
    </div>
    <TinkerfundBrowseRecommendations v-if="q && !results.length" class="on-miss" :title="onMiss.title" :cards="onMiss.cards" :clock="clock" />
    <ContentLoadErrorDialog :status="status" :error="error" />
  </TinkerfundShell>
</template>

<style scoped>
.intro { display: grid; gap: 6px; margin-bottom: 22px; }
.intro > * { margin: 0; }
.field { max-width: 560px; margin-top: 10px; }
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
  gap: 16px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.grid li { display: grid; }
.tf-empty h2 { overflow-wrap: anywhere; }
.on-miss { margin-top: 20px; }
</style>
