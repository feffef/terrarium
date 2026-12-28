/** The sidebar's phone menu, shared by every Glass Box page that carries it. Closing returns focus to the opener so keyboard users keep their place; the template needs ref="menuButton", the sidebar id="gb-nav" and :inert="menuOpen" on what the open menu covers. */
export function useGlassboxMenu() {
  const route = useRoute()
  const menuOpen = ref(false)
  const menuButton = useTemplateRef<HTMLButtonElement>('menuButton')
  watch(() => route.path, () => { menuOpen.value = false })

  async function openMenu() {
    menuOpen.value = true
    await nextTick()
    document.querySelector<HTMLElement>('#gb-nav .close')?.focus()
  }
  async function closeMenu() {
    if (!menuOpen.value) return
    menuOpen.value = false
    // The opener takes no focus until the page stops being inert.
    await nextTick()
    menuButton.value?.focus()
  }
  // From 1024px (theme.css) the sidebar is a column, so a menu left open must not keep the page inert.
  const closeWhenWide = (query: MediaQueryListEvent) => { if (query.matches) menuOpen.value = false }
  let wide: MediaQueryList | undefined
  onMounted(() => {
    wide = window.matchMedia('(min-width: 1024px)')
    wide.addEventListener('change', closeWhenWide)
  })
  onBeforeUnmount(() => wide?.removeEventListener('change', closeWhenWide))
  return { menuOpen, openMenu, closeMenu }
}
