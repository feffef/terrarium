<script setup lang="ts">
// The "clickable row toggles a hidden panel" a11y wiring of the digest rows
// (Space landing, `[space]/index.vue`): `role="button"` + `tabindex` +
// `aria-expanded` + click/enter/space. Not for a row that holds links, whose
// content a button would hide (`SessionCard.vue`). This component owns ONLY
// that interaction contract; it renders no visual content of its own.
//
// Callers keep their own markup (via the default slot), their own class for
// styling (via Vue's attribute fallthrough onto this component's single root
// element — the class ends up on the SAME div the a11y attributes are on),
// and their own scoped CSS: per Vue's scoped-style rules, a child component's
// ROOT node is affected by both its own scoped styles and its parent's, so
// `class="drow"` here still resolves against the caller's `<style scoped>`
// (Vue docs, "Scoped CSS → child component root nodes").
//
// The key handlers take `.self`, so a bubbled Enter from inside the row never
// has its default action cancelled.
const { expanded } = defineProps<{ expanded: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <div
    role="button"
    tabindex="0"
    :aria-expanded="expanded"
    @click="emit('toggle')"
    @keydown.enter.self.prevent="emit('toggle')"
    @keydown.space.self.prevent="emit('toggle')"
  >
    <slot />
  </div>
</template>
