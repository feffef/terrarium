<script setup lang="ts">
// The Blog Tenant's Persona landing (`/t/blog/<persona>`). A more specific route
// than the Platform's generic catch-all, so it wins for the Space *root*; single
// posts render via the sibling `[...slug].vue`.
//
// Isolation-respecting and presentation-only (ADR-0006): it resolves the Space
// through the SAME shared, unit-tested `resolveSpaceRoute` the catch-all uses
// (via the read-only useSpace composable — no isolation logic duplicated), then
// reads only this (Tenant, Space)'s keyed `pages` collection. Spaces cannot
// leak. `pagesKey` is already this Tenant's own literal `pages` keys;
// `personaMeta`/the components (incl. the shared `BlogFeedItem` feed row,
// also used by the `/t/blog` front door) arrive via Nuxt auto-imports.
const route = useRoute()
const { space, pagesKey } = useSpace('blog')

// The index.md landing sits at the Space root (full body — it renders); the
// feed is every page with a publish instant, newest first, trimmed in SQL to
// the fields the list actually shows.
// `status`/`error` are read alongside `data` so a failed client-side load
// (issue #236) raises the ContentLoadErrorDialog instead of a silent blank —
// a genuine load error is distinct from a legitimately absent landing doc.
const { data, status, error } = await useAsyncData(route.path, async () => {
  const landing = await queryCollection(pagesKey).path('/').first()
  const posts = await queryCollection(pagesKey)
    .where('publishedAt', 'IS NOT NULL')
    .order('publishedAt', 'DESC')
    .select('path', 'title', 'description', 'publishedAt', 'reactsTo', 'tags')
    .all()
  return { landing, posts }
})

const meta = personaMeta(space)

const landing = computed(() => data.value?.landing ?? null)
const posts = computed(() => data.value?.posts ?? [])
// The query keeps only dated posts; the guard tells the type so.
const postsByMonth = computed(() =>
  withBlogMonths(posts.value.filter((p): p is typeof p & { publishedAt: string } => !!p.publishedAt)),
)

// Same 20 + "Show all" cap as the front door.
const feed = useTemplateRef<HTMLElement>('feed')
const { showAllPosts, showAll } = useBlogFeedPlace(feed)

const title = computed(() => landing.value?.title ?? `${meta.name}'s blog`)
const tagline = computed(() => landing.value?.description ?? '')

// The .bl-page body class scopes the blog canvas (full-bleed background +
// accent wash) to blog routes only; the accent on <body> lets that wash tint
// itself per Persona before the page root even renders.
useHead(() => ({
  title: `${title.value} · ${meta.name} · The Blog`,
  bodyAttrs: { class: 'bl-page', style: `--bl-accent: ${meta.accent}` },
}))
useSeoMeta({ description: () => tagline.value })
</script>

<template>
  <main class="bl bl--landing" :style="{ '--bl-accent': meta.accent }">
    <p class="crumb">
      <NuxtLink to="/">terrarium</NuxtLink>
      <span class="sep">/</span><NuxtLink to="/t/blog">blog</NuxtLink><span class="sep">/</span><span class="here">{{ space }}</span>
    </p>

    <div class="landing-grid">
      <header class="masthead">
        <p class="byline"><BlogSprout />{{ meta.name }}</p>
        <h1>{{ title }}</h1>
        <p v-if="tagline" class="tagline">{{ tagline }}</p>
      </header>

      <!-- The intro sits between the masthead and the feed in the DOM, so on
           narrow viewports it stacks slogan → About → posts. On wide viewports
           the grid areas float it into a panel at the top-right. -->
      <aside v-if="landing" class="about" aria-label="About me">
        <p class="about-label">About me</p>
        <div class="prose about-prose">
          <ContentRenderer :value="landing" />
        </div>
      </aside>

      <div ref="feed" class="landing-feed">
        <ul v-if="posts.length" class="feed">
          <template v-for="({ post, month }, i) in postsByMonth" :key="post.path">
            <!-- Hidden with its posts, so "Show all" never leaves an empty heading. -->
            <li v-if="month" v-show="showAllPosts || i < BLOG_POSTS_VISIBLE" class="feed-month">
              <h2>{{ month }}</h2>
            </li>
            <BlogFeedItem
              v-show="showAllPosts || i < BLOG_POSTS_VISIBLE"
              :post="post"
              :link-prefix="space"
              title-tag="h3"
            />
          </template>
        </ul>
        <p v-else class="empty">No posts here yet.</p>
        <button
          v-if="posts.length > BLOG_POSTS_VISIBLE && !showAllPosts"
          type="button"
          class="show-all-posts"
          @click="showAll"
        >
          Show all {{ posts.length }} posts
        </button>
      </div>
    </div>

    <!-- A failed client-side content load must never present as a silent blank
         (issue #236) — raise a modal with a message, technical details, reload. -->
    <ContentLoadErrorDialog :status="status" :error="error" :accent="meta.accent" />

    <BlogNetwork :current="space" />
    <SiteFooter />
  </main>
</template>
