<script setup lang="ts">
defineProps<{ svg: string; caption?: string }>()
</script>

<template>
  <svg viewBox="0 0 400 300" :role="caption ? 'img' : undefined" :aria-label="caption" :aria-hidden="caption ? undefined : 'true'">
    <!-- The title gives text-extraction readers one name; the drawing's own <text> lines stay hidden. -->
    <title v-if="caption">{{ caption }}</title>
    <!-- eslint-disable-next-line vue/no-v-html -- schema-checked SVG (app/utils/svg.ts, issue #1363) -->
    <g aria-hidden="true" v-html="svg" />
  </svg>
</template>
