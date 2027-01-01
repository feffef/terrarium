<script setup lang="ts">
const props = defineProps<{ text: string; parts?: MiddenGlossPart[] }>()
const shown = computed(() => props.parts ?? middenGlossParts(props.text, new Set()))
</script>

<template>
  <template v-for="(part, i) in shown" :key="i">
    <MiddenTicks v-if="typeof part === 'string'" :text="part" links />
    <MiddenGloss v-else :term="part.key"><MiddenTicks :text="part.text" /></MiddenGloss>
  </template>
</template>
