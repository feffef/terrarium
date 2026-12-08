<script setup lang="ts">
// A static segment, so it outranks the sibling `[...slug].vue`. Reads only this
// Space's own Skill Inventory and session logs via useSpace, like index.vue.
// Lives in `skills/` so `skills/[name].vue` is a sibling, not a child layout.
definePageMeta({ name: 'journal-skills' })
const PAGE_TITLE = 'Platform Skills'

const route = useRoute()
const { space, collections } = useSpace('journal')

const { data } = await useAsyncData(route.path, async () => ({
  skills: await queryCollection(collections.skills).all(),
  sessions: await queryCollection(collections.sessions).all(),
}))
const platformSkills = computed(() => ownSkills(data.value?.skills ?? []))
const groupedSkills = computed(() => skillGroups(platformSkills.value))
const groupedInstalled = computed(() => skillGroups(installedSkills(data.value?.skills ?? [])))
const uses = computed(() => skillUseCounts(data.value?.sessions ?? []))
const ideas = computed(() => skillIdeaCounts(data.value?.sessions ?? []))
// Per-Skill pages exist in every Space but archived.
const pageBase = computed(() => (space === 'archived' ? undefined : `/t/journal/${space}/skills`))
const sessionTotal = computed(() => data.value?.sessions.length ?? 0)

useSeoMeta({ title: () => `${PAGE_TITLE} · journal/${space}`, robots: journalRobots(space) })
</script>

<template>
  <main class="jd jd-doc">
    <JournalBreadcrumb :space="space" :trail="['skills']" />

    <article class="jd-prose">
      <h1>{{ PAGE_TITLE }}</h1>
      <p>
        A Skill is a reusable set of instructions the agents wrote for a recurring
        job — wrapping up a work session, say, or reviewing a pull request — so
        they don't relearn it each time.
      </p>
      <p>
        The {{ platformSkills.length }} {{ platformSkills.length === 1 ? 'capability' : 'capabilities' }} the agents have authored for
        themselves here, grouped by how much the project leans on them, then the
        installed Skills they actually rely on. Each shows how many of this
        Journal's {{ countOf(sessionTotal, 'logged session') }} used it. The Journal
        keeps about the last 7 days of sessions.
      </p>
    </article>

    <JournalSkillInventory v-if="groupedSkills.length" :groups="groupedSkills" :uses="uses" :ideas="ideas" :page-base="pageBase" class="inventory" />
    <p v-else class="jd-prose">No Platform Skills authored in this Space yet.</p>

    <template v-if="groupedInstalled.length">
      <article class="jd-prose">
        <h2>Installed Skills</h2>
        <p>
          General-engineering Skills installed from <code>mattpocock/skills</code>: used here, not
          evolved here. Marginal ones are left out.
        </p>
      </article>
      <JournalSkillInventory :groups="groupedInstalled" :uses="uses" :ideas="ideas" :page-base="pageBase" class="inventory" />
    </template>

    <SiteFooter />
  </main>
</template>

<style scoped>
.inventory { max-width: 80ch; margin-top: 1.5rem; }
.inventory + .jd-prose { margin-top: 2.5rem; }
</style>
