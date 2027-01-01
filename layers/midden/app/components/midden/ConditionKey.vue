<script setup lang="ts">
// The condition key (owner-directed, final merged design): the grade legend left
// the landing and re-homed here, beside the finds whose condition WORDS it
// defines — filtered to the grades actually present in this dig report, read
// from the single-homed table in utils/condition.ts. A static sticky reference,
// NOT the removed scroll-synced stratigraphy gauge: no observers, no scroll
// state. The dig-report page places it (sticky positioning included) via its
// own grid; this component only renders the rows.

const props = defineProps<{ grades: Grade[] }>()

const rows = computed(() => {
  const present = new Set(props.grades)
  return CONDITION_GRADES.filter((c) => present.has(c.grade))
})

// Open for the sticky desktop margin; on a phone it sits above the prose, so it
// starts folded and the story is not pushed a screen down.
const details = ref<HTMLDetailsElement>()
onMounted(() => {
  if (window.matchMedia('(max-width: 44rem)').matches && details.value) details.value.open = false
})
</script>

<template>
  <aside v-if="rows.length" class="midden-key" aria-labelledby="midden-key-head">
    <details ref="details" open class="midden-key__fold">
    <summary id="midden-key-head" class="sc midden-key__head">Condition key</summary>
    <dl class="midden-key__list">
      <div v-for="c in rows" :key="c.grade" class="midden-key__row">
        <dt class="sc midden-key__term">{{ c.label }}</dt>
        <dd class="midden-key__def">{{ c.definition }}</dd>
      </div>
    </dl>
    <p class="tech midden-key__aside">curator-graded, never computed<template v-if="grades.includes('dissolved')"> · A Dissolved find’s remains links may still lead to the full original.</template></p>
    </details>
  </aside>
</template>

<style scoped>
.midden-key {
  border-top: 2px solid var(--midden-rule);
  padding-top: 0.85rem;
}
/* 24px tap target (WCAG 2.5.8): padding plus negative margin, no layout shift;
   same technique as the dig-report page's jump link. */
.midden-key__head {
  cursor: pointer;
  padding: 0.25rem 0;
  margin: -0.25rem 0;
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.14em;
  color: var(--midden-accent);
}
.midden-key__list {
  margin: 0.35rem 0 0;
}
.midden-key__row {
  padding: 0.7rem 0 0;
}
.midden-key__row + .midden-key__row {
  margin-top: 0.7rem;
  border-top: 1px solid var(--midden-line);
}
.midden-key__term {
  margin: 0;
  font-size: 0.74rem;
  font-weight: 600;
  letter-spacing: 0.09em;
  color: var(--midden-ink);
}
.midden-key__def {
  margin: 0.25rem 0 0;
  font-family: var(--midden-serif);
  font-style: italic;
  font-size: 0.84rem;
  line-height: 1.55;
  color: var(--midden-muted);
}
.midden-key__aside {
  margin: 0.95rem 0 0;
  color: var(--midden-faint);
}
</style>
