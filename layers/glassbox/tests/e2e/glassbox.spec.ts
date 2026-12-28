// The smoke sweep visits /t/glassbox/guide; the Tenant root is ours (ADR-0016).
import { describe, expect, it } from 'vitest'
import { $fetch, fetch } from '@nuxt/test-utils/e2e'
import { expectRedirect, setupL2, withRendered } from '../../../../tests/support/e2e.ts'

describe('glassbox Tenant', async () => {
  await setupL2()

  it('redirects the Tenant root /t/glassbox to its guide Space', () =>
    expectRedirect('/t/glassbox', '/t/glassbox/guide'))

  it('serves a Subject folder URL as a page listing its Lessons with their descriptions', async () => {
    const html = await $fetch<string>('/t/glassbox/guide/nuxt-vue')
    expect(html).toContain('id="gb-nav"')
    expect(html).toMatch(/<h1[^>]*>Nuxt (?:&amp;|&) Vue<\/h1>/)
    expect(html).toContain('href="/t/glassbox/guide/nuxt-vue/layers"')
    expect(html).toMatch(/\d+ Lessons/)
    expect(html).toContain('How Nuxt merges several folders into one app')
  })

  it('titles the Walkthroughs list page, and an unknown path Not found', async () => {
    expect(await $fetch<string>('/t/glassbox/guide/walkthroughs')).toMatch(/<title>Walkthroughs · Glass Box<\/title>/)
    const missing = await fetch('/t/glassbox/guide/nope')
    expect(missing.status).toBe(404)
    expect(await missing.text()).toMatch(/<title>Not found · Glass Box<\/title>/)
  })

  it('names the guide landing by the site alone, and another Space beside it', async () => {
    expect(await $fetch<string>('/t/glassbox/guide')).toMatch(/<title>Glass Box<\/title>/)
    expect(await $fetch<string>('/t/glassbox/drafts')).toMatch(/<title>drafts · Glass Box<\/title>/)
  })

  it("points a Lesson's Subject chip at the Subject page", async () => {
    expect(await $fetch<string>('/t/glassbox/guide/nuxt-vue/layers')).toContain('href="/t/glassbox/guide/nuxt-vue"')
  })

  // The landing is the overview, framed like every page, with the sidebar as its menu.
  it('serves the guide landing as the overview with the sidebar', async () => {
    const html = await $fetch<string>('/t/glassbox/guide')
    expect(html).toContain('id="gb-nav"')
    expect(html).toContain('How a change happens')
  })

  it('explains the sidebar Subject counts on hover', async () => {
    const html = await $fetch<string>('/t/glassbox/guide')
    expect(html).toMatch(/class="count[^"]*"[^>]*aria-label="\d+ lessons?"/)
    expect(html).toMatch(/class="count[^"]*"[^>]*title="\d+ lessons?"/)
  })

  // Reading progress lives in the visitor's browser, applied after mount (GLOSSARY.md, Reading progress).
  it('ticks a Lesson once Where next is scrolled into view and moves its link into Lessons already read', async () => {
    const layers = '/t/glassbox/guide/nuxt-vue/layers'
    const routing = '/t/glassbox/guide/nuxt-vue/file-routing'
    expect(await $fetch<string>(layers)).not.toContain('Lessons already read')
    await withRendered(layers, async (page) => {
      await page.locator('#where-next').scrollIntoViewIfNeeded()
      await page.locator(`#gb-nav a[href="${layers}"] .tick`).waitFor()
      expect(await page.locator('#gb-nav summary:has-text("Nuxt") .count').first().textContent()).toMatch(/^1\/\d+$/)
      expect(await page.locator('.read').count()).toBe(0)
      expect(await page.evaluate("localStorage.getItem('glassbox:read')")).toBe('["/nuxt-vue/layers"]')

      // File routing lists Nuxt layers in Where next; once read, it moves below.
      await page.locator(`#gb-nav a[href="${routing}"]`).click()
      await page.locator('.read').waitFor()
      // Subject, title, then the Lesson's description.
      expect(await page.locator('.read li').allTextContents()).toEqual([expect.stringMatching(/^Nuxt & VueNuxt layers\S.+/)])
      expect(await page.locator('.read li .gb-tick').count()).toBe(1)
      expect(await page.locator(`.gb-next a[href="${layers}"]`).count()).toBe(0)

      await page.locator('.read .reset').click()
      expect(await page.locator('.read').count()).toBe(0)
      expect(await page.locator(`.gb-next a[href="${layers}"]`).count()).toBe(1)
      expect(await page.evaluate("localStorage.getItem('glassbox:read')")).toBeNull()
    })
  })

  it('draws the logo in the header', async () => {
    await withRendered('/t/glassbox/guide', async (page) => {
      expect(await page.evaluate("getComputedStyle(document.querySelector('.gb-brand'), '::before').maskImage")).toContain('url(')
    })
  })

  // The row mark is a CSS pseudo-element no unit test sees: a book for a Glass Box page, → for the Journal.
  // This Lesson's Where next lists both kinds.
  it('ends a Where next row in a book for a Glass Box page and in an arrow for another place', async () => {
    await withRendered('/t/glassbox/guide/agents/cloud-sessions', async (page) => {
      const rows = (await page.evaluate(`[...document.querySelectorAll('.gb-next li')].map((li) => {
        const after = getComputedStyle(li, '::after')
        return { guide: !!li.querySelector('a[href^="/t/glassbox/"]'), content: after.content, mask: after.maskImage }
      })`)) as { guide: boolean, content: string, mask: string }[]
      const guide = rows.filter((row) => row.guide)
      const other = rows.filter((row) => !row.guide)
      expect(guide.length).toBeGreaterThan(0)
      expect(other.length).toBeGreaterThan(0)
      for (const row of guide) expect(row).toMatchObject({ content: '""', mask: expect.stringContaining('url(') })
      for (const row of other) expect(row).toMatchObject({ content: '"→"', mask: 'none' })
    })
  })

  it('ticks an opened Lesson on its Subject page and counts it read', async () => {
    const subject = '/t/glassbox/guide/nuxt-vue'
    const layers = `${subject}/layers`
    await withRendered(layers, async (page) => {
      await page.locator('#where-next').scrollIntoViewIfNeeded()
      await page.locator(`#gb-nav a[href="${layers}"] .tick`).waitFor()
      await page.goto(new URL(subject, page.url()).href)
      await page.locator(`.list a[href="${layers}"] .tick`).waitFor()
      expect(await page.locator('article .count').textContent()).toMatch(/^1 of \d+ read$/)
    })
  })

  it('lists the Walkthroughs under an introduction, plain, and links the sidebar label to it', async () => {
    const html = await $fetch<string>('/t/glassbox/guide/walkthroughs')
    expect(html).toMatch(/<h1[^>]*>Walkthroughs<\/h1>/)
    expect(html).toContain('A walkthrough follows one story across several lessons')
    expect(html).toContain('href="/t/glassbox/guide/walkthroughs/from-file-to-browser"')
    expect(html).toContain('How a Markdown file becomes a page on a visitor')
    expect(html).not.toMatch(/\d+ Lessons|\d+ of \d+ read/)
    expect(html).toMatch(/<a[^>]*href="\/t\/glassbox\/guide\/walkthroughs"[^>]*>Walkthroughs<\/a>/)
  })

  it('makes the skip link the first tab stop, moving focus to the content', async () => {
    await withRendered('/t/glassbox/guide/nuxt-vue/layers', async (page) => {
      await page.keyboard.press('Tab')
      expect(await page.evaluate('document.activeElement?.textContent')).toBe('Skip to lesson')
      await page.keyboard.press('Enter')
      expect(await page.evaluate('document.activeElement?.id')).toBe('gb-content')
    })
    const workshop = await $fetch<string>('/t/glassbox/workshop')
    expect(workshop).not.toContain('Skip to lesson')
    expect(workshop).toMatch(/<a[^>]*href="#update-log"[^>]*>Skip to the update log<\/a>/)
    expect(await $fetch<string>('/t/glassbox/guide/nuxt-vue/layers')).not.toContain('Skip to the update log')
  })

  it('puts no h2 before the h1', async () => {
    for (const route of ['/t/glassbox/guide/nuxt-vue/layers', '/t/glassbox/guide/nuxt-vue', '/t/glassbox/guide/walkthroughs']) {
      const html = await $fetch<string>(route)
      expect(html.indexOf('<h1'), route).toBeGreaterThan(-1)
      const h2 = html.indexOf('<h2')
      expect(h2 === -1 || h2 > html.indexOf('<h1'), route).toBe(true)
    }
  })

  // An excerpt's code can scroll sideways, so keyboard users must be able to focus and name it.
  it('makes an excerpt a focusable region named by its caption', async () => {
    const html = await $fetch<string>('/t/glassbox/guide/verification/merge-gate')
    const pre = html.match(/<pre[^>]*role="region"[^>]*>/)?.[0]
    expect(pre).toContain('tabindex="0"')
    const id = pre?.match(/aria-labelledby="([^"]+)"/)?.[1]
    expect(id).toBeTruthy()
    expect(html).toMatch(new RegExp(`<figcaption[^>]*id="${id}"`))
  })

  // A code fence scrolls sideways on a phone, so a keyboard must be able to reach it (#3942).
  // Only the code scrolls and fades: the box and its focus ring stay whole.
  it.each([
    '/t/glassbox/guide/web-standards/responsive-layout',
    '/t/glassbox/drafts/web-standards/horizontal-overflow',
  ])('lets the keyboard focus and scroll a fading code fence on %s', async (route) => {
    await withRendered(route, async (page) => {
      await page.setViewportSize({ width: 390, height: 800 })
      const fences = page.getByRole('region', { name: /^\w+ code$/ })
      const wide = await fences.evaluateAll((els) => els.findIndex((el) => el.scrollWidth > el.clientWidth))
      expect(wide, 'a fence that overflows at 390px').toBeGreaterThanOrEqual(0)
      const fence = fences.nth(wide)
      expect(await fence.evaluate((el) => getComputedStyle(el).maskImage)).toContain('gradient')
      // Focus by keyboard, so :focus-visible applies.
      await fence.focus()
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => fence.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
      const box = await fence.evaluate((el) => {
        const pre = getComputedStyle(el.parentElement!)
        return { mask: pre.maskImage, ring: pre.outlineStyle }
      })
      expect(box).toEqual({ mask: 'none', ring: 'solid' })
    })
  })

  // The menu button names its action, and the home link is a 24px touch target (#4100).
  it('names the menu button by its state and sizes the home link at 390px', async () => {
    await withRendered('/t/glassbox/guide/web-standards/responsive-layout', async (page) => {
      await page.setViewportSize({ width: 390, height: 800 })
      const menu = page.locator('button.gb-menu')
      await expect.poll(() => menu.getAttribute('aria-label')).toBe('Open menu')
      await menu.click()
      await expect.poll(() => menu.getAttribute('aria-label')).toBe('Close menu')
      await expect.poll(() => menu.getAttribute('aria-expanded')).toBe('true')
      await page.locator('#gb-nav .close').click()
      await expect.poll(() => menu.getAttribute('aria-label')).toBe('Open menu')
      const box = await page.locator('.gb-home').first().boundingBox()
      expect(box?.height).toBeGreaterThanOrEqual(24)
    })
  })

  // The open phone menu covers the page, so the keyboard stays in the menu (#4467).
  it('keeps the page behind the open phone menu inert, one tab stop per Subject row', async () => {
    await withRendered('/t/glassbox/guide/nuxt-vue/layers', async (page) => {
      await page.setViewportSize({ width: 390, height: 800 })
      const menu = page.locator('button.gb-menu')
      const inert = () => page.locator('.gb-main, .gb-skip-link').evaluateAll((els) => els.map((el) => el.hasAttribute('inert')))
      await menu.click()
      await expect.poll(inert).toEqual([true, true])
      // From the close button: each Subject row is one stop, its link.
      await page.locator('#gb-nav .close').focus()
      await page.keyboard.press('Tab')
      expect(await page.evaluate('document.activeElement?.matches("#gb-nav summary a")')).toBe(true)
      await page.keyboard.press('Tab')
      expect(await page.evaluate('document.activeElement?.tagName')).toBe('A')

      // Closing hands focus back to the opener, which sits in the once-inert page.
      await page.keyboard.press('Escape')
      await expect.poll(inert).toEqual([false, false])
      await expect.poll(() => menu.evaluate((el) => el === el.ownerDocument.activeElement)).toBe(true)

      // Widening with the menu open turns the sidebar into a column, so nothing stays inert.
      await menu.click()
      await page.setViewportSize({ width: 1280, height: 800 })
      await expect.poll(inert).toEqual([false, false])
    })
  })

  // A long file path in a run's heading must wrap, not widen the page (#4468).
  // The path is planted, since the live run entries may stop holding one.
  it('does not scroll the workshop sideways on a phone with every run open', async () => {
    await withRendered('/t/glassbox/workshop', async (page) => {
      await page.setViewportSize({ width: 390, height: 800 })
      const overflow = await page.evaluate(`(() => {
        document.querySelectorAll('.runs details').forEach((d) => { d.open = true })
        document.querySelector('.runs .focus').textContent = 'path/'.repeat(40)
        return document.documentElement.scrollWidth - document.documentElement.clientWidth
      })()`)
      expect(overflow).toBe(0)
    })
  })

  // The workshop is a live record of one page: no Subject menu, no edition date, and a link to the guide.
  it('serves the workshop without a sidebar or edition date, linking to the guide', async () => {
    const html = await $fetch<string>('/t/glassbox/workshop')
    expect(html).not.toContain('id="gb-nav"')
    expect(html).not.toContain('Last updated')
    expect(html).toMatch(/<a[^>]*class="gb-brand"[^>]*href="\/t\/glassbox\/guide"|<a[^>]*href="\/t\/glassbox\/guide"[^>]*class="gb-brand"/)
    expect(html).toContain('Browse all lessons in the guide')
    expect(html).toContain('id="lately"')
    expect(html).toContain('class="lately"')
  })

  it('gives each workshop session-log link its own accessible name', async () => {
    const html = await $fetch<string>('/t/glassbox/workshop')
    const names = [...html.matchAll(/aria-label="(session log for [^"]+)"/g)].map((m) => m[1])
    const links = html.match(/>session log<\/a>/g) ?? []
    expect(links.length).toBeGreaterThan(0)
    expect(names.length).toBe(links.length)
    expect(new Set(names).size).toBe(names.length)
  })

  it('keeps the sidebar and edition date on the drafts Space', async () => {
    const html = await $fetch<string>('/t/glassbox/drafts')
    expect(html).toContain('id="gb-nav"')
    expect(html).toContain('Last updated')
  })
})
