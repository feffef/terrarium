<script setup lang="ts">
// Tenant-root route (ADR-0016): commons has no front door of its own, so its root
// sends visitors to its main Space. The query rides along so `?q=` fills the box.
const route = useRoute()
await navigateTo({ path: '/t/commons/search', query: route.query })
</script>

<template>
  <div />
</template>
