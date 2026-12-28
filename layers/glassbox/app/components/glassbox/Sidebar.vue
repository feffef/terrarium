<script setup lang="ts">
import type { GlassboxPageLink } from '../../utils/subjects'

const props = defineProps<{
  base: string
  path: string
  subjects: ReturnType<typeof glassboxDirectory>
  walkthroughs: GlassboxPageLink[]
}>()
defineEmits<{ close: [] }>()

const currentSubject = computed(() => props.path.split('/')[1])
const { read } = useGlassboxRead()
const countOf = (subject: ReturnType<typeof glassboxDirectory>[number]) =>
  glassboxCountLabel(subject.lessons.filter((lesson) => read.value.includes(lesson.path)).length, subject.lessons.length)
</script>

<template>
  <nav class="sidebar" aria-label="Glass Box">
    <div class="panel-head">
      <span>Subjects</span>
      <button type="button" class="close" aria-label="Close menu" @click="$emit('close')">✕</button>
    </div>

    <section v-if="subjects.length">
      <p class="gb-label">Subjects</p>
      <details v-for="subject in subjects" :key="subject.slug" :open="subject.slug === currentSubject">
        <!-- The link fills the row, so it is the row's one tab stop. -->
        <summary tabindex="-1">
          <NuxtLink :to="`${base}/${subject.slug}`" :aria-current="path === `/${subject.slug}` ? 'page' : undefined">
            <span class="name">{{ subject.name }}</span>
            <span class="count" :class="{ done: countOf(subject).done }" role="img" :aria-label="countOf(subject).title" :title="countOf(subject).title">{{ countOf(subject).text }}</span>
          </NuxtLink>
        </summary>
        <ul>
          <li v-for="lesson in subject.lessons" :key="lesson.path">
            <NuxtLink :to="`${base}${lesson.path}`" :aria-current="lesson.path === path ? 'page' : undefined">{{ lesson.title }}<span v-if="read.includes(lesson.path)" class="tick gb-tick" role="img" aria-label="Read"/></NuxtLink>
          </li>
        </ul>
      </details>
    </section>

    <section v-if="walkthroughs.length">
      <p class="gb-label"><NuxtLink :to="`${base}/walkthroughs`" :aria-current="path === '/walkthroughs' ? 'page' : undefined">Walkthroughs</NuxtLink></p>
      <ul>
        <li v-for="page in walkthroughs" :key="page.path">
          <NuxtLink :to="`${base}${page.path}`" :aria-current="page.path === path ? 'page' : undefined">{{ page.title }}</NuxtLink>
        </li>
      </ul>
    </section>
  </nav>
</template>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  gap: 22px;
  padding: 22px 16px;
  font-size: 14px;
  line-height: 1.35;
}
.panel-head { display: none; }
a { text-decoration: none; }
a:hover { color: var(--gb-accent); }
.gb-label { margin: 0; padding: 0 10px 8px; }
.gb-label a { display: inline-block; padding-block: 5px; margin-block: -5px; color: inherit; }
ul { list-style: none; margin: 0; padding: 0; }
summary {
  display: flex;
  border-radius: 10px;
  cursor: pointer;
  list-style: none;
}
summary::-webkit-details-marker { display: none; }
/* The link fills the whole row, so any click opens the Subject page and its Lessons expand with it. */
summary a {
  display: flex;
  flex: 1;
  justify-content: space-between;
  align-items: center;
  padding: 7px 10px;
  color: inherit;
}
summary a[aria-current='page'] { font-weight: 600; }
summary:hover { background: var(--gb-tint); }
.count { font: 11.5px var(--gb-mono); color: var(--gb-muted); }
details ul {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 2px 0 8px 14px;
  padding-left: 10px;
  border-left: 1px solid var(--gb-line);
}
li a {
  display: block;
  padding: 7px 10px;
  border-radius: 9px;
  font-size: 13.5px;
  color: var(--gb-ink-2);
}
li a[aria-current='page'] { background: var(--gb-solid); color: var(--gb-solid-ink); }
.count.done { color: var(--gb-accent); }
.tick { margin-left: 6px; font-size: 12px; color: var(--gb-accent); }
li a[aria-current='page'] .tick { color: inherit; }

/* Below 1024px the sidebar is a panel the menu button opens (.gb-doc in theme.css). */
@media (max-width: 1023.98px) {
  .sidebar {
    gap: 6px;
    padding: 14px 18px 22px;
    font-size: 16px;
    border-radius: 22px;
    background: var(--gb-bar);
    border: 1px solid var(--gb-pane-edge);
    box-shadow: var(--gb-pane-shadow);
  }
  .panel-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    min-height: 48px;
    font-weight: 600;
  }
  .close {
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: 12px;
    background: var(--gb-solid);
    color: var(--gb-solid-ink);
    font-size: 16px;
    cursor: pointer;
  }
  section > .gb-label { display: none; }
  section + section > .gb-label { display: block; padding-top: 16px; }
  summary { min-height: 44px; border-radius: 0; border-bottom: 1px solid var(--gb-line); font-size: 16px; }
  summary a { padding: 0 4px; }
  li a { min-height: 40px; display: flex; align-items: center; padding: 0 12px; font-size: 15px; }
}
</style>
