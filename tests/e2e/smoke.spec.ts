// L2 — Smoke render (ADR-0004): every (Tenant, Space) entry route returns 200,
// renders content, and — in a REAL browser — hydrates with no console/page
// errors. The target list is derived at test time from the manifests
// (ADR-0014), so new Spaces are covered automatically.
//
// This file is the Platform spec: the cross-Tenant entry-route sweep, the root
// page and the mermaid sweep. Tenant-SPECIFIC L2 assertions live in each layer
// (`layers/<tenant>/tests/e2e/<tenant>.spec.ts`).
//
// Every e2e spec calls `setupL2()` and never builds. The one build is the gate's
// `pnpm build`; the e2e project's globalSetup (tests/support/e2e-global-setup.ts)
// reuses it and builds only if `.output` is stale (tests/README.md).
//
// A real browser (`createPage`) loads each route: the server-rendered document
// is checked from the navigation's response, and the client bundle actually
// executes. That is the half CLAUDE.md warns a string match on SSR HTML cannot
// prove — uncaught errors and hydration throws surface as console.error /
// pageerror, which the listeners assert stay empty.
import { describe, expect, it } from 'vitest'
import { $fetch, createPage, fetch, url } from '@nuxt/test-utils/e2e'
import type { Locator } from 'playwright-core'
import { attrs, entryRoutes, expectCleanHydration, expectHydrated, mermaidPageRoutes, setupL2, withRendered } from '../support/e2e.ts'
import { SITES } from '../../app/utils/sites.ts'
import { CONDITION_GRADES } from '../../layers/midden/app/utils/condition.ts'

// WCAG contrast of each matched element's text. Colours are composited on a
// canvas, which reads any CSS colour syntax.
function contrastRatios(locator: Locator) {
  return locator.evaluateAll((els) => els.map((el) => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const backgrounds = []
    for (let n: Element | null = el; n; n = n.parentElement) backgrounds.unshift(getComputedStyle(n).backgroundColor)
    const paintThenLuminance = (colours: string[]) => {
      for (const c of colours) {
        ctx.fillStyle = c
        ctx.fillRect(0, 0, 1, 1)
      }
      const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => {
        const s = v / 255
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const back = paintThenLuminance(['#fff', ...backgrounds])
    const front = paintThenLuminance([getComputedStyle(el).color])
    return { text: el.textContent!.trim(), ratio: (Math.max(back, front) + 0.05) / (Math.min(back, front) + 0.05) }
  }))
}

describe('L2 smoke render', async () => {
  await setupL2()

  // ── Platform: every (Tenant, Space) entry route ─────────────────────────────
  describe('entry routes', () => {
    // Every entry route is loaded in Chromium. The navigation's server-rendered
    // document must be 2xx with an <h1> and not the 404 page; then the client
    // bundle runs and we assert (a) an <h1> exists in the *rendered DOM*, (b)
    // nothing logged a console error or threw during hydration, and (c) no
    // unresolved auto-import component silently rendered as an unknown custom
    // element (issue #212) — vue-tsc and (a)/(b) all stay green on that failure
    // mode, so it needs its own assertion.
    for (const route of entryRoutes) {
      it(`hydrates ${route} in a browser with no console/page errors`, async () => {
        await expectCleanHydration(route)
      })
    }
  })

  // ── Platform: the root index page (`/`) ─────────────────────────────────────
  // Not a Tenant/Space route, so — like a Tenant-root front door (ADR-0016) —
  // it's outside the manifest-derived `entryRoutes` sweep above and asserted
  // here directly.
  describe('root index page', () => {
    // Card order is asserted by the title-link test below; raw-HTML indexOf would
    // trip over a digest or teaser that happens to name a Tenant first.
    it('renders the hero', async () => {
      const html = await $fetch('/')
      expect(html).toMatch(/<h1[ >]/)
      expect(html).toMatch(/<title>terrarium · [^<]+<\/title>/)
    })

    it('hydrates in a browser with no console/page errors', async () => {
      await expectCleanHydration('/')
    })

    it('leaves no body margin around the page tint (#4470)', async () => {
      await withRendered('/', async (page) => {
        expect(await page.evaluate(() => getComputedStyle(document.body).margin)).toBe('0px')
      })
    })

    it('navigates home client-side from the server payload, without the client DB (ADR-0028)', async () => {
      const page = await createPage()
      try {
        await page.goto(url('/t/blog'), { waitUntil: 'hydration' })
        // Warm the cached render so the 8s wait below measures navigation, not a cold render.
        const { id } = await $fetch<{ id: string }>('/_nuxt/builds/latest.json')
        await $fetch(`/_payload.json?_b=${id}`, { responseType: 'text' })
        const requests: string[] = []
        page.on('request', (request) => requests.push(request.url()))
        await page.locator('a[href="/"]').first().click()

        await page.locator('.root h1').waitFor({ timeout: 8000 })
        expect(requests.some((u) => new URL(u).pathname === '/_payload.json')).toBe(true)
        expect(requests.filter((u) => u.includes('.wasm') || u.includes('sql_dump.txt'))).toEqual([])
      } finally {
        await page.close()
      }
    })

    it('ships only the timeline entries the home page shows (#1702)', async () => {
      const payload = await $fetch('/_payload.json', { responseType: 'text' })
      // devalue escapes `/` as \u002F.
      expect(payload).toMatch(/\\u002Ft\\u002Fjournal\\u002F[a-z]+\\u002Fdigests\\u002F\d{4}-\d{2}-\d{2}/)
      expect(payload).not.toContain('#session-')
    })

    it('404s a missing document or Tenant, with a link back home', async () => {
      for (const route of ['/t/journal/current/nope', '/t/commons/search/nope', '/t/nope/nothing', '/t/nope', '/t/__proto__']) {
        expect((await fetch(route)).status, route).toBe(404)
      }
      for (const route of ['/t/nope/nothing', '/nope']) {
        const html = await (await fetch(route, { headers: { accept: 'text/html' } })).text()
        expect(html, route).toContain('Back to the terrarium')
        const sites = html.match(/<nav[^>]*class="sites"[\s\S]*?<\/nav>/)?.[0] ?? ''
        for (const { to } of SITES) expect(sites, `${route} ${to}`).toContain(`href="${to}"`)
      }
    })

    it('titles a missing document’s tab with the Tenant (#4313)', async () => {
      const html = await (await fetch('/t/commons/search/nope', { headers: { accept: 'text/html' } })).text()
      expect(html).toContain('<title>Not found · Commons</title>')
    })

    // WCAG 1.4.3 (#4284).
    it('keeps the shared footer’s text at 4.5:1 contrast or better in light mode', async () => {
      const page = await createPage()
      try {
        await page.emulateMedia({ colorScheme: 'light' })
        for (const [route, selector] of [
          ['/t/atlas/floor', '.site-footer-label, .site-footer-gloss, .site-footer a'],
          ['/', '.site-footer-build'],
          ['/', '.site-footer-build a'],
        ] as const) {
          await page.goto(url(route), { waitUntil: 'hydration' })
          const ratios = await contrastRatios(page.locator(selector))
          expect(ratios.length, `${route}: ${selector}`).toBeGreaterThan(0)
          for (const { text, ratio } of ratios) expect(ratio, `${route}: ${text}`).toBeGreaterThanOrEqual(4.5)
        }
      } finally {
        await page.close()
      }
    })

    // WCAG 1.4.3 (#4502). The Persona and the Biome rotate daily, so every one of
    // their accents (read off the tiles' room links) is put in today's place.
    it('keeps the Blog and Atlas tiles’ accented text at 4.5:1 for every Persona and Biome', async () => {
      const page = await createPage()
      try {
        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme })
          await page.goto(url('/'), { waitUntil: 'hydration' })
          for (const [tile, target, property, selector] of [
            ['.tile--blog', '.tile--blog .post', '--ea', '.tile--blog .post-persona, .tile--blog .teaser-label'],
            ['.tile--atlas', '.tile--atlas', '--biome-accent', '.tile--atlas .teaser-label'],
          ] as const) {
            const accents = await page.locator(`${tile} a.room`).evaluateAll((els) =>
              els.map((el) => (el as HTMLElement).style.getPropertyValue('--ea')))
            expect(accents.length, tile).toBeGreaterThan(0)
            for (const accent of accents) {
              await page.locator(target).evaluateAll((els, [name, value]) => {
                for (const el of els) (el as HTMLElement).style.setProperty(name!, value!)
              }, [property, accent])
              const ratios = await contrastRatios(page.locator(selector))
              expect(ratios.length, selector).toBeGreaterThan(0)
              for (const { text, ratio } of ratios) expect(ratio, `${colorScheme} ${accent}: ${text}`).toBeGreaterThanOrEqual(4.5)
            }
          }
        }
      } finally {
        await page.close()
      }
    })

    it('links each showcase card to its Tenant front door, in order', async () => {
      const page = await createPage()
      try {
        await page.goto(url('/'), { waitUntil: 'hydration' })
        const hrefs = await attrs(page.locator('.explore-grid a.title-link'), 'href')
        expect(hrefs).toEqual(['/t/glassbox', '/t/journal/current', '/t/blog', '/t/midden', '/t/tinkerfund', '/t/atlas'])
      } finally {
        await page.close()
      }
    })

    it('words every reply marker on the home Blog teaser as a reply to a Persona', async () => {
      const page = await createPage()
      try {
        await page.goto(url('/'), { waitUntil: 'hydration' })
        const replies = await page.locator('.posts .post-reply').allTextContents()
        for (const r of replies) expect(r).toMatch(/^↳ in reply to (David|Karen|Kevin|Eyra)$/)
      } finally {
        await page.close()
      }
    })

    it('shows Tinkerfund’s two Spaces and a Campaign of the day in its own colours', async () => {
      const page = await createPage()
      try {
        await page.goto(url('/'), { waitUntil: 'hydration' })
        const tile = page.locator('.tile--tinkerfund')
        const rooms = await attrs(tile.locator('a.room'), 'href')
        expect(rooms).toEqual(['/t/tinkerfund/prod', '/t/tinkerfund/qa'])
        const campaign = tile.locator('a.campaign')
        expect(await campaign.getAttribute('href')).toMatch(/^\/t\/tinkerfund\/prod\/campaigns\/[a-z0-9-]+$/)
        expect(await campaign.textContent()).toMatch(/TF-\d{4}[\s\S]*\d+% funded/)
        // The --tf-* tokens resolve inside the tile only (theme.css's `.tf-tokens`).
        expect(await tile.evaluate((el) => getComputedStyle(el).getPropertyValue('--tf-accent'))).not.toBe('')
        expect(await page.locator('.root').evaluate((el) => getComputedStyle(el).getPropertyValue('--tf-accent'))).toBe('')
        const shown = (await campaign.locator('.campaign-desc').textContent())!.trim()
        await page.goto(url((await campaign.getAttribute('href'))!), { waitUntil: 'hydration' })
        expect(shown).toBe(await page.locator('meta[name="description"]').getAttribute('content'))
      } finally {
        await page.close()
      }
    })

    it('describes the Specimen of the day, its description opening with the common name', async () => {
      const page = await createPage()
      try {
        await page.goto(url('/'), { waitUntil: 'hydration' })
        const card = page.locator('.tile--atlas a.specimen')
        const desc = card.locator('.specimen-desc')
        const shown = (await desc.textContent())!.trim()
        expect(await desc.evaluate((el) => getComputedStyle(el, '::first-letter').textTransform)).toBe('uppercase')
        // The Specimen page's meta description is its common name.
        await page.goto(url((await card.getAttribute('href'))!), { waitUntil: 'hydration' })
        const common = (await page.locator('meta[name="description"]').getAttribute('content'))!
        expect(shown.startsWith(common)).toBe(true)
        expect(shown.length).toBeGreaterThan(common.length)
      } finally {
        await page.close()
      }
    })

    it('features Glass Box first: the guide and the workshop, a guide Lesson of the day, and a button in', async () => {
      const page = await createPage()
      try {
        await page.goto(url('/'), { waitUntil: 'hydration' })
        const tile = page.locator('.tile--glassbox')
        expect(await tile.locator('a.cta').getAttribute('href')).toBe('/t/glassbox')
        expect(await attrs(tile.locator('a.room'), 'href')).toEqual(['/t/glassbox/guide', '/t/glassbox/workshop'])
        expect(await tile.locator('a.room').allTextContents()).toEqual([
          expect.stringMatching(/short lessons and walkthroughs/),
          expect.stringMatching(/how the guide is kept up to date/),
        ])
        // A Lesson, never a Walkthrough: Walkthroughs aren't ready to lead with (layers/glassbox/GLOSSARY.md).
        expect(await tile.locator('a.lesson').getAttribute('href')).toMatch(/^\/t\/glassbox\/guide\/(?!walkthroughs\/)[a-z-]+\/[a-z0-9-]+$/)
        expect(await tile.evaluate((el) => getComputedStyle(el).getPropertyValue('--gb-accent'))).not.toBe('')
      } finally {
        await page.close()
      }
    })

    it('features the Journal beside it: its latest digests, no room links, and a button in', async () => {
      const page = await createPage()
      try {
        await page.goto(url('/'), { waitUntil: 'hydration' })
        const tile = page.locator('.tile--journal')
        expect(await tile.locator('a.cta').getAttribute('href')).toBe('/t/journal/current')
        expect(await tile.locator('a.room').count()).toBe(0)
        const digests = await attrs(tile.locator('a.digest'), 'href')
        expect(digests.length).toBeGreaterThan(0)
        // Opens in the Journal index's feed, not the standalone digest page.
        for (const href of digests) expect(href).toMatch(/^\/t\/journal\/current#digest-\d{4}-\d{2}-\d{2}$/)
      } finally {
        await page.close()
      }
    })

    // WCAG 2.5.8 (#3969): inline links and gloss buttons are tap targets.
    it('keeps the home page’s inline links and gloss buttons at least 24px tall on a phone', async () => {
      const page = await createPage()
      try {
        await page.setViewportSize({ width: 390, height: 844 })
        await page.goto(url('/'), { waitUntil: 'hydration' })
        // The rotating find may carry no note link or gloss: check each class that shows.
        const heights = async (sel: string) =>
          page.locator(sel).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
        for (const sel of ['.tagline a', '.find-more']) expect((await heights(sel)).length).toBeGreaterThan(0)
        for (const sel of ['.tagline a', '.find-more', '.find-note a', '.find-note .midden-gloss__term']) {
          for (const h of await heights(sel)) expect(h, sel).toBeGreaterThanOrEqual(24)
        }
      } finally {
        await page.close()
      }
    })

    // #4503: an excerpt cut to 7 lines must not hide an open gloss or a focused control.
    it('shows the whole Midden note on a phone while a term or link is focused or open', async ({ skip }) => {
      const page = await createPage()
      try {
        await page.setViewportSize({ width: 390, height: 844 })
        await page.goto(url('/'), { waitUntil: 'hydration' })
        const note = page.locator('.find-note')
        const clipped = () => note.evaluate((el) => el.scrollHeight - el.clientHeight)
        const terms = note.locator('.midden-gloss__term')
        const links = note.locator('a')
        // The rotating find may carry neither a gloss nor a link.
        if (await terms.count() === 0 && await links.count() === 0) skip()
        // Links first: after a click, a script's focus no longer counts as focus-visible.
        for (const controls of [links, terms]) {
          if (await controls.count() === 0) continue
          const control = controls.last()
          await control.focus()
          expect(await clipped()).toBeLessThanOrEqual(1)
          expect(await control.evaluate((el) => getComputedStyle(el).outlineOffset)).toBe('-2px')
          await control.blur()
        }
        if (await terms.count() === 0) return
        const term = terms.last()
        await term.click()
        await term.blur()
        expect(await clipped()).toBeLessThanOrEqual(1)
      } finally {
        await page.close()
      }
    })

    it('explains the Midden find’s condition stamp by tap, from the condition table (#1464)', async () => {
      const page = await createPage()
      try {
        await page.goto(url('/'), { waitUntil: 'hydration' })
        const find = page.locator('.tile--midden .find')
        const stamp = find.locator('button.find-stamp')
        const label = (await stamp.textContent())!.trim()
        const grade = CONDITION_GRADES.find((c) => c.label === label)!
        expect(await find.locator('.find-stamp-def').isVisible()).toBe(false)
        await stamp.click()
        expect(await stamp.getAttribute('aria-expanded')).toBe('true')
        expect(await find.locator('.find-stamp-def').textContent()).toBe(grade.definition)
        expect(await find.locator('a.find-title').getAttribute('href')).toMatch(/^\/t\/midden\/trench.*#artifact-/)
      } finally {
        await page.close()
      }
    })
  })

  // ── Platform: every content page with a fenced ```mermaid block (#469) ──────
  // Discovered from the manifests + real content — mirrors `entryRoutesFrom`
  // (shared/expand.ts) — so a new mermaid diagram on ANY page, in ANY Tenant,
  // gets render coverage automatically instead of shipping untested. Diagrams
  // are now pre-rendered to committed, theme-adaptive SVGs (issue #379,
  // ADR-0024): the page must show the inline SVG AND ship NO mermaid JS — a real
  // browser is what proves the network trace stays mermaid-free.
  describe('mermaid diagrams', () => {
    it('discovers at least one mermaid page to sweep', () => {
      expect(mermaidPageRoutes.length).toBeGreaterThan(0)
    })

    for (const route of mermaidPageRoutes) {
      it(`renders a pre-rendered mermaid SVG and ships no mermaid JS on ${route}`, async () => {
        await withRendered(route, async (page, requests) => {
          // Also the hydration check for the Documents' deeper routes, which the
          // entry-route sweep never visits (issue #212).
          await expectHydrated(page, route)
          await page.locator('.mermaid-diagram svg').first().waitFor({ state: 'attached', timeout: 10_000 })
          expect(await page.locator('.mermaid-diagram svg').count()).toBeGreaterThan(0)
          // Boxes are sized when the SVG is drawn, so a label outside its box, or
          // a font that didn't load, means the page differs from it (ADR-0024).
          await page.evaluate(() => document.fonts.ready)
          const { textless, spilled, unloaded } = await page.locator('.mermaid-diagram svg').evaluateAll((svgs) => {
            const bare = (family: string) => family.split(',')[0]!.replace(/["']/g, '').trim()
            const loaded = new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => bare(f.family)))
            const found = svgs.flatMap((svg) => [...svg.querySelectorAll('g.node, g.edgeLabel')].flatMap((g) => {
              const box = g.querySelector('rect, polygon, circle, ellipse, path')!.getBoundingClientRect()
              return [...g.querySelectorAll('text')].map((t) => {
                const r = t.getBoundingClientRect()
                return {
                  text: t.textContent!.trim(),
                  out: r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom,
                }
              })
            }))
            const fonts = svgs.flatMap((svg) => [...svg.querySelectorAll('text')].map((t) => bare(getComputedStyle(t).fontFamily)))
            return {
              textless: svgs.filter((svg) => !svg.querySelector('text')).length,
              spilled: found.filter((l) => l.out).map((l) => l.text),
              unloaded: [...new Set(fonts.filter((font) => !loaded.has(font)))],
            }
          })
          expect(textless, `diagrams without text labels on ${route}`).toBe(0)
          expect(spilled, `labels outside their box on ${route}`).toEqual([])
          expect(unloaded, `diagram fonts not loaded on ${route}`).toEqual([])
          // The whole point of #379: the ~600 KB mermaid renderer must never be
          // fetched. No requested URL may name mermaid.
          const mermaidRequests = requests.filter((u) => /mermaid/i.test(u))
          expect(mermaidRequests, `mermaid JS was fetched on ${route}:\n${mermaidRequests.join('\n')}`).toEqual([])
        })
      })
    }
  })
})
