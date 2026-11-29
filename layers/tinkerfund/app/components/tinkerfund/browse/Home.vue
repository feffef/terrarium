<script setup lang="ts">
const { clock, cards, categories, promotions } = await useTinkerfundCatalog()
const home = computed(() => tinkerfundHomeSections(cards.value, clock.value.now))
const featuredLeft = computed(() => home.value.featured && tinkerfundTimeLeft(home.value.featured.status, clock.value.countdown))
const deal = computed(() => groupTinkerfundPromotions(promotions.value, clock.value.now).active[0])
const tiles = computed(() =>
  categories.value.map((c) => ({ ...c, count: cards.value.filter((card) => card.category === c.slug).length })),
)
const { link, inventorLink, space, collections } = useTinkerfundSpace()
const { data: inventorList } = await useAsyncData(`tinkerfund-home-inventors-${space}`, () => queryCollection(collections.inventors).select('stem', 'name', 'portrait').all())
const someInventors = computed(() => [...(inventorList.value ?? [])].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 6))
const locale = useTinkerfundLocale()
const money = useTinkerfundMoney()
</script>

<template>
  <div class="home">
    <section v-if="home.featured" class="hero tf-panel" aria-labelledby="tf-featured">
      <div class="fig">
        <span class="tf-label">{{ home.featured.registry }}</span>
        <TinkerfundFigure :svg="home.featured.figure" />
      </div>
      <div class="read">
        <p class="row"><span class="id">{{ home.featured.registry }}</span><TinkerfundStateChips :status="home.featured.status" :promoted="home.featured.promoted" /></p>
        <p class="tf-label">Featured · {{ home.featured.categoryName }} · <NuxtLink :to="inventorLink(home.featured.inventor)">{{ home.featured.inventorName }}</NuxtLink></p>
        <h2 id="tf-featured" class="tf-h1">{{ home.featured.title }}</h2>
        <p class="tag">{{ home.featured.description }}</p>
        <p class="big">{{ home.featured.status.percent }}<small>% funded</small></p>
        <TinkerfundProgressBar :percent="home.featured.status.percent" :segments="25" />
        <dl class="tiles">
          <div><dt>Pledged</dt><dd>{{ money(home.featured.pledged) }}</dd></div>
          <div><dt>Goal</dt><dd>{{ money(home.featured.goal) }}</dd></div>
          <div><dt>Backers</dt><dd>{{ home.featured.backers.toLocaleString(locale) }}</dd></div>
          <div v-if="featuredLeft">
            <dt>{{ featuredLeft.label }}</dt>
            <dd><TinkerfundTime :at="featuredLeft.at" :text="featuredLeft.text" /></dd>
          </div>
        </dl>
        <p class="actions">
          <NuxtLink class="tf-btn primary" :to="link(home.featured.path)">View Campaign</NuxtLink>
          <NuxtLink class="tf-btn" :to="link('/discover')">Discover all</NuxtLink>
        </p>
      </div>
    </section>

    <section v-if="home.endingSoon.length" class="soon" aria-labelledby="tf-ending">
      <div class="head">
        <h2 id="tf-ending">Ending soon</h2>
        <NuxtLink :to="link('/discover?soon=1&sort=ending')" aria-label="See all Ending soon">See all</NuxtLink>
      </div>
      <ul class="scroller">
        <li v-for="c in home.endingSoon" :key="c.path"><TinkerfundBrowseCampaignCard :card="c" :clock="clock" /></li>
      </ul>
    </section>

    <TinkerfundBrowseDealBanner v-if="deal" :promotion="deal" :clock="clock" :more="link('/deals')" />

    <section v-if="tiles.length" aria-labelledby="tf-categories-h">
      <div class="head"><h2 id="tf-categories-h">Browse by category</h2></div>
      <ul class="cats">
        <li v-for="c in tiles" :key="c.slug">
          <NuxtLink class="cat tf-panel" :to="link(`/category/${c.slug}`)">
            <!-- eslint-disable-next-line vue/no-v-html -- schema-checked SVG (app/utils/svg.ts, issue #1363) -->
            <svg viewBox="0 0 24 24" aria-hidden="true" v-html="c.icon" />
            <b>{{ c.name }}</b>
            <span class="blurb">{{ c.blurb }}</span>
            <span class="tf-label">{{ tinkerfundCount(c.count, 'Campaign') }}</span>
          </NuxtLink>
        </li>
      </ul>
    </section>

    <section v-if="someInventors.length" aria-labelledby="tf-inventors">
      <div class="head">
        <h2 id="tf-inventors">Meet the Inventors</h2>
        <NuxtLink :to="link('/inventors')" aria-label="See all Meet the Inventors">See all</NuxtLink>
      </div>
      <ul class="invs">
        <li v-for="i in someInventors" :key="i.stem">
          <NuxtLink :to="inventorLink(i.stem)">
            <!-- eslint-disable-next-line vue/no-v-html -- schema-checked SVG (app/utils/svg.ts, issue #1363) -->
            <svg class="tf-tokens" viewBox="0 0 100 100" aria-hidden="true" v-html="i.portrait" />
            {{ i.name }}
          </NuxtLink>
        </li>
      </ul>
    </section>

    <section v-if="home.popular.length" aria-labelledby="tf-popular">
      <TinkerfundBrowseIndexTable :cards="home.popular" :categories="categories" :clock="clock" :limit="10">
        <h2 id="tf-popular">Popular now</h2>
      </TinkerfundBrowseIndexTable>
    </section>

    <section v-if="home.justLaunched.length" aria-labelledby="tf-launched">
      <div class="head">
        <h2 id="tf-launched">Just launched</h2>
        <NuxtLink :to="link('/discover?state=live&sort=newest')" aria-label="See all Just launched">See all</NuxtLink>
      </div>
      <ul class="grid">
        <li v-for="c in home.justLaunched" :key="c.path"><TinkerfundBrowseCampaignCard :card="c" :clock="clock" /></li>
      </ul>
    </section>

    <section v-if="home.ended.length" aria-labelledby="tf-ended">
      <div class="head">
        <h2 id="tf-ended">Ended</h2>
        <NuxtLink :to="link('/discover?state=ended&sort=ending')" aria-label="See all Ended">See all</NuxtLink>
      </div>
      <ul class="grid">
        <li v-for="c in home.ended" :key="c.path"><TinkerfundBrowseCampaignCard :card="c" :clock="clock" reply /></li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.home { display: grid; grid-template-columns: minmax(0, 1fr); gap: 44px; }
h2 { margin: 0; font: 800 24px/1.1 var(--tf-font); font-stretch: 80%; }
.head { display: flex; gap: 12px; align-items: baseline; justify-content: space-between; margin-bottom: 14px; }
/* Padding makes a 24px tap target; the negative margin keeps the layout. */
.head a, .read .tf-label a { display: inline-block; padding-block: 5px; margin-block: -5px; }
.head a { font: 500 13px/1 var(--tf-mono); }

.hero { display: grid; overflow: hidden; box-shadow: var(--tf-shadow); }
@media (min-width: 860px) { .hero { grid-template-columns: 1.15fr 1fr; } }
.fig { position: relative; padding: 44px 36px 28px; background: var(--tf-paper), var(--tf-surface); border-bottom: var(--tf-hairline); }
@media (min-width: 860px) { .fig { border-bottom: 0; border-right: var(--tf-hairline); } }
.fig .tf-label { position: absolute; left: 12px; top: 10px; }
.fig svg { display: block; width: 100%; max-height: 340px; }
.read { display: grid; gap: 14px; align-content: start; padding: 22px; }
.read > * { margin: 0; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.id { padding: 4px 8px; border-radius: 5px; background: var(--tf-accent); color: var(--tf-accent-ink); font: 600 13px/1 var(--tf-mono); }
.tag { color: var(--tf-muted); }
.big { font: 600 clamp(40px, 5vw, 56px)/1 var(--tf-mono); letter-spacing: -0.04em; font-variant-numeric: tabular-nums; }
.big small { margin-left: 2px; color: var(--tf-muted); font-size: 0.5em; letter-spacing: 0; }
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(104px, 1fr));
  gap: 1px;
  margin: 0;
  overflow: hidden;
  border: var(--tf-hairline);
  border-radius: var(--tf-radius);
  background: var(--tf-line);
}
.tiles div { display: grid; gap: 3px; padding: 10px 12px; background: var(--tf-surface); }
dt { font: 500 10px/1.2 var(--tf-mono); letter-spacing: 0.07em; text-transform: uppercase; color: var(--tf-muted); }
dd { margin: 0; font: 600 16px/1.2 var(--tf-mono); font-variant-numeric: tabular-nums; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; }

ul { margin: 0; padding: 0; list-style: none; }
.invs { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 14px; }
.invs a { display: grid; gap: 6px; justify-items: center; color: var(--tf-ink); text-decoration: none; font: 600 14px/1.2 var(--tf-font); text-align: center; }
.invs svg { width: 64px; height: 64px; border: var(--tf-hairline); border-radius: var(--tf-radius); background: var(--tf-surface); color-scheme: light; }
/* Shrink the whole section, not just `.scroller` below — a full-width `.head`
   over a short card row still read as broken/empty (visitor-loop fix,
   2026-09-27 then 2026-09-28). */
.soon { width: fit-content; max-width: 100%; }
.scroller { display: grid; grid-auto-flow: column; grid-auto-columns: min(300px, 82vw); gap: 16px; width: fit-content; max-width: 100%; overflow-x: auto; padding-bottom: 8px; scroll-snap-type: x mandatory; }
.scroller li, .grid li { display: grid; scroll-snap-align: start; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: 16px; }
.cats { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); gap: 14px; }
.cat {
  display: grid;
  gap: 6px;
  height: 100%;
  box-sizing: border-box;
  padding: 18px;
  color: var(--tf-ink);
  text-decoration: none;
  transition: border-color var(--tf-dur) var(--tf-ease);
}
.cat:hover { border-color: var(--tf-ink); }
.cat svg { width: 28px; height: 28px; fill: none; stroke: var(--tf-accent); stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.cat b { font: 800 22px/1.1 var(--tf-font); font-stretch: 82%; }
.blurb { color: var(--tf-muted); font-size: 14px; }
</style>
