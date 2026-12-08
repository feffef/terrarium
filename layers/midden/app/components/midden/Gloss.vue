<script setup lang="ts">
// A button, not a hover title, so the gloss works by tap and keyboard (issue #1463).

const props = defineProps<{ term: MiddenGlossKey }>()
const open = ref(false)
const gloss = computed(() => middenGlossFor(props.term))
</script>

<template>
  <span class="midden-gloss"><button
    type="button"
    class="midden-gloss__term"
    :aria-expanded="open"
    @click="open = !open"
  ><slot /></button><span v-show="open" role="note" class="midden-gloss__def"> ({{ gloss }})</span></span>
</template>

<style scoped>
.midden-gloss__term {
  all: unset;
  cursor: help;
  /* WCAG 2.5.8 (#3969): padding grows the tap area; the dotted line is a
     background so it stays at the text, not the padding edge (its 4px offset
     equals padding-block). */
  padding-block: 4px;
  margin-block: -4px;
  background: linear-gradient(90deg, var(--midden-accent) 50%, transparent 0)
    0 calc(100% - 4px) / 2px 1px repeat-x;
}
.midden-gloss__term:focus-visible {
  outline: 2px solid var(--midden-accent);
  outline-offset: 2px;
}
.midden-gloss__term[aria-expanded='true'] { color: var(--midden-accent); }
.midden-gloss__def {
  font-family: var(--midden-serif);
  font-style: italic;
  font-size: 0.95em;
  color: var(--midden-muted);
}
</style>
