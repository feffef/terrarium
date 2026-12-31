// The reader's place in a Blog feed, for the front door and Persona pages (#4328).
import type { Ref } from 'vue'

export const BLOG_POSTS_VISIBLE = 20

/** `feed` wraps the post list and, on the front door, the "posts tagged" line. */
export function useBlogFeedPlace(feed: Readonly<Ref<HTMLElement | null>>) {
  const route = useRoute()
  const showAllPosts = ref(false)

  // Kept per history entry: Back, Forward and reload find the mark, a fresh
  // visit has none. Returns whether the entry is new.
  function enterHistoryEntry(): boolean {
    const kept: boolean | undefined = history.state?.blogShowAll
    showAllPosts.value = kept ?? false
    if (kept === undefined) keep()
    return kept === undefined
  }
  function keep() {
    history.replaceState({ ...history.state, blogShowAll: showAllPosts.value }, '')
  }

  // Not in setup: the server can't know the mark, so hydration would mismatch.
  onMounted(enterHistoryEntry)

  // A query change keeps this page mounted and the scroll position, so a newly
  // chosen tag can look like it did nothing.
  watch([() => route.fullPath, () => route.query.tag], async ([, tag], [, oldTag]) => {
    if (!enterHistoryEntry() || tag === oldTag) return
    await nextTick()
    const top = feed.value?.getBoundingClientRect().top
    if (top === undefined || (top >= 0 && top < window.innerHeight)) return
    // Focus follows the jump, or the next Tab would jump back (#4562).
    const line = feed.value?.querySelector<HTMLElement>('.feed-filter')
    ;(line ?? feed.value)?.scrollIntoView()
    line?.focus({ preventScroll: true })
  }, { flush: 'post' })

  // The button vanishes on click; keep keyboard focus on the first new post.
  async function showAll() {
    showAllPosts.value = true
    keep()
    await nextTick()
    feed.value?.querySelectorAll<HTMLElement>('.post-link')[BLOG_POSTS_VISIBLE]?.focus()
  }

  return { showAllPosts, showAll }
}
