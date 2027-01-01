// L2 e2e assertions specific to the **midden** Tenant. Serves the gate's build
// via `setupL2()` and never builds (tests/README.md).
//
// Content covers the real `trench` Space (16 catalogued Sites, 47 Artifacts), the
// `stores` Space (11 Artifacts held off display, no Sites — GLOSSARY.md's "The
// Stores"), plus the Tenant-root `/t/midden` foreword page (issue #515). Assertions
// here target ROUTES, not files on disk — mirroring
// `layers/atlas/tests/e2e/atlas.spec.ts`'s shape: every assertion below is
// self-contained via `$fetch` or its own page.
import { describe, expect, it } from 'vitest'
import { $fetch, createPage, fetch, url } from '@nuxt/test-utils/e2e'
import { setupL2, withRendered } from '../../../../tests/support/e2e.ts'
import { middenGlossFor } from '../../app/utils/gloss.ts'

describe('midden Tenant', async () => {
  await setupL2()

  // The Midden front door (`/t/midden`) is a Tenant root page, so the platform
  // sweep in `tests/e2e/smoke.spec.ts` never reaches it and the Tenant tests it
  // here (ADR-0016), in the same style as `atlas.spec.ts`'s front-door check.
  it('renders the Midden front door', async () => {
    const html = await $fetch('/t/midden')
    expect(html).toMatch(/<h1[ >]/)
    expect(html).not.toMatch(/No document at <code[\s>]/)
    expect(html.toLowerCase()).toContain('midden')
  })

  it('leaves no body margin around the page tint (#4470)', async () => {
    await withRendered('/t/midden', async (page) => {
      expect(await page.evaluate(() => getComputedStyle(document.body).margin)).toBe('0px')
    })
  })

  // Section titles and finds are h2, so the outline never skips a level (#3248).
  it('keeps heading levels in order', async () => {
    const levels = async (path: string) =>
      [...(await $fetch<string>(path)).matchAll(/<h([1-6])[ >]/g)].map(m => Number(m[1]))
    for (const path of ['/t/midden', '/t/midden/trench', '/t/midden/stores', '/t/midden/trench/built-never-fired']) {
      const l = await levels(path)
      expect(l[0]).toBe(1)
      expect(l).toContain(2)
      l.forEach((n, i) => expect(n - (l[i - 1] ?? 0)).toBeLessThanOrEqual(1))
    }
  })

  // #4605
  it('makes each landing row title an h3, and wraps the dig reports\' note below on a phone', async () => {
    for (const path of ['/t/midden', '/t/midden/trench']) {
      const html = await $fetch<string>(path)
      const titles = [...html.matchAll(/<(\w+) class="midden-(?:sites|latest)__title"/g)].map((m) => m[1])
      expect(titles.length).toBeGreaterThan(0)
      expect(new Set(titles)).toEqual(new Set(['h3']))
    }
    const page = await createPage()
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(url('/t/midden/trench'), { waitUntil: 'hydration' })
      const box = (sel: string) => page.locator(`#midden-sites-head ${sel}`).boundingBox()
      expect((await box('~ .midden-sechead__aside'))!.y)
        .toBeGreaterThanOrEqual((await box(''))!.y + (await box(''))!.height)
    } finally {
      await page.close()
    }
  })

  // WCAG 1.4.1 (#4597): colour alone does not tell a link from the text around it.
  it('underlines the links in running text, but not navigation', async () => {
    const page = await createPage()
    try {
      for (const [route, selector, line] of [
        ['/t/midden/trench', '.midden-landing__foreword p a', 'underline'],
        ['/t/midden/trench/toward-the-defaults', '.midden-report__prose p:not([class]) a', 'underline'],
        ['/t/midden/trench/the-generated-map', '.midden-find__note a', 'underline'],
        ['/t/midden/trench', '.midden-sites__link, .midden-causes__chip, .midden-landing__stores a', 'none'],
      ] as const) {
        await page.goto(url(route), { waitUntil: 'hydration' })
        const lines = await page.locator(selector)
          .evaluateAll((els) => els.map((el) => getComputedStyle(el).textDecorationLine))
        expect(lines.length, `${route} ${selector}`).toBeGreaterThan(0)
        expect(new Set(lines), `${route} ${selector}`).toEqual(new Set([line]))
      }
      // No Stores note or latest-find hook holds a link today, so add one.
      for (const [route, selector] of [['/t/midden/stores', '.midden-entry__note'], ['/t/midden', '.midden-latest__hook']] as const) {
        await page.goto(url(route), { waitUntil: 'hydration' })
        expect(await page.locator(selector).first().evaluate((el) =>
          getComputedStyle(el.appendChild(Object.assign(document.createElement('a'), { href: '/' }))).textDecorationLine,
        ), route).toBe('underline')
      }
    } finally {
      await page.close()
    }
  })

  // `/t/midden` is the front door (foreword + a doorway per Space) and
  // `/t/midden/trench` the trench landing (its own intro + the dig reports) —
  // distinct pages, like the Atlas front door and its wings. Neither carries
  // the condition legend (grade definitions): that lives only in the dig-report
  // condition key.
  it('keeps the front door and the trench landing distinct', async () => {
    const front = await $fetch('/t/midden')
    expect(front).toContain('The Midden')
    expect(front).toContain('/t/midden/trench')
    expect(front).toContain('/t/midden/stores')
    expect(front).not.toContain('The Generated Map')
    expect(front).toContain('New here? Start with these')
    expect(front).toContain('/t/midden/trench/tried-and-left-alone')
    const trench = await $fetch('/t/midden/trench')
    expect(trench).toContain('The Trench')
    expect(trench).toContain('The Generated Map')
    expect(trench).toContain('/t/midden/stores')
    for (const html of [front, trench]) {
      expect(html).not.toContain('Condition key')
      // A definition string from utils/condition.ts's single-homed table.
      expect(html).not.toContain('Discarded so recently the edges are still sharp')
    }
  })

  it('filters the dig reports by cause of death', async () => {
    const all = ((await $fetch('/t/midden/trench')) as string).match(/class="midden-sites__item"/g)?.length ?? 0
    const html = (await $fetch('/t/midden/trench?cause=cost-more-than-it-caught')) as string
    expect(html).toContain('/t/midden/trench/stood-down')
    expect(html).not.toContain('/t/midden/trench/the-generated-map')
    expect(html.match(/class="midden-sites__item"/g)?.length).toBeLessThan(all)
    // The active chip links back to the unfiltered Trench.
    expect(html.match(/<a[^>]*aria-current="true"[^>]*>cost more than it caught/)?.[0]).toContain('href="/t/midden/trench"')
  })

  it('labels the cause chips and defines the dig seasons', async () => {
    const trench = (await $fetch('/t/midden/trench')) as string
    expect(trench).toContain('number of sites')
    expect(trench).toContain('id="seasons"')
    expect(trench).toContain('the Kiln Wasters')
    expect((await $fetch('/t/midden/trench/stood-down')) as string).toContain('href="/t/midden/trench#seasons"')
  })

  // The front door's count must match the trench's actual list (the Space
  // index document is not a dig report).
  it('counts the dig reports on the front door correctly', async () => {
    const listed = ((await $fetch('/t/midden/trench')) as string).match(/class="midden-sites__item"/g)?.length ?? 0
    expect(listed).toBeGreaterThan(0)
    expect(await $fetch('/t/midden')).toContain(`the open excavation — ${listed} dig report${listed === 1 ? '' : 's'}`)
  })

  it('shows three latest finds, each deep-linked to its card', async () => {
    const html = (await $fetch('/t/midden')) as string
    expect(html.match(/class="[^"]*midden-latest__link/g)?.length).toBe(3)
    expect(html.match(/class="[^"]*midden-latest__hook/g)?.length).toBe(3)
    expect(html).toMatch(/href="\/t\/midden\/trench\/[a-z0-9-]+#artifact-[a-z0-9-]+"/)
  })

  it('names the report each latest find sits in', async () => {
    const html = (await $fetch('/t/midden')) as string
    expect(html).toMatch(/midden-latest__meta[^>]*>[^<]*· in [^<]+ · assessed/)
  })

  it('lists a report\'s finds in the order its prose embeds them, each linking to its card', async () => {
    const html = (await $fetch('/t/midden/trench/stood-down')) as string
    const list = html.match(/<details[^>]*midden-report__finds[\s\S]*?<\/details>/)?.[0] ?? ''
    const listed = [...list.matchAll(/href="#(artifact-[a-z0-9-]+)"/g)].map((m) => m[1])
    const cards = [...html.matchAll(/<article id="(artifact-[a-z0-9-]+)"/g)].map((m) => m[1])
    expect(listed.length).toBeGreaterThanOrEqual(2)
    expect(listed).toEqual(cards)
    expect(html.match(/<a[^>]*midden-report__jump[^>]*>/)?.[0]).toContain(`href="#${listed[0]}"`)
  })

  // WCAG 2.5.8 (#3522): the jump link, pager links and fold summaries are tap targets.
  it('keeps a dig report\'s jump, pager and summary tap targets at least 24px tall on a phone', async () => {
    const page = await createPage()
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(url('/t/midden/trench/the-generated-map'), { waitUntil: 'hydration' })
      const heights = await page
        .locator(
          '.midden-report__jump, .midden-report__pager a, .midden-report__finds summary, .midden-key__head',
        )
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
      expect(heights.length).toBe(6)
      for (const h of heights) expect(h).toBeGreaterThanOrEqual(24)
    } finally {
      await page.close()
    }
  })

  // WCAG 2.5.8 (#3969): a gloss button and the note's link (the obituary) are tap targets.
  it('keeps a dig report\'s gloss buttons and note links at least 24px tall on a phone', async () => {
    const page = await createPage()
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(url('/t/midden/trench/the-generated-map'), { waitUntil: 'hydration' })
      const heights = await page
        .locator('.midden-gloss__term, .midden-find__note a')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
      expect(heights.length).toBeGreaterThan(0)
      for (const h of heights) expect(h).toBeGreaterThanOrEqual(24)
    } finally {
      await page.close()
    }
  })

  // WCAG 2.5.8 (#4058): the Midden pages' own inline links.
  it('keeps the inline links of the trench, stores, reports and 404 at least 24px tall on a phone', async () => {
    const pages: [string, string[]][] = [
      ['/t/midden/trench', ['.midden-landing__stores a', '.midden-landing__foreword a']],
      [
        '/t/midden/stores',
        [
          '.midden-entry__facts a',
          '.midden-entry__remains a',
          '.midden-stores__back a',
          '.midden-section__label a',
        ],
      ],
      [
        '/t/midden/trench/toward-the-defaults',
        ['.midden-report__prose p:not([class]) > a', '.midden-find__season-link'],
      ],
      ['/t/midden/trench/the-generated-map', ['.midden-report__finds a']],
      ['/t/midden/trench/no-such-report', ['.midden-not-found p a']],
    ]
    const page = await createPage()
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      for (const [route, selectors] of pages) {
        await page.goto(url(route), { waitUntil: 'hydration' })
        for (const selector of selectors) {
          const heights = await page
            .locator(selector)
            .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))
          expect(heights.length, `${route} ${selector}`).toBeGreaterThan(0)
          for (const h of heights) expect(h, `${route} ${selector}`).toBeGreaterThanOrEqual(24)
        }
      }
    } finally {
      await page.close()
    }
  })

  // Tap-target height (WCAG 2.5.8), measured per line as the links wrap (#4396).
  // The upper bound: report-prose padding must not reach them (#4058).
  it('keeps each line of a find provenance link 24 to 32px tall on a phone', async () => {
    const page = await createPage()
    try {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(url('/t/midden/trench/toward-the-defaults'), { waitUntil: 'hydration' })
      const heights = await page
        .locator('.midden-find__prov a')
        .evaluateAll((els) => els.flatMap((el) => [...el.getClientRects()].map((r) => r.height)))
      expect(heights.length).toBeGreaterThan(0)
      for (const h of heights) {
        expect(h).toBeGreaterThanOrEqual(24)
        expect(h).toBeLessThan(32)
      }
    } finally {
      await page.close()
    }
  })

  // The fixed key above the cards names the meta line's fields in its order.
  it('keys the latest finds\' meta line, in the faint tech colour', async () => {
    expect(await $fetch<string>('/t/midden')).toContain(
      'Each find reads: condition · cause · report · assessed',
    )
    const page = await createPage()
    try {
      // --midden-faint is redefined under a dark scheme, so pin the light one.
      await page.emulateMedia({ colorScheme: 'light' })
      await page.goto(url('/t/midden'), { waitUntil: 'hydration' })
      const colour = (sel: string) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).color)
      expect(await colour('.midden-latest__key')).toBe('rgb(111, 95, 71)')
      expect(await colour('.midden-latest__key')).toBe(await colour('.midden-latest__meta'))
    } finally {
      await page.close()
    }
  })

  it('shows each latest find\'s cause of death, one find per report', async () => {
    const html = (await $fetch('/t/midden')) as string
    const metas = [...html.matchAll(/midden-latest__meta[^>]*>([^<]+)</g)].map((m) => m[1]!)
    expect(metas.length).toBe(3)
    for (const m of metas) expect(m).toMatch(/^[^·]+ · [^·]+ · in [^·]+ · assessed /)
    expect(new Set(metas.map((m) => m.split(' · in ')[1]!.split(' · ')[0])).size).toBe(3)
  })

  it('ends a report\'s breadcrumb with its lowercased title, not its slug', async () => {
    const html = (await $fetch('/t/midden/trench/stood-down')) as string
    expect(html).toMatch(/<span[^>]*class="here"[^>]*>stood down<\/span>/)
  })

  it('capitalises the front door\'s latest-find titles', async () => {
    const html = (await $fetch('/t/midden')) as string
    const titles = [...html.matchAll(/midden-latest__title"[^>]*>([^<]+)</g)].map((m) => m[1]!)
    expect(titles.length).toBeGreaterThan(0)
    for (const t of titles) expect(t).toMatch(/^[A-Z]|^\S*[./_]/)
  })

  it('404s an unknown Midden Space', async () => {
    expect((await fetch('/t/midden/no-such-space')).status).toBe(404)
  })

  // The dig-report page carries the condition key (owner-directed final
  // design): a sticky sidebar defining ONLY the grades present in this
  // report's finds. `the-generated-map`'s three finds grade intact/dissolved —
  // so those definitions render and an absent grade's (fresh, lost) must not.
  it('renders the condition key on a dig report, scoped to present grades', async () => {
    const html = await $fetch('/t/midden/trench/the-generated-map')
    expect(html).toContain('Condition key')
    expect(html).toContain('Whole and legible, but settled')
    expect(html).toContain('Nearly gone')
    expect(html).not.toContain('Discarded so recently the edges are still sharp')
    expect(html).not.toContain('Gone without trace')
    // The Dissolved footnote shows only where the key lists Dissolved (#4606).
    expect(html).toContain('A Dissolved find’s remains links')
    expect(await $fetch('/t/midden/trench/built-never-fired')).not.toContain('A Dissolved find’s remains links')
  })

  // The stores register (GLOSSARY.md's "The Stores"): the Midden's second Space,
  // reached from the trench landing. It renders every stored find WHOLE — a
  // demotion is not an abridgement — grouped by Dig season, with no Sites of
  // its own. Pins the two properties that distinguish it from a dig report:
  // real catalogNote prose is present, and no `::midden-artifact` embed is used
  // (the register has its own quieter entry markup, so no specimen-slip stamp).
  it('renders the stores register, grouped by season, with whole records', async () => {
    const html = await $fetch('/t/midden/stores')
    expect(html).toContain('The Stores')
    // A season heading from the single-homed DIG_SEASONS table (strata.ts).
    expect(html).toContain('the Routing Excavation')
    // A verbatim fragment of a stored find's authored catalogNote — proof the
    // whole record travels, not a truncated stub.
    expect(html).toContain('pnpm gen')
    expect(html).toContain('Condition key')
    expect(html).not.toContain('midden-find__stamp')
  })

  it('labels the stores\' GitHub links as opening a new tab', async () => {
    const html = await $fetch<string>('/t/midden/stores')
    // Fact line and remains only: the #N links inside notes are left unlabelled.
    const rows = html.match(/<p[^>]*midden-entry__(?:facts|remains)"[^>]*>[\s\S]*?<\/p>/g) ?? []
    const links = [...rows.join('').matchAll(/<a[^>]*target="_blank"[^>]*>([^<]*)<\/a>/g)]
    for (const [tag, text] of links) expect(tag).toContain(`aria-label="${text} (opens GitHub in a new tab)"`)
    const texts = links.map((m) => m[1]!)
    expect(texts.some((t) => t.startsWith('PR #'))).toBe(true)
    expect(texts.some((t) => /^removed in \w{7}$/.test(t))).toBe(true)
    expect(rows.some((r) => /midden-entry__remains"[\s\S]*<a /.test(r))).toBe(true)
  })

  // The section drawing's legend (#3278): dates in report style like the rest
  // of the page, and each season that has a shelf links to it. An empty season
  // has no shelf, so its name stays plain text.
  it('links the stores legend to the season shelves, in report-style dates', async () => {
    const html = await $fetch<string>('/t/midden/stores')
    const legend = html.match(/<ul class="midden-section__legend"[\s\S]*?<\/ul>/)?.[0] ?? ''
    expect(legend).toContain('from 4 Jul 2026')
    expect(legend).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    expect(html).not.toMatch(/<text[^>]*>\d{4}-\d{2}-\d{2}<\/text>/)
    expect(legend).toContain('href="#shelf-routing-excavation"')
    expect(html).toContain('id="shelf-routing-excavation"')
    // The Spike Ashfall holds nothing in store (content/stores/artifacts).
    expect(legend).toContain('the Spike Ashfall')
    expect(legend).not.toContain('#shelf-spike-ashfall')
  })

  // WCAG 1.4.3 (#4395). Colours are composited on a canvas, faded by any
  // ancestor opacity; mix-blend-mode is ignored.
  it('keeps accent text, stamps and chip counts at 4.5:1 contrast or better', async () => {
    const page = await createPage()
    try {
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme })
        for (const [route, selector] of [
          ['/t/midden/trench?cause=cost-more-than-it-caught', '.midden-causes__chip, .midden-causes__count, .midden-sechead__title'],
          ['/t/midden/trench/the-buried', '.midden-find__stamp, .midden-crumb a, .midden-eyebrow'],
          ['/', '.find-stamp, .find-more'],
        ] as const) {
          await page.goto(url(route), { waitUntil: 'hydration' })
          const ratios = await page.locator(selector).evaluateAll((els) => els.map((el) => {
            const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
            const backgrounds = []
            let opacity = 1
            for (let n: Element | null = el; n; n = n.parentElement) {
              backgrounds.unshift(getComputedStyle(n).backgroundColor)
              opacity *= Number(getComputedStyle(n).opacity)
            }
            const luminance = () => {
              const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => {
                const s = v / 255
                return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
              })
              return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
            }
            for (const c of ['#fff', ...backgrounds]) {
              ctx.fillStyle = c
              ctx.fillRect(0, 0, 1, 1)
            }
            const back = luminance()
            ctx.globalAlpha = opacity
            ctx.fillStyle = getComputedStyle(el).color
            ctx.fillRect(0, 0, 1, 1)
            const front = luminance()
            return { text: el.textContent!.trim(), ratio: (Math.max(back, front) + 0.05) / (Math.min(back, front) + 0.05) }
          }))
          expect(ratios.length, `${route}: ${selector}`).toBeGreaterThan(0)
          for (const { text, ratio } of ratios) expect(ratio, `${colorScheme} ${route}: ${text}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    } finally {
      await page.close()
    }
  })

  // #4396: the facts line flows as text, so no line may open on a separator.
  it('never starts a line of a find\'s facts with a separator', async () => {
    const page = await createPage()
    try {
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 844 })
        for (const route of ['/t/midden/trench/stood-down', '/t/midden/trench/the-buried', '/t/midden/trench/toward-the-defaults']) {
          await page.goto(url(route), { waitUntil: 'hydration' })
          const stray = await page.locator('.midden-find__dot').evaluateAll((dots) => dots.filter((dot) => {
            const text = dot.firstChild!
            const range = document.createRange()
            const at = text.textContent!.indexOf('·')
            range.setStart(text, at)
            range.setEnd(text, at + 1)
            const mark = range.getBoundingClientRect()
            range.selectNodeContents(dot.previousElementSibling!)
            const before = [...range.getClientRects()].at(-1)!
            return mark.top >= before.bottom
          }).length)
          expect(stray, `${route} at ${width}px`).toBe(0)
        }
      }
    } finally {
      await page.close()
    }
  })

  // #4394: above the breakpoint the legend is clipped to nothing, so its season
  // names must not take focus, yet must still be read out.
  it('keeps the stores legend\'s season names unfocusable but readable on a wide screen', async () => {
    const page = await createPage()
    try {
      const season = 'the Routing Excavation'
      for (const [width, links] of [[1280, 0], [390, 1]] as const) {
        await page.setViewportSize({ width, height: 844 })
        await page.goto(url('/t/midden/stores'), { waitUntil: 'hydration' })
        const legend = page.locator('.midden-section__legend')
        const snapshot = await legend.ariaSnapshot()
        expect(snapshot, `${width}px`).toContain(season)
        expect(await legend.getByRole('link', { name: season }).count(), `${width}px`).toBe(links)
      }
    } finally {
      await page.close()
    }
  })

  // Issue #3598: both landings say what a Tenant is, in the gloss's own words.
  it('explains Tenant on the front door and the trench landing', async () => {
    const line = `Tenant: ${middenGlossFor('tenant')}.`
    for (const path of ['/t/midden', '/t/midden/trench']) {
      expect(await $fetch<string>(path)).toContain(line)
    }
  })

  // Jargon glosses (issue #1463): first use only, shared across the prose and
  // the finds' notes, opened by a real click in the rendered DOM.
  it('glosses first uses of Platform jargon on a dig report', async () => {
    const page = await createPage()
    try {
      await page.goto(url('/t/midden/trench/the-buried'), { waitUntil: 'hydration' })
      const terms = page.locator('.midden-gloss__term')
      expect(await terms.allTextContents()).toEqual(expect.arrayContaining(['Tenant', 'Space', 'isolation', 'sync', 'ADR-0008']))
      expect(await page.locator('.midden-gloss__term', { hasText: /^Tenant$/ }).count()).toBe(1)
      const tenant = page.locator('.midden-gloss', { hasText: /^Tenant/ })
      await expect.poll(() => tenant.locator('.midden-gloss__def').isVisible()).toBe(false)
      await tenant.locator('button').click()
      await expect.poll(() => tenant.locator('.midden-gloss__def').isVisible()).toBe(true)
    } finally {
      await page.close()
    }
  })
})
