/** Copies text and says for two seconds how it went, for a label and a live region (#4583). */
export function useJournalCopyStatus() {
  const status = ref<{ key: string, ok: boolean, text: string } | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined

  async function copy(value: string, key = '') {
    let ok = true
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      ok = false // insecure origin or denied permission
    }
    // Emptied first, or a live region stays silent on the same words twice.
    status.value = null
    await nextTick()
    clearTimeout(timer)
    status.value = { key, ok, text: ok ? 'Copied' : "Couldn't copy" }
    timer = setTimeout(() => (status.value = null), 2000)
  }
  onBeforeUnmount(() => clearTimeout(timer))

  return { status, copy }
}
