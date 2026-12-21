<script setup lang="ts">
import { resolveDynamicComponent } from 'vue'
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()
const notFound = computed(() => props.error.statusCode === 404)
// A dead address inside a Tenant (`/t/atlas/nope`) should lead back to that Tenant first.
const route = useRoute()
const slug = route.path.startsWith('/t/') ? route.path.split('/')[2] : undefined
const tenant = SITES.find((s) => s.to.split('/')[2] === slug)
// The not-found seam (docs/agents/tenant-layers.md §4): a Tenant that registers a
// global `<Tenant>NotFound` component draws its own 404. `resolveDynamicComponent`
// hands the name back unchanged, without a warning, when no such component exists.
const pascal = slug?.replace(/(^|-)([a-z0-9])/g, (_match, _sep, letter: string) => letter.toUpperCase())
const resolved = notFound.value && pascal ? resolveDynamicComponent(`${pascal}NotFound`) : null
const TenantNotFound = typeof resolved === 'string' ? null : resolved
useHead({
  title: TenantNotFound ? undefined : `${notFound.value ? 'Page not found' : 'Something went wrong'} · terrarium`,
  bodyAttrs: { style: 'margin: 0' },
})
</script>

<template>
  <component :is="TenantNotFound" v-if="TenantNotFound" />
  <main v-else class="err">
    <p class="code">{{ error.statusCode }}</p>
    <h1>{{ notFound ? 'This page doesn’t exist' : 'Something went wrong' }}</h1>
    <p class="note">
      {{ notFound ? 'Nothing grows at this address — it may have moved, or never existed.' : 'Something broke on our side. Try again in a moment.' }}
    </p>
    <nav v-if="notFound" class="sites" aria-label="Sites">
      <NuxtLink v-for="s in SITES" :key="s.to" :to="s.to">{{ s.name }}<span>{{ s.gloss }}</span></NuxtLink>
    </nav>
    <NuxtLink v-if="notFound && tenant" :to="tenant.to" class="home">← Back to the {{ tenant.name }}</NuxtLink>
    <a href="/" class="home" @click.prevent="clearError({ redirect: '/' })">← Back to the terrarium</a>
  </main>
</template>

<style scoped>
.err {
  --bg: #fbfbfa;
  --ink: #1c1e1c;
  --muted: #5b615b;
  --accent: #356a4c;

  min-height: 100vh;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 0.75rem;
  margin: 0;
  padding: 2rem 1rem;
  background: var(--bg);
  color: var(--ink);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  text-align: center;
}
@media (prefers-color-scheme: dark) {
  .err {
    --bg: #14160f;
    --ink: #e9ebe4;
    --muted: #a1a89b;
    --accent: #6fbf89;
  }
}
.code {
  margin: 0;
  font-size: 0.78rem;
  font-weight: 600;
  letter-spacing: 0.14em;
  color: var(--accent);
}
h1 { margin: 0; font-size: clamp(1.6rem, 5vw, 2.2rem); }
.note { margin: 0; max-width: 30rem; color: var(--muted); line-height: 1.55; }
.sites { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.35rem 1.1rem; margin-top: 0.5rem; }
.sites a { padding-block: 2px; color: var(--accent); font-weight: 600; text-decoration: none; }
.sites a span { margin-left: 0.35rem; font-weight: 400; color: var(--muted); font-size: 0.85rem; }
.sites a:hover { text-decoration: underline; }
.home { margin-top: 0.75rem; padding-block: 2px; color: var(--accent); font-weight: 600; text-decoration: none; }
.home:hover { text-decoration: underline; }
</style>
