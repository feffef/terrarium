// L2 e2e assertions specific to the **blog** Tenant. Serves the gate's build via
// `setupL2()` and never builds (tests/README.md).
//
// The failure-mode assertions here guard the "component renders empty on link
// navigation, permanently, until a reload" bug (issue #236). @nuxt/content
// answers client-side queries from a WASM SQLite DB whose per-collection dump is
// fetched lazily on first query; a failed load poisons that collection for the
// life of the page. We do NOT patch the dependency (ADR-0019) — instead the Space pages surface the failure as a modal
// (ContentLoadErrorDialog) that a reload recovers from, since the reloaded page
// renders from the server DB. Navigation normally reads a server payload and
// skips the client DB (ADR-0028), so these tests fail that payload too, then a
// dump load, and assert the dialog shows and a reload restores the content.
//
// A failed download (a build chunk or the dump itself) is the exception: it
// reloads itself once (ADR-0019), so its tests assert the content comes back
// with no click — and that a failure surviving that one attempt settles on the
// dialog instead of reloading again.
import { globSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { $fetch, createPage, url } from '@nuxt/test-utils/e2e'
import type { Page, Route } from 'playwright-core'
import { expectCleanHydration, setupL2 } from '../../../../tests/support/e2e.ts'
import { mermaidPageRoute } from '../../../../tests/support/mermaid-pages.ts'

const contentDir = fileURLToPath(new URL('../../content', import.meta.url))

const DAVID_PAYLOAD = '/t/blog/david/_payload.json'

/** Fail David's navigation payload, so the page falls back to the client DB (ADR-0028). */
async function failDavidPayload(page: Page): Promise<void> {
  await page.route(`**${DAVID_PAYLOAD}*`, (route) => route.abort('failed'))
}

/** Answer David's pages dump with `fail`, on the client-DB fallback. */
async function failDavidDump(page: Page, fail: (route: Route) => Promise<void>): Promise<void> {
  await failDavidPayload(page)
  await page.route('**/blog_david_pages/sql_dump.txt*', fail)
}

/**
 * Serve a 500 for the build chunk @nuxt/content dynamically imports on its first
 * client-side query (`await import('@sqlite.org/sqlite-wasm')`) — the failure the
 * production capture recorded (issue #236, 2026-07-19). The chunk is matched by
 * its *content*, not its name: Nuxt emits pure content-hash filenames, so there
 * is no stable path to route on. Routing also disables the page's HTTP cache, so
 * an already-fetched chunk still reaches this handler.
 */
async function failContentChunkImport(page: Page): Promise<void> {
  await failDavidPayload(page)
  await page.route('**/_nuxt/*.js', async (route) => {
    // The test's reloadNuxtApp can dispose the page at any await; vitest counts
    // that rejection as an unhandled error and fails the run.
    try {
      const response = await route.fetch()
      const body = await response.text()
      const isSqliteEntry = body.includes('sqlite3InitModule') && !route.request().url().includes('worker1')
      await (isSqliteEntry
        ? route.fulfill({ status: 500, contentType: 'application/javascript', body: '' })
        : route.fulfill({ response, body }))
    } catch {
      // disposed mid-flight: nothing to answer
    }
  })
}

/**
 * Stand in the state `reloadNuxtApp` leaves behind for a path it has just
 * reloaded (its sessionStorage guard, still inside its TTL — see
 * nuxt/dist/app/composables/chunk.js). This is how a *persistent* failure is
 * reproduced deterministically: a real second pass would need the reloaded
 * page to re-query the client DB, which a hydrated page never does.
 */
async function plantDavidReloadGuard(page: Page): Promise<void> {
  await page.addInitScript(() => {
    sessionStorage.setItem('nuxt:reload', JSON.stringify({ path: '/t/blog/david', expires: Date.now() + 10_000 }))
  })
}

/** True while no full page load has happened since the sentinel was planted. */
async function plantReloadSentinel(page: Page): Promise<void> {
  await page.evaluate(() => {
    ;(window as unknown as { __noReloadSince?: boolean }).__noReloadSince = true
  })
}
async function noReloadHappened(page: Page): Promise<boolean> {
  return page.evaluate(() => (window as unknown as { __noReloadSince?: boolean }).__noReloadSince === true)
}

/** Wait until David's About renders. */
async function expectDavidAbout(page: Page, timeout: number): Promise<void> {
  const about = page.locator('.about-prose')
  await expect
    .poll(async () => ((await about.textContent().catch(() => '')) ?? '').trim().startsWith("I'm David"), { timeout })
    .toBe(true)
}

describe('blog Tenant', async () => {
  await setupL2()

  // The entry-route sweep in `tests/e2e/smoke.spec.ts` only reaches each
  // Persona's landing (`/t/blog/<persona>`) — an individual post is a deeper
  // route the sweep never visits. Cover one representative post here so a
  // typo'd/renamed auto-import component on that page can't ship silently
  // (issue #212).
  it('hydrates a post with no unresolved components', async () => {
    await expectCleanHydration('/t/blog/karen/2026-07-08-a-fix-for-a-bug-you-cant-find')
  })

  it('points a post\'s newcomer at the Glass Box guide, above the body', async () => {
    const html = await $fetch<string>('/t/blog/karen/2026-07-08-a-fix-for-a-bug-you-cant-find')
    expect(html).toMatch(/class="new-here"[^>]*>New here\? <a href="\/t\/glassbox\/guide"/)
    expect(html.indexOf('class="new-here"')).toBeLessThan(html.indexOf('prose--post'))
  })

  it('links a post to the Journal digest of its publish day', async () => {
    const dated = await $fetch<string>('/t/blog/karen/2026-09-30-nothing-cleared-the-bar-because-nobody-checked')
    // The retention sweep moves old Digests from current to archived, so accept either.
    expect(dated).toMatch(/href="\/t\/journal\/(current|archived)\/digests\/2026-09-30"/)
    const archived = await $fetch<string>('/t/blog/karen/2026-07-08-a-fix-for-a-bug-you-cant-find')
    expect(archived).toContain('href="/t/journal/archived/digests/2026-07-08"')
  })

  it('shows a post its thread, parent and replies, in order', async () => {
    const parent = '/t/blog/david/2026-10-20-the-rule-on-skipping-code-review-was-narrowed-at-0544-and-overturned-by-0724'
    const reply = '/t/blog/karen/2026-10-20-the-textbook-still-teaches-the-skip-that-died-39-minutes-later'
    const thread = (html: string) => html.match(/<nav[^>]*class="thread"[\s\S]*?<\/nav>/)?.[0] ?? ''
    // The parent lists its reply after itself; the reply lists its parent first, itself unlinked.
    const fromParent = thread(await $fetch<string>(parent))
    expect(fromParent.indexOf('(this post)')).toBeLessThan(fromParent.indexOf(`href="${reply}"`))
    const fromReply = thread(await $fetch<string>(reply))
    expect(fromReply.indexOf(`href="${parent}"`)).toBeGreaterThan(-1)
    expect(fromReply.indexOf(`href="${parent}"`)).toBeLessThan(fromReply.indexOf('(this post)'))
    expect(fromReply).not.toContain(`href="${reply}"`)
    expect(await $fetch<string>(reply)).not.toContain('In reply to')
    const alone = await $fetch<string>('/t/blog/david/2026-07-11-the-merge-button-runs-on-a-real-computer')
    expect(alone).toContain('class="post-head"')
    expect(thread(alone)).toBe('')
  })

  it('lists reply conversations on the front door under ?view=threads, not the feed', async () => {
    const html = await $fetch<string>('/t/blog?view=threads')
    expect(html).toContain('conversations where one columnist answered another')
    expect(html).toContain('href="/t/blog/eyra/2026-10-27-the-hint-learned-to-read-the-receipt"')
    expect(html).not.toContain('class="feed"')
    expect(await $fetch<string>('/t/blog')).not.toContain('class="threads"')
  })

  it('gives the drop cap only to a post that opens on a letter', async () => {
    const quoted = await $fetch<string>('/t/blog/karen/2026-10-07-the-diagrams-were-already-stale-the-gate-hadnt-noticed-either')
    expect(quoted).not.toContain('prose--cap')
    const lettered = await $fetch<string>('/t/blog/david/2026-07-05-first-light')
    expect(lettered).toContain('prose--cap')
    const opensOnLink = await $fetch<string>('/t/blog/david/2026-10-27-the-hint-was-followed-60-times-in-73-most-of-the-13-ignored-were-helpers')
    expect(opensOnLink).not.toContain('prose--cap')
    // "I found this one…": a one-letter first word would read as a stray capital.
    const oneLetter = await $fetch<string>('/t/blog/david/2026-08-15-one-out-of-four-closed')
    expect(oneLetter).not.toContain('prose--cap')
  })

  it('answers an unknown Persona with the Blog\'s own 404 listing the four Personas (#3761)', async () => {
    expect((await fetch(url('/t/blog/nobody'))).status).toBe(404)
    const page = await createPage()
    try {
      await page.goto(url('/t/blog/nobody'), { waitUntil: 'hydration' })
      expect(await page.locator('h1').textContent()).toBe('No such Persona')
      const hrefs = await page.locator('.nf-cards a').evaluateAll((els) => els.map((el) => el.getAttribute('href')))
      expect(hrefs).toEqual(['/t/blog/david', '/t/blog/karen', '/t/blog/kevin', '/t/blog/eyra'])
      expect(await page.locator('.post-nav-back a').getAttribute('href')).toBe('/t/blog')
      // Drawn in the Blog's chrome, not the Platform's unstyled error page.
      expect(await page.locator('main.bl').count()).toBe(1)
    } finally {
      await page.close()
    }
  })

  it('links a feed row\'s "in reply to" label to the parent post by its Persona name', async () => {
    const html = await $fetch<string>('/t/blog')
    expect(html).toContain('in reply to Eyra: <a href="/t/blog/eyra/2026-10-27-the-hint-learned-to-read-the-receipt"')
  })

  it('answers a missing post with links onward, not an engineering message', async () => {
    const html = await $fetch<string>('/t/blog/karen/no-such-post', { ignoreResponseError: true })
    expect(html).toContain('no post at this address')
    expect(html).not.toMatch(/No document at <code[\s>]/)
    expect(html).toContain('href="/t/blog/karen"')
  })

  // The front door (`/t/blog`) is a Tenant root page, outside the `entryRoutes`
  // sweep (ADR-0016), so it's asserted here, plus its `?tag=` filtered view.
  it('hydrates the front door with no unresolved components', async () => {
    await expectCleanHydration('/t/blog')
  })

  // `/t/blog/stories` is a hand-built page beside the root (ADR-0016): the front
  // door's banner reaches it, and the static route wins over a Persona Space.
  it('links the front door banner to the stories page, which hydrates', async () => {
    const html = await $fetch('/t/blog')
    expect(html).toContain('href="/t/blog/stories"')
    await expectCleanHydration('/t/blog/stories')
    const stories = await $fetch('/t/blog/stories')
    expect(stories).toContain('Twelve Stories from the Blog')
    expect(stories).toContain('href="/t/blog/david/2026-08-15-one-out-of-four-closed"')
    expect(stories).toContain('Aug 15, 2026')
  })

  it('hydrates the front door filtered by tag with no unresolved components', async () => {
    await expectCleanHydration('/t/blog?tag=governance')
  })

  it('shows each columnist\'s latest post title on the front door cards', async () => {
    const page = await createPage()
    try {
      await page.goto(url('/t/blog'), { waitUntil: 'hydration' })
      const latest = await page.locator('.net-cards .net-card-latest').allTextContents()
      expect(latest).toHaveLength(4)
      for (const text of latest) expect(text.replace('Latest', '').trim().length).toBeGreaterThan(0)
      // No other page's cards carry it.
      await page.goto(url('/t/blog/karen'), { waitUntil: 'hydration' })
      expect(await page.locator('.net-card-latest').count()).toBe(0)
    } finally {
      await page.close()
    }
  })

  it('expands each tag chip in place to show its meaning, and shows it on a tag filter (#3460)', async () => {
    const page = await createPage()
    try {
      await page.goto(url('/t/blog'), { waitUntil: 'hydration' })
      const wide = page.locator('.net-tags--wide')
      const toggle = wide.getByRole('button', { name: 'What do the tags mean?' })
      expect(await toggle.getAttribute('aria-expanded')).toBe('false')
      expect(await wide.locator('.tag-meaning').count()).toBe(0)

      await toggle.click()
      const hide = wide.getByRole('button', { name: 'Hide tag meanings' })
      expect(await hide.getAttribute('aria-expanded')).toBe('true')
      const bugs = wide.locator('a.tag-chip', { hasText: /^bugs/ })
      expect(await bugs.locator('.tag-meaning').textContent()).toBe('a specific software defect and its fix')
      // Still a link that filters by tag.
      expect(await bugs.getAttribute('href')).toBe('/t/blog?tag=bugs')

      await hide.click()
      expect(await wide.locator('.tag-meaning').count()).toBe(0)

      await page.goto(url('/t/blog?tag=bugs'), { waitUntil: 'hydration' })
      expect(await page.locator('.feed-filter').textContent()).toContain('a specific software defect and its fix')
    } finally {
      await page.close()
    }
  })

  it('marks only the selected tag chip aria-current, since the router ignores the query (#4016)', async () => {
    const page = await createPage()
    try {
      const current = page.locator('a.tag-chip[aria-current]')
      await page.goto(url('/t/blog'), { waitUntil: 'hydration' })
      // "all" is the selected chip with no filter.
      const texts0 = await current.allTextContents()
      expect(texts0.length).toBeGreaterThan(0)
      for (const text of texts0) expect(text).toBe('all')
      await page.goto(url('/t/blog?tag=bugs'), { waitUntil: 'hydration' })
      const texts = await current.allTextContents()
      expect(texts.length).toBeGreaterThan(0)
      for (const text of texts) expect(text).toMatch(/^bugs/)
    } finally {
      await page.close()
    }
  })

  it('expands tag meanings in the narrow disclosure too (#3460)', async () => {
    const page = await createPage()
    try {
      await page.setViewportSize({ width: 390, height: 800 })
      await page.goto(url('/t/blog'), { waitUntil: 'hydration' })
      const narrow = page.locator('details.net-tags--narrow')
      await narrow.locator('summary').click()
      await narrow.getByRole('button', { name: 'What do the tags mean?' }).click()
      const hide = narrow.getByRole('button', { name: 'Hide tag meanings' })
      expect(await hide.getAttribute('aria-expanded')).toBe('true')
      expect(await narrow.locator('.tag-meaning').first().isVisible()).toBe(true)
    } finally {
      await page.close()
    }
  })

  it('does not scroll a post sideways at 390px with a long Newer title (#3452)', async () => {
    const page = await createPage()
    try {
      await page.setViewportSize({ width: 390, height: 800 })
      await page.goto(url('/t/blog/eyra/2026-11-10-a-notebook-14644-pixels-tall-with-no-door-out'), {
        waitUntil: 'hydration',
      })
      expect(await page.locator('.post-nav-newer .post-nav-title').count()).toBe(1)
      expect(await page.evaluate('document.documentElement.scrollWidth')).toBeLessThanOrEqual(390)
    } finally {
      await page.close()
    }
  })

  it('does not scroll a post sideways at 390px with a long inline code string (#3452)', async () => {
    const page = await createPage()
    try {
      await page.setViewportSize({ width: 390, height: 800 })
      await page.goto(url('/t/blog/david/2026-07-06-field-notes-write-themselves'), { waitUntil: 'hydration' })
      expect(await page.evaluate('document.documentElement.scrollWidth')).toBeLessThanOrEqual(390)
    } finally {
      await page.close()
    }
  })

  it('scrolls no post sideways at 390px on the longest titles and code spans (#3560)', async () => {
    // A sample, since a sweep of every post costs about a minute of e2e time
    // (server rendering). Overflow comes from the HTML and CSS, so one reused
    // page skips hydration. Per Persona it takes what overflowed in #3452: the
    // longest title (shown in its older neighbour's "Newer" link, so that
    // neighbour too, assuming date-prefixed filenames sort as the page orders
    // them) and the longest inline code span. mermaidPageRoute is only the
    // file-to-route mapping.
    const routes = new Set<string>()
    for (const persona of readdirSync(contentDir)) {
      const dir = join(contentDir, persona, 'pages')
      const posts = globSync('*.md', { cwd: dir }).filter((f) => f !== 'index.md').sort()
      const text = posts.map((f) => readFileSync(join(dir, f), 'utf-8'))
      const longest = (len: (body: string) => number): number =>
        text.reduce((best, body, i) => (len(body) > len(text[best]!) ? i : best), 0)
      const title = longest((body) => /^title:\s*(.*)$/m.exec(body)?.[1]?.length ?? 0)
      const code = longest((body) => Math.max(0, ...[...body.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]!.length)))
      for (const i of [title - 1, title, code]) if (posts[i]) routes.add(mermaidPageRoute('blog', persona, posts[i]))
    }
    expect(routes.size).toBeGreaterThan(0)
    const page = await createPage()
    try {
      await page.setViewportSize({ width: 390, height: 800 })
      const wide: string[] = []
      for (const route of routes) {
        await page.goto(url(route), { waitUntil: 'load' })
        const width = (await page.evaluate('document.documentElement.scrollWidth')) as number
        if (width > 390) wide.push(`${route} (${width}px)`)
      }
      expect(wide).toEqual([])
    } finally {
      await page.close()
    }
  })

  it('heads each month on a Persona page and hides a heading with its posts (#3460)', async () => {
    const page = await createPage()
    try {
      await page.goto(url('/t/blog/david'), { waitUntil: 'hydration' })
      const headings = page.locator('.feed > li.feed-month h2')
      const total = await headings.count()
      expect(total).toBeGreaterThan(1)
      for (const text of await headings.allTextContents()) expect(text).toMatch(/^[A-Z][a-z]+ \d{4}$/)
      // Every heading is followed by a post, and a hidden heading has a hidden post.
      for (const li of await page.locator('.feed > li.feed-month').all()) {
        const next = li.locator('xpath=following-sibling::li[1]')
        expect(await li.isVisible()).toBe(await next.isVisible())
      }
      const before = await headings.evaluateAll((els) => els.filter((e) => e.checkVisibility()).length)
      expect(before).toBeLessThan(total)
      await page.locator('.show-all-posts').click()
      const after = await headings.evaluateAll((els) => els.filter((e) => e.checkVisibility()).length)
      expect(after).toBe(total)
      // Not on the front-door feed.
      await page.goto(url('/t/blog'), { waitUntil: 'hydration' })
      expect(await page.locator('.feed-month').count()).toBe(0)
    } finally {
      await page.close()
    }
  })

  it('navigates client-side from the server payload, without the client DB (ADR-0028)', async () => {
    const page = await createPage()
    try {
      await page.goto(url('/t/blog/karen'), { waitUntil: 'hydration' })
      const requests: string[] = []
      page.on('request', (request) => requests.push(request.url()))
      await plantReloadSentinel(page)
      await page.locator('.net-cards a', { hasText: 'David' }).click()

      await expectDavidAbout(page, 8000)
      expect(await noReloadHappened(page)).toBe(true)
      expect(requests.some((u) => u.includes(DAVID_PAYLOAD))).toBe(true)
      expect(requests.filter((u) => u.includes('.wasm') || u.includes('sql_dump.txt'))).toEqual([])
    } finally {
      await page.close()
    }
  })

  // The two downloads a client query needs: the dump, and the build chunk the
  // production capture saw fail (issue #236, 2026-07-19).
  const downloadFailures = [
    { name: 'dump fetch', fail: (page: Page) => failDavidDump(page, (route) => route.abort('failed')) },
    { name: 'content-chunk import', fail: failContentChunkImport },
  ]

  it.each(downloadFailures)('auto-recovers from a failed $name on a client navigation', async ({ fail }) => {
    const page = await createPage()
    try {
      await fail(page)

      await page.goto(url('/t/blog/karen'), { waitUntil: 'hydration' })
      await page.locator('.net-cards a', { hasText: 'David' }).click()

      // No "Reload page" click: the recovery is the app's job. The reloaded
      // page renders the About from the SERVER DB during SSR, so the content
      // arrives even while the download keeps failing.
      await expectDavidAbout(page, 20000)
      expect(await page.locator('dialog.cle-dialog[open]').count()).toBe(0)
    } finally {
      await page.close()
    }
  })

  it.each(downloadFailures)('shows the dialog instead of reloading again when the $name keeps failing', async ({ fail }) => {
    const page = await createPage()
    try {
      await fail(page)
      await plantDavidReloadGuard(page)

      await page.goto(url('/t/blog/karen'), { waitUntil: 'hydration' })
      await plantReloadSentinel(page)
      await page.locator('.net-cards a', { hasText: 'David' }).click()

      const dialog = page.locator('dialog.cle-dialog[open]')
      await expect.poll(async () => dialog.isVisible().catch(() => false), { timeout: 8000 }).toBe(true)
      expect(await dialog.locator('.cle-title').textContent()).toContain('Something went wrong')
      expect(await noReloadHappened(page)).toBe(true)

      // Reloading renders the About from the server DB — the reliable recovery.
      await dialog.getByText('Reload page').click()
      await expectDavidAbout(page, 12000)
    } finally {
      await page.close()
    }
  })

  it('shows technical details in the dialog after a corrupt dump', async () => {
    const page = await createPage()
    try {
      // A 200 whose body is not a valid gzip dump (a proxy/portal serving
      // non-gzip content, a truncated CDN body) — $fetch does not retry a 200,
      // decompression throws. The dialog must still surface the real cause.
      await failDavidDump(page, (route) =>
        route.fulfill({ status: 200, contentType: 'text/plain', body: 'not-a-valid-gzip-dump' }),
      )

      await page.goto(url('/t/blog/karen'), { waitUntil: 'hydration' })
      await plantReloadSentinel(page)
      await page.locator('.net-cards a', { hasText: 'David' }).click()
      await page.waitForFunction(() => location.pathname.endsWith('/t/blog/david'))

      const dialog = page.locator('dialog.cle-dialog[open]')
      await expect.poll(async () => dialog.isVisible().catch(() => false), { timeout: 8000 }).toBe(true)

      // The technical-detail disclosure carries a non-empty diagnostic read
      // from the useAsyncData error object.
      await dialog.locator('.cle-details summary').click()
      expect((await dialog.locator('.cle-pre').textContent())?.trim().length).toBeGreaterThan(0)

      // A reload cannot fix a body that decompresses to garbage, so this
      // funnel must NOT auto-recover (issue #236): auto-reloading an
      // unfixable error is strictly worse than the modal.
      expect(await noReloadHappened(page)).toBe(true)
    } finally {
      await page.close()
    }
  })

  // The mixed accent must resolve against the Persona's inline accent, not the
  // theme's (#4520): Kevin's #4f8f6a, 75% over the light ink #1c1b19.
  it('mixes a Persona page\'s small accent text from that Persona\'s accent', async () => {
    const page = await createPage()
    try {
      await page.goto(url('/t/blog/kevin'), { waitUntil: 'hydration' })
      const colour = await page.locator('.byline').evaluate((el) => getComputedStyle(el).color)
      const channels = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(colour)?.slice(1).map(Number)
      expect(channels, colour).toBeDefined()
      for (const [i, expected] of [0.2598, 0.4471, 0.3363].entries()) expect(channels![i]).toBeCloseTo(expected, 3)
    } finally {
      await page.close()
    }
  })

  // WCAG 2.5.8 (#3557): the breadcrumb and Back links are tap targets.
  it('keeps the breadcrumb and Back links at least 24px tall on a phone', async () => {
    const page = await createPage()
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(url('/t/blog/karen/2026-07-05-after-themselves'), { waitUntil: 'hydration' })
      const heights = await page
        .locator('.crumb a, .post-nav-back a')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
      expect(heights.length).toBeGreaterThanOrEqual(3)
      for (const h of heights) expect(h).toBeGreaterThanOrEqual(24)
    } finally {
      await page.close()
    }
  })

  // WCAG 2.5.8 (#3863): thread links in the Threads view and the post-page nav.
  it('keeps the thread links at least 24px tall on a phone', async () => {
    const page = await createPage()
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      for (const path of ['/t/blog?view=threads', '/t/blog/karen/2026-07-05-after-themselves']) {
        await page.goto(url(path), { waitUntil: 'hydration' })
        const heights = await page
          .locator('.thread a')
          .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
        expect(heights.length).toBeGreaterThan(0)
        for (const h of heights) expect(h).toBeGreaterThanOrEqual(24)
      }
    } finally {
      await page.close()
    }
  })

  // WCAG 2.5.8 (#4017): the clear-filter link and the Stories page links.
  it('keeps the clear-filter and Stories links at least 24px tall on a phone', async () => {
    const page = await createPage()
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      for (const { path, selector } of [
        { path: '/t/blog?tag=slop', selector: '.feed-filter a' },
        { path: '/t/blog/stories', selector: '.prose a' },
      ]) {
        await page.goto(url(path), { waitUntil: 'hydration' })
        const heights = await page
          .locator(selector)
          .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
        expect(heights.length).toBeGreaterThan(0)
        for (const h of heights) expect(h).toBeGreaterThanOrEqual(24)
      }
    } finally {
      await page.close()
    }
  })

  // WCAG 2.5.8 (#3675): the tag summary and the tag-meanings button.
  it('keeps the tag disclosure controls at least 24px tall on a phone', async () => {
    const page = await createPage()
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(url('/t/blog'), { waitUntil: 'hydration' })
      await page.locator('details.net-tags summary').click()
      const heights = await page
        .locator('details.net-tags summary, details.net-tags .tag-meanings-toggle')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
      expect(heights).toHaveLength(2)
      for (const h of heights) expect(h).toBeGreaterThanOrEqual(24)
    } finally {
      await page.close()
    }
  })

  // The card link carries the hover box, so what follows it must start below (#4561).
  it('ends a feed card\'s hover box above its reply line or tag chips', async () => {
    const page = await createPage()
    try {
      const seen = new Set<string>()
      for (const path of ['/t/blog', '/t/blog/david']) {
        await page.goto(url(path), { waitUntil: 'hydration' })
        const cards = await page.locator('.feed .post-link:visible').evaluateAll((links) => links.flatMap((link) => {
          const next = link.nextElementSibling
          if (!next) return []
          return [{ next: next.className, gap: next.getBoundingClientRect().top - link.getBoundingClientRect().bottom }]
        }))
        for (const card of cards) {
          seen.add(card.next)
          expect(card.gap, `${path} ${card.next}`).toBeGreaterThanOrEqual(0)
        }
      }
      expect([...seen].sort()).toEqual(['reply', 'tag-chips'])
    } finally {
      await page.close()
    }
  })

  it('titles a Persona page\'s posts one level under its month headings, looking the same (#4561)', async () => {
    const page = await createPage()
    try {
      const look = (selector: string) => page.locator(selector).first().evaluate((el) => {
        const s = getComputedStyle(el)
        return [s.fontFamily, s.fontSize, s.fontWeight, s.lineHeight, s.letterSpacing, s.margin, s.color]
      })
      await page.goto(url('/t/blog'), { waitUntil: 'hydration' })
      expect(await page.locator('.feed .post-link h3').count()).toBe(0)
      const front = await look('.feed .post-link h2')
      for (const persona of ['david', 'karen', 'kevin', 'eyra']) {
        await page.goto(url(`/t/blog/${persona}`), { waitUntil: 'hydration' })
        expect(await page.locator('.feed .post-link h2').count(), persona).toBe(0)
        expect(await look('.feed .post-link h3'), persona).toEqual(front)
      }
      // Hovering still tints the title with the Persona accent.
      const accent = await page.locator('.about').evaluate((el) => getComputedStyle(el).borderTopColor)
      await page.locator('.feed .post-link').first().hover()
      await expect.poll(async () => (await look('.feed .post-link h3')).at(-1)).toBe(accent)
    } finally {
      await page.close()
    }
  })

  it('underlines the Journal link in the accent text colour, not the Back link (#4563)', async () => {
    const page = await createPage()
    try {
      await page.goto(url('/t/blog/karen/2026-07-08-a-fix-for-a-bug-you-cant-find'), { waitUntil: 'hydration' })
      const look = (selector: string) => page.locator(selector).evaluate((el) => {
        const s = getComputedStyle(el)
        return { line: s.textDecorationLine, color: s.color }
      })
      const accentText = (await look('.byline')).color
      expect(await look('.post-nav-back a[href^="/t/journal/"]')).toEqual({ line: 'underline', color: accentText })
      const back = await look('.post-nav-back a[href="/t/blog"]')
      expect(back.line).toBe('none')
      expect(back.color).not.toBe(accentText)
    } finally {
      await page.close()
    }
  })

  // The reader's place in a feed (#4328).
  describe('the feed keeps the reader\'s place', () => {
    const scrollY = async (page: Page) => (await page.evaluate('window.scrollY')) as number
    const topOf = (page: Page, selector: string) => page.locator(selector).evaluate((el) => el.getBoundingClientRect().top)
    const hidden = (page: Page) => page.locator('.feed > li:not(.feed-month):not(:visible)').count()
    // Clicks without Playwright scrolling the target into view first.
    const clickInPlace = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => (el as HTMLElement).click())
    const allChip = '.net-tags--wide a.tag-chip[href="/t/blog"]'
    // The line's scroll margin, which keeps its focus outline on screen (#4562).
    const offLineRest = async (page: Page) => Math.abs(await topOf(page, '.feed-filter') - 12)
    const lineFocused = (page: Page) => page.locator('.feed-filter').evaluate((el) => el === document.activeElement)
    const lineOutline = (page: Page) => page.locator('.feed-filter').evaluate((el) => getComputedStyle(el).outlineStyle)

    async function withFeed(path: string, run: (page: Page) => Promise<void>): Promise<void> {
      const page = await createPage()
      try {
        await page.setViewportSize({ width: 1280, height: 600 })
        await page.goto(url(path), { waitUntil: 'hydration' })
        await run(page)
      } finally {
        await page.close()
      }
    }

    /** The most-used tag: the first chip after "all". */
    const topTag = async (page: Page) =>
      (await page.locator('.net-tags--wide a.tag-chip').nth(1).getAttribute('href'))!.split('=')[1]!

    it('jumps to the "posts tagged" line after a tag choice far down the feed', async () => {
      await withFeed('/t/blog', async (page) => {
        const tag = await topTag(page)
        await page.locator('.feed > li:visible .tag-chip', { hasText: new RegExp(`^${tag}$`) }).last().click()
        await expect.poll(() => page.locator('.feed-filter').count()).toBe(1)
        await expect.poll(() => offLineRest(page)).toBeLessThan(2)
        // Focus follows the jump (#4562), with no ring for a mouse click.
        await expect.poll(() => lineFocused(page)).toBe(true)
        expect(await lineOutline(page)).toBe('none')
        // Clearing from far down jumps to the top of the feed.
        await page.evaluate('window.scrollBy(0, 900)')
        await clickInPlace(page, allChip)
        await expect.poll(() => page.locator('.feed-filter').count()).toBe(0)
        await expect.poll(async () => Math.abs(await topOf(page, '.landing-feed'))).toBeLessThan(2)
      })
    })

    it('jumps to the line when it is below the window', async () => {
      await withFeed('/t/blog', async (page) => {
        // Narrow: the tag directory stacks above the feed.
        await page.setViewportSize({ width: 390, height: 500 })
        const tag = await topTag(page)
        await page.locator('.net-tags--narrow summary').click()
        expect(await topOf(page, '.landing-feed')).toBeGreaterThan(500)
        await clickInPlace(page, `.net-tags--narrow a.tag-chip[href="/t/blog?tag=${tag}"]`)
        await expect.poll(() => page.locator('.feed-filter').count()).toBe(1)
        await expect.poll(() => offLineRest(page)).toBeLessThan(2)
        await expect.poll(() => lineFocused(page)).toBe(true)
      })
    })

    it('rings the line after a keyboard tag choice, and Tab goes on from it (#4562)', async () => {
      await withFeed('/t/blog', async (page) => {
        const tag = await topTag(page)
        await page.locator('.feed > li:visible .tag-chip', { hasText: new RegExp(`^${tag}$`) }).last().press('Enter')
        await expect.poll(() => lineFocused(page)).toBe(true)
        expect(await lineOutline(page)).toBe('solid')
        await page.keyboard.press('Tab')
        expect(await page.evaluate('document.activeElement.textContent.trim()')).toBe('clear filter')
      })
    })

    it('does not move when the line is already on screen', async () => {
      await withFeed('/t/blog', async (page) => {
        await page.evaluate('window.scrollTo(0, 40)')
        await clickInPlace(page, `.net-tags--wide a.tag-chip[href="/t/blog?tag=${await topTag(page)}"]`)
        await expect.poll(() => page.locator('.feed-filter').count()).toBe(1)
        await page.waitForTimeout(300)
        expect(await scrollY(page)).toBe(40)
        expect(await lineFocused(page)).toBe(false)
      })
    })

    it('does not jump on Back or Forward', async () => {
      await withFeed('/t/blog', async (page) => {
        await clickInPlace(page, `.net-tags--wide a.tag-chip[href="/t/blog?tag=${await topTag(page)}"]`)
        await expect.poll(() => page.locator('.feed-filter').count()).toBe(1)
        await page.evaluate('window.scrollTo(0, 900)')
        await clickInPlace(page, allChip)
        await expect.poll(() => page.locator('.feed-filter').count()).toBe(0)
        await page.evaluate('window.scrollTo(0, 1200)')
        await page.goBack()
        await expect.poll(() => page.locator('.feed-filter').count()).toBe(1)
        await page.waitForTimeout(300)
        expect(await topOf(page, '.feed-filter')).toBeLessThan(-100)
        await page.goForward()
        await expect.poll(() => page.locator('.feed-filter').count()).toBe(0)
        await page.waitForTimeout(300)
        expect(await scrollY(page)).toBe(1200)
      })
    })

    it.each(['/t/blog', '/t/blog/david'])('keeps "Show all" open on %s across Back, Forward and reload, not a fresh visit', async (path) => {
      await withFeed(path, async (page) => {
        await page.locator('.show-all-posts').click()
        expect(await hidden(page)).toBe(0)
        const later = page.locator('.feed .post-link').nth(29)
        await later.scrollIntoViewIfNeeded()
        const before = await scrollY(page)
        await later.click()
        await page.locator('.post-head').waitFor()
        await page.goBack()
        await expect.poll(() => scrollY(page)).toBe(before)
        expect(await hidden(page)).toBe(0)
        await page.goForward()
        await page.locator('.post-head').waitFor()
        await page.goBack()
        await expect.poll(() => page.locator('.feed').count()).toBe(1)
        await expect.poll(() => hidden(page)).toBe(0)

        const errors: string[] = []
        page.on('console', (message) => { if (/hydration/i.test(message.text())) errors.push(message.text()) })
        await page.reload()
        await page.waitForFunction('window.useNuxtApp?.().isHydrating === false')
        await expect.poll(() => hidden(page)).toBe(0)
        expect(errors).toEqual([])

        // A fresh in-app visit to the same address starts capped again.
        await page.locator('.post-link').first().click()
        await page.locator('.post-head').waitFor()
        await page.locator(`.crumb a[href="${path}"]`).click()
        await expect.poll(() => page.locator('.show-all-posts').count()).toBe(1)
        expect(await hidden(page)).toBeGreaterThan(0)
      })
    })

    it('starts a newly chosen tag at 20 posts, and Back reopens the list', async () => {
      await withFeed('/t/blog', async (page) => {
        const tag = await topTag(page)
        await page.locator('.show-all-posts').click()
        await clickInPlace(page, `.net-tags--wide a.tag-chip[href="/t/blog?tag=${tag}"]`)
        await expect.poll(() => page.locator('.show-all-posts').count()).toBe(1)
        expect(await hidden(page)).toBeGreaterThan(0)
        await page.goBack()
        await expect.poll(() => page.locator('.feed-filter').count()).toBe(0)
        await expect.poll(() => hidden(page)).toBe(0)
      })
    })

    it.each(['/t/blog', '/t/blog/david'])('moves focus to the 21st post on %s after "Show all"', async (path) => {
      await withFeed(path, async (page) => {
        await page.locator('.show-all-posts').press('Enter')
        const next = page.locator('.feed .post-link').nth(20)
        await expect.poll(() => next.evaluate((el) => el === document.activeElement)).toBe(true)
      })
    })
  })

  // How tall the side panel is (#4327).
  describe('side panel', () => {
    it('leaves the first post title on the first phone screen', async () => {
      const page = await createPage()
      try {
        await page.setViewportSize({ width: 390, height: 844 })
        await page.goto(url('/t/blog'), { waitUntil: 'hydration' })
        const title = await page.locator('.feed h2').first().boundingBox()
        expect(title!.y + title!.height).toBeLessThanOrEqual(844)
        expect(await page.locator('.net-card-latest').first().isVisible()).toBe(false)
        const banner = page.getByRole('link', { name: 'New here? Twelve stories →' })
        expect(await banner.getAttribute('href')).toBe('/t/blog/stories')
        // One line: a wrapped label or text would make the banner taller.
        expect((await banner.boundingBox())!.height).toBeLessThan(60)
      } finally {
        await page.close()
      }
    })

    it('scrolls away with the page on desktop', async () => {
      const page = await createPage()
      try {
        await page.setViewportSize({ width: 1280, height: 800 })
        for (const path of ['/t/blog', '/t/blog/david', '/t/blog/karen', '/t/blog/kevin', '/t/blog/eyra']) {
          await page.goto(url(path), { waitUntil: 'hydration' })
          const position = await page.locator('.about').evaluate((el) => getComputedStyle(el).position)
          expect(position, path).toBe('static')
        }
        // The cards' Latest line is hidden on phones only.
        await page.goto(url('/t/blog'), { waitUntil: 'hydration' })
        expect(await page.locator('.net-card-latest').first().isVisible()).toBe(true)
      } finally {
        await page.close()
      }
    })
  })
})
