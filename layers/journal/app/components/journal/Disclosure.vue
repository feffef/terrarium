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
// `controls` is optional: the digest rows' panel has no id to point
// `aria-controls` at, and `undefined` omits the attribute.
//
// The key handlers take `.self`, so a bubbled Enter from inside the row never
// has its default action cancelled.
const { expanded, controls = undefined } = defineProps<{ expanded: boolean; controls?: string }>()
const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <div
    role="button"
    tabindex="0"
    :aria-expanded="expanded"
    :aria-controls="controls"
    @click="emit('toggle')"
    @keydown.enter.self.prevent="emit('toggle')"
    @keydown.space.self.prevent="emit('toggle')"
  >
    <slot />
  </div>
</template>
