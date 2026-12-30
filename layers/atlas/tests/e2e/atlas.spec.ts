// L2 e2e assertions specific to the **atlas** Tenant. Serves the gate's build via
// `setupL2()` and never builds (tests/README.md).
//
// The entry-route sweep in `tests/e2e/smoke.spec.ts` only reaches each biome's
// Space landing (`/t/atlas/<biome>`) — a Specimen entry (`/t/atlas/<biome>/<slug>`)
// is a deeper route the sweep never visits, and it's exactly where
// `AtlasSpecimenPlate` and its sibling components render (issue #212's origin,
// PR #208). Cover one representative Specimen route here so a typo'd/renamed
// auto-import component on that page can't ship silently.
//
// The Atlas front door (`/t/atlas`) is a Tenant root page, so the platform
// sweep above never reaches it and the Tenant tests it here (ADR-0016), in
// the same `$fetch`-SSR-string style the other Tenant-specific checks use.
import { describe, expect, it } from 'vitest'
import type { Locator } from 'playwright-core'
import { $fetch, createPage, fetch, url } from '@nuxt/test-utils/e2e'
import { expectHydrated, setupL2, withRendered } from '../../../../tests/support/e2e.ts'

// Centres the button, taps it and checks it is still at the same spot.
async function expectStaysPut(button: Locator) {
  await button.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const before = (await button.boundingBox())!
  await button.click()
  const after = (await button.boundingBox())!
  // A whole-pixel scroll can leave half a pixel of layout offset.
  expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(0.5)
}

describe('atlas Tenant', async () => {
  await setupL2()

  it('leaves no body margin around the page tint (#4470)', async () => {
    await withRendered('/t/atlas', async (page) => {
      expect(await page.evaluate(() => getComputedStyle(document.body).margin)).toBe('0px')
    })
  })

  it('shows today under the glass on the front door', async () => {
    await withRendered('/t/atlas', async (page) => {
      const today = await page.locator('.today').textContent()
      expect(today).toMatch(/Day \d+ of the Glass Year/)
      expect(today).toMatch(/Abroad in .+|Nothing is abroad/)
      expect(await page.locator('.today .today-wheel').count()).toBe(1)
      // Every creature abroad is listed with its wing — no "and N more".
      const rows = await page.locator('.today .roster-astir li').allTextContents()
      for (const row of rows) expect(row).toMatch(/The (Canopy|Floor|Pool)$/)
      expect(today).not.toMatch(/and \d+ more/)
      for (const row of await page.locator('.today .today-log li').allTextContents()) expect(row).toMatch(/· The (Canopy|Floor|Pool)$/)
      expect(await page.locator('.today .today-note').textContent()).toMatch(/falls on the \d+(st|nd|rd|th) of \w+\./)
    })
  })

  it('lets the front-door dial be set from season buttons', async () => {
    await withRendered('/t/atlas', async (page) => {
      const buttons = page.locator('.today .season-picks button')
      expect(await buttons.count()).toBe(6)
      // An unpressed season, so its midpoint is never today and `?day=` is always written.
      const label = (await page.locator('.today .season-picks button[aria-pressed="false"]').first().textContent())!
      const other = buttons.filter({ hasText: label })
      await other.click()
      expect(await other.getAttribute('aria-pressed')).toBe('true')
      expect(await page.locator('.today .season-picks button[aria-pressed="true"]').count()).toBe(1)
      expect(await page.locator('.today .roster-season').textContent()).toContain(label.replace(/^the /, ''))
      expect(page.url()).toMatch(/[?&]day=\d+/)
    })
  })

  // #4282: a tap changes the roster's length or the log's, and must not carry the
  // tapped button away.
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    it(`keeps a tapped season button in place at ${viewport.width}px`, async () => {
      await withRendered('/t/atlas', async (page) => {
        await page.setViewportSize(viewport)
        for (const button of await page.locator('.today .season-picks button').all()) await expectStaysPut(button)
      })
    })

    it(`keeps the field-log button in place on collapse at ${viewport.width}px`, async () => {
      await withRendered('/t/atlas/canopy', async (page) => {
        await page.setViewportSize(viewport)
        const toggle = page.locator('.atlas-log-toggle')
        await toggle.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
        const scrolled = await page.evaluate(() => window.scrollY)
        await toggle.click()
        // Expanding leaves the newly revealed rows where the reader is looking.
        expect(await page.evaluate(() => window.scrollY)).toBe(scrolled)
        await expectStaysPut(toggle)
        expect(await toggle.getAttribute('aria-expanded')).toBe('false')
      })
    })
  }

  // #4283
  it('enlarges the rim names on a phone', async () => {
    await withRendered('/t/atlas', async (page) => {
      await page.setViewportSize({ width: 390, height: 844 })
      const label = page.locator('.today .rim-label').first()
      expect(await label.evaluate((el) => getComputedStyle(el).fontSize)).toBe('10px')
    })
  })

  it('lists the three wings as headings on the front door', async () => {
    await withRendered('/t/atlas', async (page) => {
      expect(await page.locator('.directory h2.wing-name').allTextContents())
        .toEqual(['The Canopy', 'The Floor', 'The Pool'])
    })
  })

  it('takes the season dial to the last day on End', async () => {
    await withRendered('/t/atlas', async (page) => {
      const dial = page.locator('.today [role="slider"]')
      await dial.press('End')
      expect(await dial.getAttribute('aria-valuenow')).toBe('364')
    })
  })

  // #4533: real touch input over CDP, so the browser itself decides what scrolls.
  it('lets a finger scroll or pinch over the dial, and turns it on a tap or a sideways drag', async () => {
    const page = await createPage(undefined, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    try {
      await page.goto(url('/t/atlas/canopy/lumina-fabulae'), { waitUntil: 'hydration' })
      const cdp = await page.context().newCDPSession(page)
      const dial = page.locator('[role="slider"]')
      // A point inside the phase ring, below the hub: clear of every rim tick.
      const below = async () => {
        // An earlier swipe's fling may still be scrolling the page.
        let last = -1
        await expect.poll(async () => {
          const was = last
          last = await page.evaluate(() => window.scrollY)
          return last === was
        }, { interval: 200 }).toBe(true)
        await dial.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
        const box = (await dial.boundingBox())!
        return { x: box.x + box.width / 2, y: box.y + box.height * 0.725 }
      }
      // `nudge` first moves the finger sideways, past the dial's slop but not the browser's.
      const swipe = async (dx: number, dy: number, nudge = 0) => {
        const from = await below()
        const scrolled = await page.evaluate(() => window.scrollY)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
        if (nudge) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + nudge, y: from.y }] })
        for (let i = 1; i <= 10; i++) {
          const to = { x: from.x + nudge + (dx * i) / 10, y: from.y + (dy * i) / 10 }
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to] })
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        return scrolled
      }
      const state = async () => ({ day: await dial.getAttribute('aria-valuenow'), url: page.url() })

      await dial.press('End')
      const start = await state()

      const before = await swipe(0, -200)
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before)
      expect(await state()).toEqual(start)

      // A swipe that sets out sideways and then scrolls puts the needle back.
      const beforeBent = await swipe(0, -200, 12)
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(beforeBent)
      expect(await state()).toEqual(start)

      const at = await below()
      await page.touchscreen.tap(at.x, at.y)
      await expect.poll(() => dial.getAttribute('aria-valuenow')).not.toBe(start.day)
      const tapped = await state()
      expect(tapped.url).toContain(`?day=${tapped.day}`)

      const unscrolled = await swipe(100, 0)
      await expect.poll(() => dial.getAttribute('aria-valuenow')).not.toBe(tapped.day)
      expect(page.url()).toContain(`?day=${await dial.getAttribute('aria-valuenow')}`)
      expect(await page.evaluate(() => window.scrollY)).toBe(unscrolled)

      // A second finger's cancel (palm rejection) leaves the first one's drag alone.
      const held = await below()
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [held] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: held.x + 60, y: held.y }] })
      await dial.dispatchEvent('pointercancel', { pointerType: 'touch', isPrimary: false })
      await expect.poll(() => page.locator('.atlas-almanac.is-scrubbing').count()).toBe(1)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })

      const dragged = await state()
      const { x, y } = await below()
      const fingers = (apart: number) => [{ x: x - apart, y, id: 1 }, { x: x + apart, y, id: 2 }]
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(20) })
      for (let apart = 30; apart <= 120; apart += 10) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(apart) })
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await expect.poll(() => page.evaluate(() => window.visualViewport!.scale)).toBeGreaterThan(1)
      expect(await state()).toEqual(dragged)
    } finally {
      await page.close()
    }
  })

  // issue #342: a prose-text check passes on an unclosed
  // `::almanac`/`::phase-note`/`::sighting` block, which still carries its text
  // once MDC degrades it to plain paragraphs — no console error either way. Assert
  // each MDC component's own rendered DOM marker instead, so a silent
  // degrade-to-prose fails the count. Table-driven: mycora-susurrans and
  // lumina-fabulae differ only by route and expected counts. lumina-fabulae
  // weaves ::almanac / ::phase-note / ::sighting into its field note — an
  // unresolved MDC tag, or a hydration mismatch in the phase-note collapse or
  // the ::sighting registration protocol, surfaces as a console error/unknown tag.
  //
  // issue #355: a body MDC block component with a dropped closing `::`
  // degrades silently to plain prose — no hydration/console error, so a
  // clean-hydration check alone can't catch it. Assert the route's
  // structured, content-driven output actually rendered, not just that
  // nothing errored (mycora-susurrans' field note and its relations).
  for (const { route, almanac, phaseNote, sighting } of [
    { route: '/t/atlas/canopy/mycora-susurrans', almanac: 1, phaseNote: 4, sighting: 3 },
    { route: '/t/atlas/canopy/lumina-fabulae', almanac: 1, phaseNote: 3, sighting: 2 },
  ]) {
    const slug = route.split('/').pop()
    it(`renders the ${slug} almanac, phase notes, and sightings structurally`, async () => {
      await withRendered(route, async (page) => {
        await expectHydrated(page, route)
        expect(await page.locator('.entry-almanac').count()).toBe(almanac)
        expect(await page.locator('.atlas-phase-note').count()).toBe(phaseNote)
        expect(await page.locator('.atlas-sighting').count()).toBe(sighting)
        // Section titles are real headings, so a screen reader can list them.
        const h2s = await page.locator('h2.atlas-eyebrow').allTextContents()
        expect(h2s.some((t) => t.startsWith('Relations'))).toBe(true)
        expect(h2s).toContain('Recent sightings')
        if (route === '/t/atlas/canopy/mycora-susurrans') {
          const fieldnote = await page.locator('.atlas-fieldnote').textContent()
          expect(fieldnote).toContain('a company of pale sage caps standing shoulder to shoulder')
          const relations = await page.locator('.atlas-relations').textContent()
          expect(relations).toContain('Umbra vacans')
          expect(relations).toContain('Lumina fabulae')
          expect(relations).toContain('Folium mendax')
        }
      })
    })
  }

  // 200 + stable front-door content: the cover title and all three wing names
  // (biomes.ts's `name` fields), so a broken front door or a wing dropped from
  // the directory both fail loudly.
  it('renders the Atlas front door', async () => {
    const html = await $fetch('/t/atlas')
    expect(html).toContain('The Atlas')
    expect(html).toContain('of the Terrarium')
    expect(html).toContain('The Canopy')
    expect(html).toContain('The Floor')
    expect(html).toContain('The Pool')
    expect(html).not.toContain('Choose a wing, and go quietly.')
    expect(html).toContain('Start with a wing.')
    expect(html).not.toContain('/t/atlas/plates')
    expect(html).not.toContain('/t/atlas/random')
  })

  // #4296: browser Back returns a page to the season it was left on.
  for (const [route, link, arrived] of [
    ['/t/atlas', '.directory a[href="/t/atlas/canopy"]', '.almanac-section'],
    ['/t/atlas/canopy', '.atlas-crumb a[href="/t/atlas"]', '.today'],
    ['/t/atlas/canopy/lumina-fabulae', '.atlas-crumb a[href="/t/atlas/canopy"]', '.almanac-section'],
  ] as const) {
    it(`keeps the season on ${route} after browser Back`, async () => {
      await withRendered(route, async (page) => {
        const dial = page.locator('[role="slider"]')
        await dial.press('PageUp')
        const day = await dial.getAttribute('aria-valuenow')
        await page.locator(link).click()
        await page.locator(arrived).waitFor()
        await page.goBack()
        await page.locator(arrived).waitFor({ state: 'detached' })
        expect(await dial.getAttribute('aria-valuenow')).toBe(day)
        expect(page.url()).toContain(`?day=${day}`)
      })
    })
  }

  // #4295: on a phone the relation label sits above the name and note.
  for (const [width, columns] of [[390, 1], [1280, 2]] as const) {
    it(`lays a relation row in ${columns} column(s) at ${width}px`, async () => {
      await withRendered('/t/atlas/canopy/mycora-susurrans', async (page) => {
        await page.setViewportSize({ width, height: 844 })
        const row = page.locator('.atlas-relations li').first()
        const template = await row.evaluate((el) => getComputedStyle(el).gridTemplateColumns)
        expect(template.split(' ')).toHaveLength(columns)
      })
    })
  }

  // No Specimen lacks relations or sightings today, so the test adds the messages itself.
  it('styles the empty relations and field-log messages', async () => {
    await withRendered('/t/atlas/canopy/mycora-susurrans', async (page) => {
      for (const list of ['atlas-relations', 'atlas-log']) {
        const style = await page.locator('.atlas-relations').first().evaluate((el, cls) => {
          const p = el.parentElement!.appendChild(document.createElement('p'))
          p.className = `${cls} empty`
          return getComputedStyle(p).fontStyle
        }, list)
        expect(style).toBe('italic')
      }
    })
  })

  // Each Biome landing carries its hand-written food-web caption (landing
  // frontmatter `foodWebCaption`) and the key under the catalogue.
  for (const [biome, caption] of [
    ['canopy', 'The weaver keeps the top of the web'],
    ['floor', 'The grey lattice keeps the gate'],
    ['pool', 'The pool keeps no apex'],
  ]) {
    it(`captions the ${biome} food web and keys its catalogue`, async () => {
      const html = await $fetch(`/t/atlas/${biome}`)
      expect(html).toContain('class="foodweb-caption"')
      expect(html).toContain(caption)
      expect(html).toContain('The dots before each name are its colour signature')
      expect(html).toMatch(/<h2 class="atlas-eyebrow"/)
    })
  }

  // Both dead-address shapes answer 404 in the guide's own voice: a known Biome
  // with no such specimen (the entry page) and an unknown Biome (the Platform's
  // error page rendering `AtlasNotFound`, docs/agents/tenant-layers.md §4). The
  // plate is asserted in the rendered DOM, not the SSR string, and the smudge's
  // computed fill proves the tint: the Canopy's leaf (theme.css, light) for a
  // known Biome, plain ink for an unknown one — never the neutral `:root` accent.
  for (const [route, smudge] of [
    ['/t/atlas/canopy/nope', 'rgb(63, 107, 62)'],
    ['/t/atlas/nope', 'rgb(42, 37, 29)'],
    ['/t/atlas/nope/x', 'rgb(42, 37, 29)'],
  ] as const) {
    it(`404s ${route} with the empty-jar plate`, async () => {
      expect((await fetch(route)).status).toBe(404)
      const page = await createPage()
      try {
        await page.goto(url(route), { waitUntil: 'hydration' })
        expect(await page.locator('h1').textContent()).toBe('Not catalogued')
        expect(await page.locator('.atlas-plate svg').count()).toBe(1)
        expect(await page.locator('.atlas-plate .plate-caption').textContent()).toContain('Locus ignotus')
        expect(await page.locator('.atlas-plate .smudge').evaluate((el) => getComputedStyle(el).fill)).toBe(smudge)
      } finally {
        await page.close()
      }
    })
  }

  // The 404 document itself logs a console error, which `withRendered` rejects,
  // so this drives the page directly like the 404 test above.
  for (const [route, suggested] of [
    ['/t/atlas/canopy/lantern-moth', true],
    ['/t/atlas/pool/snail', true],
    ['/t/atlas/canopy/nope', false],
  ] as const) {
    it(`${suggested ? 'suggests' : 'does not suggest'} a Specimen on the ${route} 404`, async () => {
      const page = await createPage()
      try {
        await page.goto(url(route), { waitUntil: 'hydration' })
        const line = page.locator('.not-found p', { hasText: 'Did you mean' })
        expect(await line.count()).toBe(suggested ? 1 : 0)
        if (suggested) {
          const [binomial, common, href] = route.endsWith('snail')
            ? ['Vitrea placida', 'the glass snail', '/t/atlas/pool/vitrea-placida']
            : ['Lumina fabulae', 'the lantern moth', '/t/atlas/canopy/lumina-fabulae']
          expect(await line.textContent()).toContain(`Did you mean ${binomial}, ${common}?`)
          expect(await line.locator('em a').getAttribute('href')).toBe(href)
        }
      } finally {
        await page.close()
      }
    })
  }

  // #3655: the marker is set after mount from the visitor's clock, so fix the
  // clock before navigating, wait for hydration (the marker appears after
  // mount) and read each band's note against its cell.
  for (const hour of [3, 14]) {
    it(`marks hour ${hour} on each Biome rhythm band`, async () => {
      const page = await createPage()
      try {
        await page.clock.setFixedTime(new Date(2026, 5, 15, hour, 30))
        await page.goto(url('/t/atlas/canopy'), { waitUntil: 'hydration' })
        const tracks = page.locator('.atlas-rhythm .track')
        expect(await tracks.count()).toBeGreaterThan(0)
        for (const track of await tracks.all()) {
          const cells = track.locator('i')
          expect(await cells.count()).toBe(24)
          expect(await track.locator('i.now').count()).toBe(1)
          const classes = ((await cells.nth(hour).getAttribute('class')) ?? '').split(' ')
          expect(classes).toContain('now')
          expect(await track.getAttribute('aria-label')).toMatch(classes.includes('on') ? /; abroad now$/ : /; resting now$/)
        }
      } finally {
        await page.close()
      }
    })
  }

  // #4020: one hand-picked creature per wing, decorative inside the card's one link.
  it('draws one creature on each wing\'s directory card', async () => {
    await withRendered('/t/atlas', async (page) => {
      const drawings = new Set<string>()
      for (const wing of ['canopy', 'floor', 'pool']) {
        const art = page.locator(`.directory a[href="/t/atlas/${wing}"] > svg.wing-art`)
        expect(await art.count()).toBe(1)
        expect(await art.getAttribute('aria-hidden')).toBe('true')
        expect(await art.locator('path').count()).toBeGreaterThan(0)
        drawings.add(await art.innerHTML())
      }
      expect(drawings.size).toBe(3)
    })
  })

  it('names each wing\'s creatures on its directory card', async () => {
    await withRendered('/t/atlas', async (page) => {
      for (const wing of ['canopy', 'floor', 'pool']) {
        const card = page.locator(`.directory a[href="/t/atlas/${wing}"]`)
        const count = Number.parseInt((await card.locator('.wing-count').textContent()) ?? '', 10)
        const names = (await card.locator('.wing-names').textContent())?.split(' · ') ?? []
        expect(names).toHaveLength(count)
        expect(names.every((n) => n.trim() && !n.includes('catalogued'))).toBe(true)
        expect(await card.locator('.wing-names a').count()).toBe(0)
      }
    })
  })
})
