<script setup lang="ts">
const { name } = defineProps<{ name: string }>()
const url = computed(() => skillUrl(name, useAppConfig().journal.repoSkills))
</script>

<template>
  <a v-if="url" class="skill-name" :href="url">{{ name }}</a>
  <span v-else>{{ name }}</span>
</template>

<style scoped>
/* WCAG 2.5.8 tap area; the negative margin keeps the layout unchanged (#4174). */
a { color: inherit; text-decoration: underline dotted; text-underline-offset: 2px; display: inline-block; padding-block: 0.35rem; margin-block: -0.35rem; }
a:hover { color: var(--jd-accent); }
</style>
