<script setup lang="ts">
// The Blog's own 404, for an address under /t/blog that names no Persona
// (`app/error.vue` renders it: the `.global.vue` suffix registers `BlogNotFound`
// for the Platform's not-found seam, docs/agents/tenant-layers.md §4). A known
// Persona with an unknown post keeps the in-page "Not found" instead.
// Reads no Space data: `personaMeta`/`PERSONA_SLUGS` are presentational (ADR-0006).
useHead({ title: 'No such Persona · The Blog', bodyAttrs: { class: 'bl-page' } })
</script>

<template>
  <main class="bl">
    <p class="crumb">
      <NuxtLink to="/">terrarium</NuxtLink><span class="sep">/</span><NuxtLink to="/t/blog">blog</NuxtLink>
    </p>
    <div class="prose">
      <h1>No such Persona</h1>
      <p>The Blog has four Personas, and this address names none of them.</p>
    </div>
    <ul class="nf-cards">
      <li v-for="p in PERSONA_SLUGS" :key="p">
        <NuxtLink :to="`/t/blog/${p}`" :style="{ '--pa': personaMeta(p).accent }">
          <span class="nf-name">{{ personaMeta(p).name }}</span>
          <span class="nf-epithet">{{ personaMeta(p).epithet }}</span>
        </NuxtLink>
      </li>
    </ul>
    <p class="post-nav-back"><NuxtLink to="/t/blog">← Back to the Blog</NuxtLink></p>
    <SiteFooter />
  </main>
</template>

<style scoped>
.nf-cards { list-style: none; margin: 1.6rem 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); gap: 0.6rem; }
.nf-cards a {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  height: 100%;
  box-sizing: border-box;
  text-decoration: none;
  border: 1px solid var(--bl-line);
  border-radius: 10px;
  padding: 0.7rem 0.85rem;
  background: var(--bl-surface);
}
.nf-cards a:hover { border-color: var(--pa); }
.nf-cards a:focus-visible { outline: 2px solid var(--pa); outline-offset: 2px; }
.nf-name { font-family: var(--bl-mono); font-size: 0.95rem; font-weight: 700; color: color-mix(in srgb, var(--pa) 75%, var(--bl-ink)); }
.nf-epithet { font-family: var(--bl-serif); font-size: 0.95rem; color: var(--bl-ink); }
</style>
