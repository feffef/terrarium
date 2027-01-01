// L2 e2e assertions specific to the **journal** Tenant — its custom Space
// dashboard, inline session/digest disclosures, themed Document routes, and
// archived-Space isolation. These are the journal-only half of the smoke gate;
// the cross-Tenant entry-route sweep stays in `tests/e2e/smoke.spec.ts`.
//
// Its own spec file: it serves the gate's build via `setupL2()` and never
// builds (tests/README.md).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseYaml } from 'yaml'
import { describe, expect, it } from 'vitest'
import { $fetch, fetch, url } from '@nuxt/test-utils/e2e'
import type { Locator, Page } from 'playwright-core'
import { expectCleanHydration, expectRedirect, setupL2, withRendered } from '../../../../tests/support/e2e.ts'
import { ARCHIVED_DIGESTS_DIR, ARCHIVED_SESSIONS_DIR, DIGESTS_DIR, SESSIONS_DIR } from '../../../../scripts/session/journal-files.ts'
import { PIN_SETTLED_EVENT } from '../../app/utils/expandTransition.ts'
import type { PinRecord } from '../../app/utils/expandTransition.ts'
import { LEDGER_DEFAULT_DAYS } from '../../app/utils/ledger.ts'
import { JOURNAL_SESSIONS_LOADED } from '../../app/utils/dashboard.ts'

// Only a cloud `session_…` id gets a link; a local CLI's bare UUID has no claude.ai page.
const SESSION_URL = /^https:\/\/claude\.ai\/code\/session_/

// A Space's Digest dates (default `current`), oldest first — read live rather than
// hardcoded so these assertions stay valid regardless of which dates
// .agents/skills/digest/scripts/archive-journal-content.ts has moved out to `archived` (issue: the
// retention sweep ages a hardcoded date like 2026-07-04 out of `current` over
// time).
const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url))
function digestDates(dir = DIGESTS_DIR): string[] {
  return readdirSync(join(repoRoot, dir))
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f))
    .map((f) => f.slice(0, -'.md'.length))
    .sort()
}

function currentSessions(): Record<string, unknown>[] {
  const dir = join(repoRoot, SESSIONS_DIR)
  return readdirSync(dir)
    .filter((f) => f.endsWith('.yml'))
    .map((f) => parseYaml(readFileSync(join(dir, f), 'utf8')) as Record<string, unknown>)
}

// Pick one `external: true` session's `goal` text (if any) and one ordinary
// session's, live from `current`, rather than hardcoding a specific session id
// — the same "read live" fix as digestDates() above, for the same
// reason: the retention sweep (.agents/skills/digest/scripts/archive-journal-content.ts) can move
// any given session out to `archived`. `external` is genuinely rare (only
// created when a fork PR lands, ADR-0009) and can age out of the
// window entirely with no replacement yet landed — the fork-PR #631 salvage
// session did exactly that on 2026-07-28 — so callers must treat a missing
// `external` as "nothing to assert today," not an error.
function currentSessionGoals(): { external: string | undefined; ordinary: string } {
  let external: string | undefined
  let ordinary: string | undefined
  for (const raw of currentSessions()) {
    const goal = String(raw?.goal ?? '')
    if (!goal) continue
    if (raw?.external === true) external ??= goal
    else ordinary ??= goal
    if (external && ordinary) break
  }
  if (!ordinary) throw new Error('journal.spec: no ordinary session found in current to assert the ribbon is absent from')
  return { external, ordinary }
}

/** One idea from an ordinary `current` session, if any exists today — read live
 *  for the same retention reason as currentSessionGoals(). */
function currentSessionNotes(): { ordinaryIdea: string | undefined } {
  for (const raw of currentSessions()) {
    const idea = Array.isArray(raw?.ideas) ? raw.ideas[0] : undefined
    if (raw?.external !== true && typeof idea === 'string' && !/[<>&"']/.test(idea)) return { ordinaryIdea: idea }
  }
  return { ordinaryIdea: undefined }
}

/** The trigger of a `current` session that logged ideas, with its idea count across
 *  all such sessions — read live for the same retention reason. */
function currentIdeaTrigger(): { trigger: string; ideas: number } | undefined {
  const byTrigger = new Map<string, number>()
  for (const raw of currentSessions()) {
    const n = Array.isArray(raw?.ideas) ? raw.ideas.length : 0
    if (n && typeof raw?.trigger === 'string') byTrigger.set(raw.trigger, (byTrigger.get(raw.trigger) ?? 0) + n)
  }
  const [trigger, ideas] = [...byTrigger.entries()].sort((a, b) => b[1] - a[1])[0] ?? []
  return trigger ? { trigger, ideas: ideas! } : undefined
}

/** A short, distinctive run of plain prose from a Digest's BODY (never its
 *  frontmatter `summary`, which the collapsed row already shows) — proves the
 *  body specifically preloads inline, not just the row's own headline. */
function digestBodySnippet(date: string): string {
  const raw = readFileSync(join(repoRoot, DIGESTS_DIR, `${date}.md`), 'utf8')
  const body = raw.replace(/^---[\s\S]*?---\s*/, '').replace(/^#.*\n+/, '')
  const firstParagraph = (body.split(/\n\s*\n/)[0] ?? '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  const snippet = firstParagraph.replace(/\s+/g, ' ').trim().split(' ').slice(0, 6).join(' ')
  if (snippet.length < 15) throw new Error(`journal.spec: could not extract a body snippet for digest ${date}`)
  return snippet
}

/** Open `control`, wait for `readyFor` to become visible, and return what the app's
 *  scroll-pin did.
 *
 *  Deep on purpose: arming the one-shot PIN_SETTLED_EVENT listener, dispatching the
 *  open, and reading the record back are one indivisible step, so an open that starts
 *  a pin nobody waits out is not expressible here — including one done only as setup.
 *  A pin still running from an earlier open keeps counter-scrolling the page (moving a
 *  baseline measured under it) and fires the settle event a later open's listener is
 *  waiting on; that cross-talk is the mechanism behind #750's ~2800px failure.
 *
 *  Awaiting the event beats polling a timeout (issue #450), and its record makes an
 *  intermittent failure attributable from CI output alone (issue #750) — hence arming
 *  before the open that fires it. The open is a dispatched event, not `locator.click()`:
 *  click() auto-scrolls the target into view, shifting the card before the app reads its
 *  pin baseline where no scroll anchoring absorbs it (issue #450;
 *  docs/agents/verifying-ui-changes.md — click auto-scroll), and a real click also
 *  focuses the control, whose focus-scroll lands asynchronously (issue #750). */
type PinSettledWindow = Window & { __pinSettled?: Promise<PinRecord> }
async function openAndAwaitPin(page: Page, control: Locator, readyFor: Locator): Promise<PinRecord> {
  await page.evaluate((event) => {
    const w = window as PinSettledWindow
    w.__pinSettled = new Promise((resolve) => {
      window.addEventListener(event, (e) => resolve((e as CustomEvent<PinRecord>).detail), { once: true })
    })
  }, PIN_SETTLED_EVENT)
  await control.dispatchEvent('click')
  await readyFor.waitFor({ state: 'visible' })
  return page.evaluate(() => (window as PinSettledWindow).__pinSettled!)
}

// The tolerance the "held its position" assertions allow, and the viewport offset
// the clicked item is parked at before the click. Note the direction: the pin
// counter-scrolls UP when content above the item collapses, and `scrollY` is
// `docTop - PARK_TOP_PX` — so a LARGER park top leaves LESS upward headroom, not
// more. 600 is just a reproducible mid-viewport resting place; that the headroom
// was actually sufficient is asserted directly, by `pin.clipped === false`.
const HOLD_TOLERANCE_PX = 15
const PARK_TOP_PX = 600
// `window.scrollTo` lands on a whole device pixel, so a park computed from a
// fractional element offset settles a sub-pixel away from its target.
const PARK_PRECISION_PX = 2

// Chromium's own scroll anchoring also absorbs a collapse above the clicked item,
// and it gets there first — with it on, the item holds its position whether or not
// `pinTopAcrossTransition` scrolls at all, so the guard cannot tell a working pin
// from a removed one. Opting the document out isolates the app's counter-scroll,
// which is the only thing that holds the item in the cases anchoring does not
// cover — and is what this test exists to guard (issue #750).
//
// The residual gap that buys, stated plainly: the sibling-collapse guard no longer
// asserts the end-to-end outcome in the browser configuration the gate itself runs
// (anchoring on). A regression that breaks the hold ONLY when anchoring is active —
// the pin over-correcting and fighting the anchor — would go uncaught here. That is
// hard to construct, because the pin is closed-loop (it re-measures the residual
// every frame, so it no-ops once anchoring has absorbed the collapse rather than
// double-correcting), but it is a real cost, not a free win.
const DISABLE_SCROLL_ANCHORING = '* { overflow-anchor: none }'

interface ItemGeometry {
  /** The item's top edge relative to the viewport. */
  top: number
  /** The item's top edge relative to the document — moves only when content above it reflows. */
  docTop: number
  scrollY: number
}
function geometryOf(page: Page, id: string): Promise<ItemGeometry> {
  return page.evaluate((itemId) => {
    const { top } = document.getElementById(itemId)!.getBoundingClientRect()
    return { top, docTop: top + window.scrollY, scrollY: window.scrollY }
  }, id)
}

/** Everything needed to attribute a scroll-pin failure to a mechanism from CI
 *  output alone, with no local repro (issue #750): where the page and the item
 *  were before and after, how far the sibling collapsed, and what the pin did. */
function pinEvidence(facts: {
  before: ItemGeometry
  after: ItemGeometry
  pin: PinRecord
  siblingHeight?: number
  displacement?: number
}): string {
  return `\n${JSON.stringify(facts, null, 2)}`
}

/** Scroll the item's top edge to `top` in one explicit step — no alignment pass
 *  whose outcome depends on how much of the element Chromium finds out of view. */
function parkItemAt(page: Page, id: string, top: number): Promise<void> {
  return page.evaluate(([itemId, parkTop]) => {
    const el = document.getElementById(itemId as string)!
    window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - (parkTop as number))
  }, [id, top] as const)
}

// Click the count badge, never the summary's centre: that point can fall on a fix-PR link, whose click
// leaves the page, and where it falls depends on the live clusters and the font (issue #3918).
const openCluster = (cluster: Locator) => cluster.locator('summary .count').click()

describe('journal Tenant', async () => {
  await setupL2()

  it('redirects the Tenant root /t/journal to its main Space', () =>
    expectRedirect('/t/journal', '/t/journal/current'))

  // The journal Tenant's layer replaces the generic Space landing with an
  // overview dashboard, linking out to its Skills and Ideas & learnings pages.
  // Session cards are expand-on-click disclosures — sessions are a `data`
  // collection with no route of their own, so the full log is revealed inline.
  // Assert the control is wired (SSR-collapsed) and the detail data is delivered.
  it('renders the journal overview dashboard, with session cards as expandable disclosures', async () => {
    const html = await $fetch('/t/journal/current')
    expect(html).toContain('Recent activity')
    expect(html).toContain('Frictions surfaced')
    expect(html).toContain('href="/t/journal/current/skills"')
    expect(html).toContain('href="/t/journal/current/ideas"')
    expect(html.split('href="/t/journal/current/frictions"').length - 1).toBe(2) // the KPI tile and the landing list
    expect(html).toContain('aria-expanded="false"')
  })

  // The Claude Code session link is maintainer-only: absent for a visitor,
  // revealed by `?maintainer`, kept in localStorage, cleared by
  // `?maintainer=0`. SSR never ships it, so hydration has nothing to mismatch.
  // The flag is read where a session card mounts, i.e. the Space landing.
  it('hides the Claude Code session link from a visitor, in the server HTML and once hydrated', async () => {
    const route = '/t/journal/current'
    expect(await $fetch(route)).not.toContain('chip session')
    await withRendered(route, async (page) => {
      expect(await page.locator('.feed .card .chip.session').count()).toBe(0)
    })
  })

  it('reveals the Claude Code session link with ?maintainer, keeps it in the browser, and clears it with ?maintainer=0', async () => {
    const route = '/t/journal/current'
    await withRendered(`${route}?maintainer`, async (page) => {
      const chip = page.locator('.feed .card .chip.session').first()
      await chip.waitFor()
      expect(await chip.getAttribute('href')).toMatch(SESSION_URL)
      // The flag outlives the URL: a plain load keeps the view.
      await page.goto(url(route), { waitUntil: 'hydration' })
      await page.locator('.feed .card .chip.session').first().waitFor()
      await page.goto(url(`${route}?maintainer=0`), { waitUntil: 'hydration' })
      await page.waitForLoadState('networkidle')
      expect(await page.locator('.feed .card .chip.session').count()).toBe(0)
      await page.goto(url(route), { waitUntil: 'hydration' })
      await page.waitForLoadState('networkidle')
      expect(await page.locator('.feed .card .chip.session').count()).toBe(0)
    })
  })

  // A link in a card head must follow its own Enter instead of toggling the card.
  it('lets Enter on the Claude Code chip follow the link without toggling the card', async () => {
    await withRendered('/t/journal/current?maintainer', async (page) => {
      await page.route('https://claude.ai/**', (r) => r.fulfill({ status: 200, body: 'stub' }))
      const card = page.locator('.feed .card').filter({ has: page.locator('.chip.session') }).first()
      await card.locator('.chip.session').waitFor()
      await card.locator('.chip.session').focus()
      expect(await card.locator('.goal button').getAttribute('aria-expanded')).toBe('false')
      await page.keyboard.press('Enter')
      await page.waitForURL(SESSION_URL)
    })
  })

  // Links inside a button are hidden from a screen reader, so only the title is one.
  it('makes a card title the button, rings the whole head on focus and keeps the chips outside', async () => {
    await withRendered('/t/journal/current', async (page) => {
      expect(await page.locator('.feed [role="button"]').count()).toBe(0)
      expect(await page.locator('.feed button a').count()).toBe(0)
      const card = page.locator('.feed .card').first()
      const title = card.locator('.goal button')
      await title.focus()
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Tab') // focus-visible needs a keyboard focus
      expect(await card.locator('.head').evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid')
      await page.keyboard.press('Enter')
      await card.locator('.detail').waitFor()
      expect(await title.getAttribute('aria-expanded')).toBe('true')
      expect(await title.getAttribute('aria-controls')).toBe(await card.locator('.detail').getAttribute('id'))
      await page.keyboard.press('Space')
      await expect.poll(() => title.getAttribute('aria-expanded')).toBe('false')
    })
  })

  it('offers the Space switch as a navigation of links, not as tabs', async () => {
    const html = await $fetch<string>('/t/journal/current')
    expect(html).toMatch(/<nav class="space-toggle" aria-label="Space"/)
    expect(html).not.toMatch(/role="tab(list)?"/)
  })

  // WCAG 1.4.13: a tip shown by hover or focus can be dismissed, and hovered.
  it('lets Escape hide a hovered or focused KPI tooltip, and the pointer move onto it', async () => {
    await withRendered('/t/journal/current', async (page) => {
      const stat = page.locator('.tiles .stat').first()
      const tip = page.locator('.tiles [role="tooltip"]').first()
      await stat.hover()
      const [s, t] = [(await stat.boundingBox())!, (await tip.boundingBox())!]
      // In small steps, so the pointer crosses the gap between the two.
      await page.mouse.move(s.x + s.width / 2, t.y + t.height / 2, { steps: 40 })
      expect(await tip.isVisible(), 'hovered tip').toBe(true)
      await page.keyboard.press('Escape')
      expect(await tip.isVisible()).toBe(false)
      await page.locator('h1').hover()
      await stat.hover()
      expect(await tip.isVisible(), 'the pointer came back').toBe(true)

      await page.locator('h1').hover()
      await stat.focus()
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Tab')
      expect(await tip.isVisible(), 'focused tip').toBe(true)
      await page.keyboard.press('Escape')
      expect(await tip.isVisible()).toBe(false)
      // The stat keeps focus, so only its activation can bring the tip back.
      await page.keyboard.press('Enter')
      expect(await tip.isVisible(), 'activated again').toBe(true)
      await page.keyboard.press('Enter')
      await page.keyboard.press('Escape')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Shift+Tab')
      expect(await tip.isVisible(), 'focus came back').toBe(true)
    })
  })

  // The sub pages are static segments beside `[...slug].vue`; each must win
  // that route, in every Space, and read only its own Space's collections.
  it('serves the Skills, Ideas & learnings and Friction Ledger pages in both Spaces', async () => {
    for (const space of ['current', 'archived']) {
      const skills = await $fetch(`/t/journal/${space}/skills`)
      expect(skills).toMatch(/class="jd[\s"]/)
      expect(skills).toContain('Platform Skills')
      expect(skills).not.toMatch(/No document at <code[\s>]/)
      const ideas = await $fetch(`/t/journal/${space}/ideas`)
      expect(ideas).toContain('Ideas &amp; learnings')
      expect(ideas).toContain('Learnings')
      expect(ideas).not.toMatch(/No document at <code[\s>]/)
      const ledger = await $fetch(`/t/journal/${space}/frictions`)
      expect(ledger).toContain('Friction Ledger')
      expect(ledger).not.toMatch(/No document at <code[\s>]/)
      expect(ledger.split('href="/t/glassbox/guide/walkthroughs/a-friction-becomes-a-fix"').length - 1).toBe(1)
    }
    const { ordinaryIdea } = currentSessionNotes()
    if (ordinaryIdea) expect(await $fetch('/t/journal/current/ideas')).toContain(ordinaryIdea)
  })

  it('filters ideas by trigger with chips and counts, keeping every note in the HTML', async () => {
    const page = await $fetch<string>('/t/journal/current/ideas')
    expect(page).toContain('aria-label="Filter ideas by the Skill that started the session"')
    expect(page).toMatch(/>\s*all \d+\s*</)
    const top = currentIdeaTrigger()
    if (top) expect(page).toMatch(new RegExp(`>\\s*${top.trigger} ${top.ideas}\\s*<`))
  })

  it('lists a Skill\'s started-session ideas on its page, five first, and the 7-day note on the index', async () => {
    const top = currentIdeaTrigger()
    if (top) {
      const page = await $fetch<string>(`/t/journal/current/skills/${top.trigger}`)
      expect(page).toContain('>Ideas</h2>')
      expect(page).toContain(`${top.ideas} noted`)
      expect(/Show all\s+\d+/.test(page.split('>Ideas</h2>')[1]!.split('</section>')[0]!)).toBe(top.ideas > 5)
      expect(await $fetch<string>('/t/journal/current/skills')).toMatch(new RegExp(`${top.ideas} ideas? from \\d+ sessions? it started`))
    }
    expect(await $fetch<string>('/t/journal/current/skills')).toContain('about the last 7 days')
    // A Skill with no ideas keeps its use count and drops the ideas line (#4116).
    await withRendered('/t/journal/current/skills', async (page) => {
      const bare = page.locator('.skill').filter({ has: page.locator('.uses', { hasText: /used in [1-9]/ }), hasNot: page.locator('.ideas-line') })
      expect(await bare.count()).toBeGreaterThan(0)
    })
  })

  // A per-Skill page exists only in `current`; the list links to it from "used in N sessions".
  it('opens a Skill page from the Skills list with its gist, audit and observations', async () => {
    const dir = fileURLToPath(new URL('../../content/current/skills/', import.meta.url))
    type Doc = { name: string; gist?: string; auditSummary?: unknown; observations: { date: string }[] }
    const doc = readdirSync(dir)
      .map((f) => parseYaml(readFileSync(join(dir, f), 'utf8')) as Doc)
      .find((d) => d.gist && d.auditSummary && d.observations.length)!
    const href = `/t/journal/current/skills/${doc.name}`
    expect(await $fetch<string>('/t/journal/current/skills')).toContain(`href="${href}"`)
    const page = await $fetch<string>(href)
    expect(page).toContain(doc.gist!.replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/"/g, '&quot;'))
    expect(page).toContain('last audited')
    expect(page).toContain(doc.observations.map((o) => o.date).sort().at(-1)!)
    expect(page).toContain('href="/t/journal/current/skills"')
    // The audit summary leads, then sessions, then the agents' own (collapsed) observations.
    const at = (h: string) => page.indexOf(`>${h}</h2>`)
    expect(at('Audit summary')).toBeGreaterThan(-1)
    expect(at('Audit summary')).toBeLessThan(at('Recent sessions'))
    expect(at('Recent sessions')).toBeLessThan(at('Audit observations'))
    expect(page).toContain('Internal notes that agents wrote down while auditing')
    expect(page).toMatch(/\d+\/\d+ sessions/)
    expect(page).toContain('about the last 7 days')
    expect(page).toMatch(/href="\/t\/journal\/current#session-session_[^"]+"/)
  })

  it('ends tab titles in the Journal\'s name and offers a skip link past the breadcrumb', async () => {
    expect(await $fetch<string>('/t/journal/current')).toMatch(/<title>The Journal<\/title>/)
    expect(await $fetch<string>('/t/journal/archived/frictions')).toMatch(/<title>Friction Ledger · archived · The Journal<\/title>/)
    await withRendered('/t/journal/current/ideas', async (page) => {
      await page.keyboard.press('Tab')
      expect(await page.evaluate('document.activeElement?.textContent')).toBe('Skip to content')
      await page.keyboard.press('Enter')
      expect(await page.evaluate('document.activeElement?.id')).toBe('jd-content')
    })
  })

  it('keeps the qa Space off the Space switcher and out of search engines', async () => {
    expect(await $fetch<string>('/t/journal/current')).not.toContain('/t/journal/qa')
    expect(await $fetch<string>('/t/journal/qa/frictions')).toMatch(/<meta name="robots" content="noindex, nofollow"/)
    expect(await $fetch<string>('/t/journal/current/frictions')).not.toMatch(/<meta name="robots"/)
  })

  it('404s a Skill page for an unknown Skill and in the archived Space, which links none', async () => {
    expect((await fetch('/t/journal/current/skills/no-such-skill')).status).toBe(404)
    expect((await fetch('/t/journal/archived/skills/close-session')).status).toBe(404)
    expect(await $fetch<string>('/t/journal/archived/skills')).not.toContain('/t/journal/archived/skills/')
  })

  it('serves the Routine costs page with one chart per Routine and the weekly table', async () => {
    const html = await $fetch('/t/journal/current/routines')
    expect(html).toMatch(/class="jd[\s"]/)
    expect(html).toContain('Routine costs')
    expect(html).toContain('significantly lower')
    expect(html).toContain('Seven days ending (UTC)')
    expect(html).toContain('aria-label="audit-skills: Cost (USD) per run')
    expect(html).toMatch(/class="rc-gist"/)
    expect(html).not.toContain('No Routine named')
    expect(html).not.toMatch(/No document at <code[\s>]/)
    // Another Space has no routines, so it must render the empty state.
    expect(await $fetch('/t/journal/archived/routines')).toContain('No Routine runs are recorded')
    expect(await $fetch('/t/journal/current')).toContain('href="/t/journal/current/routines"')
  })

  it('switches every chart and the table to another metric at once', async () => {
    await withRendered('/t/journal/current/routines', async (page) => {
      await page.getByRole('button', { name: 'Output tokens' }).click()
      await page.waitForFunction(
        "[...document.querySelectorAll('.rc-svg')].every((s) => s.getAttribute('aria-label')?.includes('Output tokens per run'))",
      )
      expect(await page.locator('.rw tfoot td').first().textContent()).not.toContain('$')
    })
  })

  it('narrows the Friction Ledger to the window in the URL, and keeps a picked one there', async () => {
    await withRendered('/t/journal/current/frictions?days=5', async (page) => {
      const select = page.getByLabel('Frictions from the last')
      expect(await select.inputValue()).toBe('5')
      await select.selectOption('3')
      await page.waitForURL(/\?days=3$/)
      await select.selectOption(String(LEDGER_DEFAULT_DAYS))
      await page.waitForURL((u) => !u.search)
      await select.selectOption('14')
      await page.waitForURL(/\?days=14$/)
    })
  })

  it('labels a hovered Routine chart bar with the selected metric', async () => {
    await withRendered('/t/journal/current/routines', async (page) => {
      const chart = page.locator('.rc').first()
      const hit = chart.locator('.rc-hit').nth(3)
      const bar = chart.locator('.rc-bar').nth(3)
      const tip = chart.getByRole('tooltip')
      await page.getByRole('button', { name: 'Cost (USD)' }).click()
      await hit.hover()
      expect(await tip.textContent()).toMatch(/^\$\d+\.\d\d$/)
      // Above the bar's centre, not at the cursor (which sits mid-column).
      const [t, b] = [await tip.boundingBox(), await bar.boundingBox()]
      expect(Math.abs(t!.x + t!.width / 2 - (b!.x + b!.width / 2))).toBeLessThan(2)
      expect(t!.y + t!.height).toBeLessThanOrEqual(b!.y + 1)
      await page.getByRole('button', { name: 'Output tokens' }).click()
      await hit.hover()
      expect(await tip.textContent()).toMatch(/^\d[\d.]*[KMB]?$/)
    })
  })

  it('opens the Friction Ledger on its default window', async () => {
    await withRendered('/t/journal/current/frictions', async (page) => {
      expect(await page.getByLabel('Frictions from the last').inputValue()).toBe(String(LEDGER_DEFAULT_DAYS))
    })
  })

  // WCAG 2.5.8: the window select and the PR links are tap targets at phone width (#3498).
  // The `qa` Space's fixtures, not live content, which sweeps prune and archive (#3957).
  it('gives the Friction Ledger window select and PR links 24px tap targets at 390px', async () => {
    await withRendered('/t/journal/qa/frictions', async (page) => {
      await page.setViewportSize({ width: 390, height: 844 })
      const height = async (selector: string) => (await page.locator(selector).first().boundingBox())!.height
      expect(await height('#ledger-window')).toBeGreaterThanOrEqual(24)
      const prs = page.locator('.pill.status a')
      expect(await prs.count(), 'the fixture has a cluster with a merged PR').toBeGreaterThan(0)
      expect(await height('.pill.status a')).toBeGreaterThanOrEqual(24)
      const cluster = page.locator('.ledger > li').filter({ has: prs }).first()
      await openCluster(cluster)
      expect((await cluster.locator('.sol a').first().boundingBox())!.height).toBeGreaterThanOrEqual(24)
    })
  })

  // WCAG 2.5.8 on the Skills, Ideas and History pages (#3699). Each target gets its hit area from
  // padding that a negative margin takes back, so nothing around it may move.
  const TAP_TARGETS: Record<string, string[]> = {
    '/t/journal/current': ['.intro li > a'],
    '/t/journal/current/skills': ['.uses a', '.chip a', '.role-details > summary', 'a.skill-name'],
    '/t/journal/qa/skills/qa-code-note': ['.back a'],
    '/t/journal/current/skills/audit-docs': ['.back a'],
    '/t/journal/current/ideas': ['.note-copy', '.jd-prose .src', '.trigger-chips button', '.jump a'],
    '/t/journal/current/history': ['.jd-prose td:first-child a'],
    // Not the newest day, so the pager holds all three links.
    [`/t/journal/current/digests/${digestDates().at(-2)!}`]: ['.digest-nav a'],
  }
  for (const [route, selectors] of Object.entries(TAP_TARGETS)) {
    for (const width of [390, 1280]) {
      it(`keeps ${route} tap targets from shifting the layout at ${width}px${width === 390 ? ' and at least 24px high' : ''}`, async () => {
        await withRendered(route, async (page) => {
          await page.setViewportSize({ width, height: 900 })
          for (const selector of selectors) {
            const targets = page.locator(selector)
            const heights = await targets.evaluateAll((els) =>
              els.map((e) => e.getBoundingClientRect().height).filter((h) => h > 0))
            expect(heights.length, `${selector} renders`).toBeGreaterThan(0)
            if (width === 390) expect(Math.min(...heights), selector).toBeGreaterThanOrEqual(24)
            // Every other box on the page, with and without the target's padding and margin.
            const layout = () => page.evaluate((sel) => {
              const own = new Set(document.querySelectorAll(sel))
              return [...document.querySelectorAll('main *')]
                .filter((e) => !own.has(e) && e.getBoundingClientRect().height > 0)
                .map((e) => Math.round(e.getBoundingClientRect().top + window.scrollY))
            }, selector)
            const withPadding = await layout()
            // The target as it was: no padding, and the margin the padding had offset added back.
            await targets.evaluateAll((els) => els.forEach((e) => {
              const [s, el] = [getComputedStyle(e), e as HTMLElement]
              el.style.setProperty('margin-top', `${parseFloat(s.marginTop) + parseFloat(s.paddingTop)}px`, 'important')
              el.style.setProperty('margin-bottom', `${parseFloat(s.marginBottom) + parseFloat(s.paddingBottom)}px`, 'important')
              el.style.setProperty('padding-block', '0', 'important')
            }))
            const without = await layout()
            expect(withPadding.length).toBe(without.length)
            withPadding.forEach((top, i) => expect(Math.abs(top - without[i]!), `${selector} neighbour ${i}`).toBeLessThanOrEqual(1))
          }
        })
      })
    }
  }

  it('counts a single audit observation as "1 note"', async () => {
    expect(await $fetch<string>('/t/journal/qa/skills/qa-code-note')).toMatch(/>1 note</)
  })

  it('keeps a Skill page inside the viewport at 390px when an entry holds an unbreakable token', async () => {
    await withRendered('/t/journal/qa/skills/qa-long-token', async (page) => {
      await page.setViewportSize({ width: 390, height: 844 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    })
  })

  it('keeps a Skill page inside the viewport at 390px with Audit observations open', async () => {
    await withRendered('/t/journal/qa/skills/qa-code-note', async (page) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.locator('details.observations > summary').click()
      expect(await page.locator('.observations code').count()).toBeGreaterThan(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    })
  })

  it('shows each Friction Ledger occurrence with its goal, friction and proposed solution', async () => {
    await withRendered('/t/journal/qa/frictions', async (page) => {
      const cluster = page.locator('.ledger > li').first()
      await openCluster(cluster)
      const row = cluster.locator('.occ li').first()
      await row.waitFor({ state: 'visible' })
      expect(await row.locator('.occ-goal').textContent()).toMatch(/^Goal: \S/)
      const label = (await row.locator('.occ-text .occ-label').textContent())!
      const severity = (await row.locator('.dot').getAttribute('title'))!
      expect(label).toBe(`${severity[0]!.toUpperCase()}${severity.slice(1)} friction:`)
      const solution = (await row.locator('.proposed').textContent())!.trim()
      expect(solution).toMatch(/^→ \S/)
      expect(solution).not.toContain('Proposal:')
      const description = (await row.locator('.occ-text').textContent())!.replace(label, '').replace(solution, '').trim()
      expect(description).not.toBe('')
      expect(await page.getByText('Logged frictions and proposed solution').count()).toBe(0)
    })
  })

  // Live ledger: neither test may need a minimum count; each checks what it can.
  const LEDGER_SECTIONS = ['severe-h', 'frequent-h']
  const sectionRows = (page: Page, id: string) => page.locator(`h2#${id} + .intro + .ledger > li:visible`)
  const sectionTotal = async (page: Page, id: string) => Number(await page.locator(`h2#${id} .n`).textContent())

  it('lists ten Friction Ledger clusters per section until its button shows all', async () => {
    await withRendered('/t/journal/current/frictions?days=90', async (page) => {
      for (const id of LEDGER_SECTIONS) {
        const total = await sectionTotal(page, id)
        expect(await sectionRows(page, id).count()).toBe(Math.min(10, total))
        if (total <= 10) {
          expect(await page.locator(`h2#${id} + .intro + .ledger + button.show-all`).count()).toBe(0)
          continue
        }
        await page.locator(`h2#${id} + .intro + .ledger + button.show-all`).first().click()
        expect(await sectionRows(page, id).count()).toBe(total)
      }
    })
  })

  it('opens the Friction Ledger section that holds a cluster a link points at', async () => {
    let hidden = ''
    await withRendered('/t/journal/current/frictions?days=90', async (page) => {
      for (const id of LEDGER_SECTIONS) {
        if (await sectionTotal(page, id) <= 10) continue
        await page.locator(`h2#${id} + .intro + .ledger + button.show-all`).first().click()
        hidden = (await sectionRows(page, id).nth(10).getAttribute('id')) ?? ''
        return
      }
    })
    if (!hidden) return // no section is long enough to hide a cluster; like the ribbon test, a no-op on a content-poor ledger
    expect(hidden).toMatch(/^cluster-/)
    await withRendered(`/t/journal/current/frictions?days=90#${hidden}`, async (page) => {
      await page.locator(`#${hidden}`).waitFor({ state: 'visible' })
    })
  })

  // The browser starts the next Tab at the fragment target only if it was in the HTML at load (#4599).
  it('goes on from a linked Friction Ledger cluster that "Show all" hid, even after the on-mount re-rank', async () => {
    await withRendered('/t/journal/current/frictions?days=90', async (page) => {
      // A later client clock moves the window past the server's, so the ledger re-ranks on mount.
      for (const later of [0, 30]) {
        await page.clock.setFixedTime(Date.now() + later * 86_400_000)
        await page.goto(url('/t/journal/current/frictions?days=90'), { waitUntil: 'hydration' })
        let hidden = ''
        for (const id of LEDGER_SECTIONS) {
          if (await sectionTotal(page, id) <= 10) continue
          await page.locator(`h2#${id} + .intro + .ledger + button.show-all`).click()
          hidden = (await sectionRows(page, id).nth(10).getAttribute('id'))!
          break
        }
        if (!hidden) continue // content-poor ledger: nothing is hidden
        await page.goto('about:blank')
        await page.goto(url(`/t/journal/current/frictions?days=90#${hidden}`), { waitUntil: 'hydration' })
        await page.locator(`#${hidden}`).waitFor({ state: 'visible' })
        await page.keyboard.press('Tab')
        expect(await page.evaluate(() => document.activeElement?.closest('.ledger > li')?.id), `${later} days on`).toBe(hidden)
      }
    })
  })

  it('keeps the chip and both "Show all" lists of the Ideas page across Back', async () => {
    const top = currentIdeaTrigger()
    if (!top) return
    await withRendered('/t/journal/current/ideas', async (page) => {
      const chip = page.locator('.trigger-chips button', { hasText: top.trigger })
      await chip.click()
      const more = page.locator('button.show-all')
      while (await more.count()) await more.first().click()
      await page.locator('#ideas-list a.src:visible').first().click()
      await page.waitForURL('**/t/journal/current#session-*')
      await page.goBack()
      await page.waitForURL((u) => u.pathname.endsWith('/ideas'))
      await chip.waitFor()
      expect(await chip.getAttribute('aria-pressed')).toBe('true')
      expect(await more.count()).toBe(0)
      // Dropping the choice drops its parameter, and the hash stays.
      await page.goto(url('/t/journal/current/ideas?trigger=gone#learnings-h'), { waitUntil: 'hydration' })
      const all = page.locator('.trigger-chips button').first()
      expect(await all.getAttribute('aria-pressed')).toBe('true')
      await chip.click()
      await all.click()
      expect(page.url()).toBe(url('/t/journal/current/ideas#learnings-h'))
    })
  })

  // "other (no trigger)" has an empty key, so it needs a URL value of its own (#4583).
  it('keeps the "other (no trigger)" chip in the URL', async () => {
    for (const space of ['current', 'archived']) {
      let found = false
      await withRendered(`/t/journal/${space}/ideas`, async (page) => {
        const chip = page.locator('.trigger-chips button', { hasText: 'other (no trigger)' })
        found = await chip.count() > 0
        if (!found) return
        await chip.click()
        await page.waitForURL(/\?trigger=none$/)
        await page.goto(page.url(), { waitUntil: 'hydration' })
        expect(await chip.getAttribute('aria-pressed')).toBe('true')
      })
      if (found) return
    }
  })

  it('says "Copied" or "Couldn\'t copy" beside a copy button and announces it', async () => {
    const cases = [
      { route: '/t/journal/current/ideas', button: '.note-copy', label: '.copy-status' },
      { route: '/t/journal/current', button: '.head-copy button', label: '.flash' },
    ]
    for (const { route, button, label } of cases) {
      await withRendered(route, async (page) => {
        for (const [script, text] of [['async () => {}', 'Copied'], ['async () => { throw new Error() }', "Couldn't copy"]]) {
          await page.evaluate(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: ${script} } })`)
          await page.locator(button).first().click()
          await page.locator(label, { hasText: text }).waitFor()
          expect(await page.getByRole('status').filter({ hasText: text }).count()).toBe(1)
          await page.locator(label).waitFor({ state: 'detached' })
        }
      })
    }
  })

  it('says what is missing when an archived or qa hash names nothing', async () => {
    const total = readdirSync(join(repoRoot, ARCHIVED_SESSIONS_DIR)).filter((f) => f.endsWith('.yml')).length
    const notice = (page: Page) => page.locator('.hash-miss')
    await withRendered('/t/journal/qa', async (page) => {
      expect(await notice(page).textContent()).toBe('')
      for (const [hash, text] of [['#session-swept', 'No session log here matches that link.'], ['#digest-2000-01-01', 'No Digest for that date is here.']]) {
        await page.evaluate((h) => { location.hash = h }, hash!)
        await page.getByRole('status').filter({ hasText: text }).waitFor()
      }
      await page.evaluate(() => { location.hash = '' })
      await expect.poll(() => notice(page).textContent()).toBe('')
      // A router link drops the hash without a `hashchange`.
      await page.evaluate(() => { location.hash = 'session-swept' })
      await notice(page).filter({ hasText: 'No session log' }).waitFor()
      await page.locator('.space-toggle a[aria-current="page"]').click()
      await expect.poll(() => notice(page).textContent()).toBe('')
    })
    if (total <= JOURNAL_SESSIONS_LOADED) return
    await withRendered('/t/journal/archived#session-swept', async (page) => {
      await notice(page).filter({ hasText: `That session log isn't here. This page shows the newest ${JOURNAL_SESSIONS_LOADED} of ${total}.` }).waitFor()
    })
  })

  it('hydrates the sub pages with no unresolved components', async () => {
    await expectCleanHydration('/t/journal/current/routines')
    await expectCleanHydration('/t/journal/current/skills')
    await expectCleanHydration('/t/journal/current/ideas')
    await expectCleanHydration('/t/journal/current/frictions')
  })

  // When a real `external: true` session (ADR-0009) is currently
  // within the 7-day retention window, assert its card carries the
  // "external" marking (ribbon + `.card.external`) and an ordinary
  // session's card does not, so `SessionCardView.external` can't silently
  // default `true` for every card. External sessions are rare (only
  // created when a fork PR lands) and aren't exempt from the retention
  // sweep, so the positive half degrades to a no-op on a day with none in
  // `current` — the negative half (no false positive on an ordinary
  // session) still runs unconditionally.
  it('marks only the externally-authored session with the "external" ribbon', async () => {
    const html = await $fetch('/t/journal/current')
    const { external, ordinary } = currentSessionGoals()

    if (external) {
      expect(html).toContain('class="ribbon"')
      const externalGoalIdx = html.indexOf(external)
      expect(externalGoalIdx).toBeGreaterThan(-1)
      const externalCardStart = html.lastIndexOf('<article', externalGoalIdx)
      expect(html.slice(externalCardStart, externalGoalIdx)).toMatch(/class="card[^"]*\bexternal\b/)
    }

    const ownGoalIdx = html.indexOf(ordinary)
    expect(ownGoalIdx).toBeGreaterThan(-1)
    const ownCardStart = html.lastIndexOf('<article', ownGoalIdx)
    expect(html.slice(ownCardStart, ownGoalIdx)).not.toMatch(/class="card[^"]*\bexternal\b/)
  })

  // Digests expand inline on the landing (like the session cards): the body is
  // preloaded for zero-request expansion, and the standalone page route still works.
  it('shows daily digests inline and keeps the digest route', async () => {
    const newest = digestDates().at(-1)!
    const html = await $fetch('/t/journal/current')
    expect(html).toContain('Daily digests')
    expect(html).toContain('id="digests"')
    expect(await $fetch('/')).toContain('href="/t/journal/current"') // the homepage Journal tile's button
    expect(html).toContain(digestBodySnippet(newest)) // the Digest body, preloaded inline
    const digest = await $fetch(`/t/journal/current/digests/${newest}`)
    expect(digest).toMatch(/<h1[ >]/) // the standalone route still renders
  })

  // The landing's guide list links the newest digest and newest session by anchor,
  // so a new day or session moves the links with no content edit (#3386).
  it('links the landing list to the newest digest and session cards', async () => {
    const html = await $fetch<string>('/t/journal/current')
    const list = /<section class="intro[^"]*"[^>]*>([\s\S]*?)<\/section>/.exec(html)![1]!
    const hrefs = [...list.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!)
    const firstCard = /<article id="(session-[^"]*)"/.exec(html)![1]!
    expect(hrefs).toEqual([
      `#digest-${digestDates().at(-1)!}`,
      `#${firstCard}`,
      ...['skills', 'frictions', 'ideas', 'routines'].map((p) => `/t/journal/current/${p}`),
    ])
  })

  // Standalone Document pages (#25) must render in the journal theme via the
  // Tenant's own `[space]/[...slug]` override, NOT fall through to the Platform's
  // unstyled catch-all. Assert the `.jd` wrapper + breadcrumb are present so it
  // can't silently regress to the generic renderer.
  it('renders standalone journal documents in the Tenant theme', async () => {
    const newest = digestDates().at(-1)!
    for (const url of ['/t/journal/current/history', `/t/journal/current/digests/${newest}`]) {
      const html = await $fetch(url)
      expect(html).toMatch(/class="jd[\s"]/) // themed wrapper, not system-ui catch-all
      expect(html).toContain('aria-label="Breadcrumb"')
      expect(html).toContain('jd-prose')
      expect(html).not.toMatch(/No document at <code[\s>]/)
    }
  })

  // The retention sweep moves old Digests to `archived`, so their `current`
  // address follows them (#4330).
  it('redirects a swept Digest address to the archived page, and no other miss', async () => {
    const date = digestDates(ARCHIVED_DIGESTS_DIR).at(-1)!
    const from = `/t/journal/current/digests/${date}`
    const to = `/t/journal/archived/digests/${date}`
    await expectRedirect(from, to)
    await expectRedirect(from, to) // the second answer comes from the page cache
    const nowhere = await fetch('/t/journal/current/digests/2000-01-01')
    expect(nowhere.status).toBe(404)
    expect(new URL(nowhere.url).pathname).toBe('/t/journal/archived/digests/2000-01-01')
    expect((await fetch('/t/journal/current/no-such-page', { redirect: 'manual' })).status).toBe(404)
  })

  it('redirects a swept Digest address on in-app navigation', async () => {
    const date = digestDates(ARCHIVED_DIGESTS_DIR).at(-1)!
    await withRendered('/t/journal/current/history', async (page, requests) => {
      // What a NuxtLink click does; no page is sure to link a swept day.
      await page.evaluate((to) => {
        type App = Element & { __vue_app__: { config: { globalProperties: { $router: { push(to: string): void } } } } }
        document.querySelector<App>('#__nuxt')!.__vue_app__.config.globalProperties.$router.push(to)
      }, `/t/journal/current/digests/${date}`)
      await page.waitForURL(`**/t/journal/archived/digests/${date}`)
      await page.locator('.digest-nav').waitFor()
      // Payloads alone served it: no content database in the browser (ADR-0028).
      expect(requests.filter((r) => r.includes('__nuxt_content'))).toEqual([])
      await page.goBack() // the dead address leaves no history entry
      await page.waitForURL('**/t/journal/current/history')
    })
  })

  // The on-ramp pages end in a numbered step, in the landing's card order.
  it('ends each on-ramp page with a numbered Read-next step', async () => {
    const landing = await $fetch<string>('/t/journal/current')
    expect(landing).toContain('href="/t/glassbox/guide"')
    expect(landing).toContain('Start here · 1 of 2')
    expect(landing).toContain('Start here · 2 of 2')
    const last = await $fetch('/t/journal/current/history')
    expect(last).toContain('Start here · 2 of 2')
    expect(last).toContain('back to the Journal')
    const digest = await $fetch(`/t/journal/current/digests/${digestDates().at(-1)!}`)
    expect(digest).not.toContain('Start here ·')
  })

  // The archived Space's Document routes are served by the SAME themed override
  // (not the generic catch-all) AND stay isolated: `/t/journal/archived/history`
  // has no document, so it renders a *themed* 404 and must not leak
  // `current`'s history body.
  it('serves archived Document routes themed and isolated', async () => {
    const res = await fetch('/t/journal/archived/history')
    expect(res.status).toBe(404)
    const html = await res.text()
    expect(html).toMatch(/class="jd[\s"]/) // themed override reaches archived
    expect(html).toContain('aria-label="Breadcrumb"')
    expect(html).toMatch(/No document at <code[\s>]/) // no such doc in archived
    expect(html).not.toContain('describes Terrarium as it stands') // did NOT leak current/history
  })

  // The archived Space dashboard must render cleanly on the same component
  // as `current` — no crash, no fallthrough to a not-found. Once
  // .agents/skills/digest/scripts/archive-journal-content.ts moves real sessions/digests in,
  // `archived` is no longer reliably empty, so this doesn't assert the
  // specific empty-state copy anymore (that would need a synthetic/mocked
  // fixture — this repo has no component-test infra for that yet).
  it('renders the archived Space dashboard without erroring', async () => {
    const html = await $fetch<string>('/t/journal/archived')
    expect(html).toContain('Recent activity')
    expect(html).not.toContain('class="onramp"') // no own doors, so no Glass Box card either
  })

  it('loads at most JOURNAL_SESSIONS_LOADED sessions and says when it filters', async () => {
    const total = readdirSync(join(repoRoot, ARCHIVED_SESSIONS_DIR)).filter((f) => f.endsWith('.yml')).length
    const html = await $fetch<string>('/t/journal/archived')
    const shown = Math.min(total, JOURNAL_SESSIONS_LOADED)
    expect(html.match(/<article [^>]*class="card[\s"]/g)?.length ?? 0).toBe(shown)
    if (total > JOURNAL_SESSIONS_LOADED) expect(html).toContain(`newest ${shown} of ${total} session logs`)
  })

  it('puts the KPI tiles first on current, and the Frictions chart just above the sessions', async () => {
    const html = await $fetch<string>('/t/journal/current')
    const marks = ['class="masthead', 'class="tiles-headline', 'class="tiles"', 'class="onramp"',
      'class="intro-lead', 'class="intro ', 'id="digests"', 'id="trend-h"', 'id="session-log"']
    const at = marks.map((m) => html.indexOf(m))
    expect(at.every((i) => i >= 0), JSON.stringify(Object.fromEntries(marks.map((m, i) => [m, at[i]])))).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
  })

  it('makes each KPI tile one link to the page behind its number', async () => {
    const html = await $fetch<string>('/t/journal/current')
    const tiles = /<section class="tiles"[^>]*>([\s\S]*?)<\/section>/.exec(html)![1]!
    const hrefs = [...tiles.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => m[1]!.replace('/t/journal/current#', '#'))
    expect(hrefs).toEqual(['#session-log', ...['frictions', 'routines', 'ideas', 'skills'].map((p) => `/t/journal/current/${p}`)])
    expect(html).not.toContain('PRs referenced')
  })

  it('opens a KPI stat tooltip on tap without following the tile link, and closes it on a tap elsewhere', async () => {
    const route = '/t/journal/current'
    await withRendered(route, async (page) => {
      const stat = page.locator('.tiles .stat').first()
      const tip = page.locator('.tiles [role="tooltip"]').first()
      await stat.click()
      expect(new URL(page.url()).pathname).toBe(route)
      expect(await tip.isVisible()).toBe(true)
      await page.locator('h1').click()
      expect(await tip.isVisible()).toBe(false)
    })
  })

  // Tips share one spot and the later paints on top, so a lingering one would hide this one.
  it('switches at once to the tooltip of an earlier stat on the same row', async () => {
    await withRendered('/t/journal/current', async (page) => {
      const band = page.locator('.tiles .stats').nth(1)
      await band.locator('.stat').nth(3).hover()
      await band.locator('.stat').nth(2).hover()
      expect(await band.locator('[role="tooltip"]:visible').count()).toBe(1)
    })
  })

  // The tip sits above the first row, so the pointer crosses that row's stats to reach it.
  it('lets the pointer move from a wrapped second-row stat onto its own tooltip', async () => {
    await withRendered('/t/journal/current', async (page) => {
      await page.setViewportSize({ width: 390, height: 844 })
      // Wrap the last stat whatever today's counts and fonts give.
      await page.addStyleTag({ content: '.tiles .stats > span:last-child { flex-basis: 100% }' })
      const band = page.locator('.tiles .stats').first()
      const stat = band.locator('.stat').last()
      const tip = band.locator('[role="tooltip"]').last()
      await stat.hover()
      const [s, t] = [(await stat.boundingBox())!, (await tip.boundingBox())!]
      await page.mouse.move(s.x + s.width / 2, t.y + t.height / 2, { steps: 10 })
      await page.waitForTimeout(600) // outlast the linger: the hovered tip itself must stay
      expect(await tip.isVisible()).toBe(true)
      expect(await band.locator('[role="tooltip"]:visible').count()).toBe(1)
    })
  })

  it('names each KPI stat "label: value" and each kind chip for the filter it applies', async () => {
    await withRendered('/t/journal/current', async (page) => {
      await page.locator('.tiles .stat').first().waitFor()
      const stat = page.getByRole('button', { name: /^interactive: \d+$/ })
      expect(await stat.count()).toBe(1)
      expect(await page.getByRole('button', { name: /^Show interactive sessions \(\d+\)$/ }).count()).toBe(1)
    })
  })

  it('shows no KPI tiles or Frictions chart on archived', async () => {
    // Markup only: the serialized payload carries session-log text, which may quote the chart title.
    const html = (await $fetch<string>('/t/journal/archived')).replace(/<script[\s\S]*?<\/script>/g, '')
    expect(html).not.toContain('class="tiles')
    expect(html).not.toContain('Frictions per session, by day')
    expect(html).toContain('Recent activity')
  })

  // Both feeds are one page-wide accordion: opening a session card collapses an
  // already-open digest (and vice versa), so at most one item is ever expanded.
  it('keeps a single item open across both feeds (accordion)', async () => {
    const route = '/t/journal/current'
    await withRendered(route, async (page) => {
      // The digest body ships only in the useAsyncData payload until a click mounts
      // it (the accordion defaults closed), so a click must make it visible.
      // Wait out the digest's pin so the card doesn't move under the click (issue #2231).
      expect(await page.locator('.digest-body').count()).toBe(0) // collapsed: not mounted
      await openAndAwaitPin(page, page.locator('.digest .drow').first(), page.locator('.digest-body').first())
      expect(await page.locator('.digest-body').count()).toBe(1)
      // Opening a session card must collapse the open digest. Click the head
      // via its `.goal` heading — never `.head` itself: a real click aims at
      // the target's bounding-box CENTER, and the head's center is content-
      // shaped — one session log with enough PR chips and skill names wrapped
      // `.foot` tall enough that the center landed on a PR chip, whose
      // @click.stop suppressed the toggle and navigated the page to GitHub,
      // redding the gate as a silent 30s timeout (issue #768). `.goal` is
      // schema-required on every card and never interactive.
      const head = page.locator('.feed .card .head').first()
      await head.locator('.goal').click()
      // Fail fast and attributably if the click ever stops toggling again:
      // the toggle flips aria-expanded on the head within a frame, and a
      // click that landed on a link navigates the page off the route.
      await expect.poll(() => head.locator('.goal button').getAttribute('aria-expanded')).toBe('true')
      expect(
        new URL(page.url()).pathname,
        'the head click navigated the page instead of toggling the card (issue #768)',
      ).toBe(route)
      await page.locator('.feed .card .detail').first().waitFor({ state: 'visible' })
      await expect.poll(() => page.locator('.digest-body').count()).toBe(0)
      expect(await page.locator('.feed .card.open').count()).toBe(1)
    })
  })

  it('keeps the open digest after browser Back', async () => {
    await withRendered('/t/journal/current', async (page) => {
      await openAndAwaitPin(page, page.locator('.digest .drow').first(), page.locator('.digest-body').first())
      const opened = page.url()
      await page.locator('a[href="/t/journal/current/skills"]').first().click()
      await page.waitForURL(/\/skills$/)
      await page.goBack()
      await page.locator('.digest-body').first().waitFor()
      expect(page.url()).toBe(opened)
    })
  })

  it('filters the Recent activity cards by session kind', async () => {
    await withRendered('/t/journal/current', async (page) => {
      const shown = () => page.locator('.feed .card:visible').count()
      expect(await shown()).toBeLessThanOrEqual(10)
      const chips = page.locator('.kind-chip')
      expect(await chips.count()).toBeGreaterThan(2)
      await chips.last().click()
      const n = Number((await page.locator('.kind-chip[aria-pressed="true"]').textContent())!.match(/\d+/)![0])
      expect(await shown()).toBe(Math.min(10, n))
      await page.getByRole('button', { name: /^Show every session \(\d+\)$/ }).click()
      expect(await page.locator('.kind-chip[aria-pressed="true"]').textContent()).toMatch(/^\s*All/)
    })
  })

  // The regression guard for issue #768's actual mechanism. What looked like
  // "an oversized log's card never renders its detail" was the accordion
  // test's real click landing on content: a click aims at its target's
  // bounding-box center, the head's center position is a function of how the
  // log's PR chips and skill names wrap, and for one 11.3KB log it fell on a
  // PR chip — a link that swallows the toggle (@click.stop) and navigates
  // away. The expand transition itself handles a panel that tall (both
  // scroll-pin tests open the same card and its detail becomes visible).
  //
  // So the guard is not "an oversized document opens" — any document opens
  // once the click lands on the toggle — but that the designated click
  // target (`.goal`) stays hit-testable on EVERY card in the live feed, no
  // matter what shape future logs take. Playwright's own click hit-test is
  // reproduced per card (scroll to it, elementFromPoint at the goal's
  // center), so a card whose goal a link or overlay would intercept fails
  // here by name instead of as a silent 30s waitFor timeout.
  it('keeps every session card head clickable at its goal, whatever the log size (issue #768)', async () => {
    const route = '/t/journal/current'
    await withRendered(route, async (page) => {
      expect(await page.locator('.feed .card .head .goal').count()).toBeGreaterThan(0)
      const intercepted = await page.evaluate(() => {
        const bad: string[] = []
        for (const goal of document.querySelectorAll('.feed .card .head .goal')) {
          // Recent activity collapses to the newest 10 by default (v-show,
          // not v-if, so a collapsed card still ships in SSR HTML) — its
          // goal is offscreen/zero-size until "Show all" is clicked, so it
          // has no meaningful hit-test target yet and isn't this guard's concern.
          if ((goal.closest('.card') as HTMLElement | null)?.offsetParent === null) continue
          goal.scrollIntoView({ block: 'center' })
          const r = goal.getBoundingClientRect()
          const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          if (at !== goal && !goal.contains(at)) {
            const card = goal.closest('.card')
            bad.push(`${card?.id ?? '(no id)'}: goal center hits <${at?.tagName.toLowerCase()} class="${(at as HTMLElement | null)?.className ?? ''}">`)
          }
        }
        return bad
      })
      expect(intercepted, `cards whose toggle target is covered:\n${intercepted.join('\n')}`).toEqual([])
    })
  })

  // Opening an item must not move it on screen: the click didn't move the
  // user's eye, so the item they just acted on shouldn't jump. Park a card
  // mid-viewport (nothing else is open, so nothing above it can reflow when
  // it opens its own body below itself) and assert its top holds.
  it('holds a newly opened item at its pre-click viewport position', async () => {
    const route = '/t/journal/current'
    await withRendered(route, async (page) => {
      const card = page.locator('.feed .card').first()
      const id = (await card.getAttribute('id'))!
      // Park the card deep in the viewport, then measure `before` (openAndAwaitPin
      // opens without a scroll, so it matches the app's pin baseline).
      await parkItemAt(page, id, PARK_TOP_PX)
      const before = await geometryOf(page, id)
      // With no sibling reflowing above it, opening must leave the card's top put.
      const pin = await openAndAwaitPin(
        page,
        card.locator('.head'),
        page.locator('.feed .card.open .detail').first(),
      )
      const after = await geometryOf(page, id)
      const evidence = pinEvidence({ before, after, pin })

      expect(Math.abs(before.top - PARK_TOP_PX), `park was not reproducible${evidence}`)
        .toBeLessThan(PARK_PRECISION_PX)
      // Precondition: this case's whole point is that nothing above the card
      // moves, so the card's own document offset must be unchanged.
      expect(Math.abs(after.docTop - before.docTop), `content above the card reflowed${evidence}`)
        .toBeLessThan(1)
      expect(after.top, `card did not hold its position${evidence}`).toBeGreaterThan(before.top - HOLD_TOLERANCE_PX)
      expect(after.top, `card did not hold its position${evidence}`).toBeLessThan(before.top + HOLD_TOLERANCE_PX)
    })
  })

  // The accordion is one-at-a-time, so opening this session card collapses an
  // already-open digest ABOVE it, shrinking the page above the card. Assert the
  // just-clicked card's own top still holds at its pre-click position — the
  // sibling's collapse is exactly what the counter-scroll must absorb.
  //
  // The test proves the scenario exists rather than assuming it: it measures how
  // far the collapse moved the card in DOCUMENT space (which no counter-scroll
  // can hide) and fails unless that clears DOUBLE the tolerance, i.e. if a
  // passing run would prove nothing (issue #750). Double, not 1×, so the premise
  // and the hold can't both be satisfied marginally — at 1× a displacement a
  // pixel over tolerance would satisfy the premise while a fully-broken pin
  // missed the hold by a pixel. The real displacement is several hundred px, so
  // the margin is ample.
  it('holds the clicked item at its pre-click position when a sibling above it collapses', async () => {
    const route = '/t/journal/current'
    await withRendered(route, async (page) => {
      await page.setViewportSize({ width: 900, height: 720 })
      await page.addStyleTag({ content: DISABLE_SCROLL_ANCHORING })
      // Setup: open the digest that will later collapse. This open starts a pin of
      // its own, which openAndAwaitPin waits out before anything below is measured.
      await openAndAwaitPin(
        page,
        page.locator('.digest .drow').first(),
        page.locator('.digest-body').first(),
      )

      // The pin settles before the digest's content renders or its height
      // transition ends, so wait for both: an unfinished open measures only
      // the body's 1rem padding-bottom (16px) and fails the premise (#2551).
      await page.locator('.digest-body > *').first().waitFor({ state: 'visible' })
      await page.waitForFunction(
        () => !(document.querySelector('.digest-body-clip') as HTMLElement | null)?.style.height,
      )

      const card = page.locator('.feed .card').first()
      const id = (await card.getAttribute('id'))!
      const siblingHeight = await page.evaluate(() => {
        const clip = document.querySelector('.digest-body-clip')
        return clip ? clip.getBoundingClientRect().height : 0
      })
      // Park deep in the viewport, measure `before` — opened without a scroll,
      // see the previous test.
      await parkItemAt(page, id, PARK_TOP_PX)
      const before = await geometryOf(page, id)
      // The pin settles only after both this card's expand and the sibling's
      // collapse above it finish — so waiting on it also waits out the reflow.
      const pin = await openAndAwaitPin(
        page,
        card.locator('.head'),
        page.locator('.feed .card.open .detail').first(),
      )
      await page.locator('.digest-body').first().waitFor({ state: 'detached' })
      expect(await page.locator('.digest-body').count()).toBe(0) // sibling digest collapsed
      const after = await geometryOf(page, id)
      // How far the collapse moved the card with no counter-scroll applied.
      const displacement = before.docTop - after.docTop
      const evidence = pinEvidence({ before, after, pin, siblingHeight, displacement })

      expect(Math.abs(before.top - PARK_TOP_PX), `park was not reproducible${evidence}`)
        .toBeLessThan(PARK_PRECISION_PX)
      expect(
        displacement,
        `premise no longer holds: the sibling's collapse displaced the card by only ${displacement}px, `
        + `not clear of the ±${HOLD_TOLERANCE_PX}px tolerance by the required margin (need >${2 * HOLD_TOLERANCE_PX}px) `
        + `— this guard would pass, or all but pass, with the pin removed${evidence}`,
      ).toBeGreaterThan(2 * HOLD_TOLERANCE_PX)
      expect(pin.scrolls, `the pin issued no counter-scroll, so nothing was compensated${evidence}`)
        .toBeGreaterThan(0)
      expect(pin.clipped, `a counter-scroll target was clamped at the page top — park the card deeper${evidence}`)
        .toBe(false)
      expect(after.top, `card did not hold its position${evidence}`).toBeGreaterThan(before.top - HOLD_TOLERANCE_PX)
      expect(after.top, `card did not hold its position${evidence}`).toBeLessThan(before.top + HOLD_TOLERANCE_PX)
    })
  })

  // Deep-linking: loading the page with an item's anchor as the URL hash opens
  // that item on the client (the server never sees the fragment) AND scrolls it
  // into the viewport. Targets the oldest Digest still on `current` (read live,
  // not hardcoded — .agents/skills/digest/scripts/archive-journal-content.ts ages old dates out) —
  // it's last in the list, so it's below the fold on load, and the assertion
  // that `window.scrollY` actually moved proves the target genuinely needed
  // scrolling rather than being coincidentally already visible. The `<li>`'s id
  // is the anchor, so the deep-linked digest body is scoped by id here.
  it('opens the item named in the URL hash on load and scrolls it into view (deep-link)', async () => {
    const oldest = digestDates()[0]!
    const anchorId = `digest-${oldest}`
    const route = `/t/journal/current#${anchorId}`
    await withRendered(route, async (page) => {
      const body = page.locator(`#${anchorId} .digest-body`)
      await body.waitFor({ state: 'visible' })
      expect(await body.isVisible()).toBe(true)
      // Poll past the (async, possibly animated) scroll: the row's top edge
      // must settle within the viewport.
      await expect
        .poll(() =>
          page.evaluate((id) => {
            const el = document.getElementById(id)
            if (!el) return false
            const { top } = el.getBoundingClientRect()
            return top >= 0 && top <= window.innerHeight
          }, anchorId),
        )
        .toBe(true)
      // The target must have genuinely required scrolling — otherwise this
      // test would silently stop exercising the scroll-into-view behavior it
      // exists to cover (e.g. if a future retention change left `current`
      // with so few digests the oldest is already visible on load).
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    })
  })

  // A card past the first 10 is the last one shown, so the page is too short to
  // bring it to the top until its panel has expanded (#4367).
  it('lands a deep link to a card past the first 10 at the top, once it has expanded', async () => {
    const html = await $fetch<string>('/t/journal/current')
    const id = [...html.matchAll(/<article id="(session-[^"]*)"/g)][10]![1]!
    await withRendered(`/t/journal/current#${id}`, async (page) => {
      await page.locator(`#${id} .detail`).waitFor({ state: 'visible' })
      await expect
        .poll(() => page.evaluate((itemId) => {
          const { top } = document.getElementById(itemId)!.getBoundingClientRect()
          const atBottom = window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 1
          // 24px is the card's scroll margin.
          return Math.abs(top - 24) <= 2 || (atBottom && top > 0 && top < 24)
        }, id))
        .toBe(true)
    })
  })

  // The retention sweep moves old Digests and sessions to `archived` (#4367).
  it('sends a swept Digest or session hash on current to archived, leaving no history entry', async () => {
    const date = digestDates(ARCHIVED_DIGESTS_DIR).at(-1)!
    await withRendered('/t/journal/current/history', async (page) => {
      for (const hash of [`#digest-${date}`, '#session-swept']) {
        await page.goto(url(`/t/journal/current${hash}`), { waitUntil: 'hydration' })
        await page.waitForURL(`**/t/journal/archived${hash}`)
        if (hash === `#digest-${date}`) await page.locator(`#digest-${date} .digest-body`).waitFor({ state: 'visible' })
        await page.goBack()
        await page.waitForURL('**/t/journal/current/history')
      }
      // `#session-log` is the feed itself; another kind of miss, and one on `archived`, stay put.
      for (const route of ['/t/journal/current#session-log', '/t/journal/current#nope', '/t/journal/archived#session-swept']) {
        await page.goto(url(route), { waitUntil: 'hydration' })
        await page.waitForTimeout(1000) // nothing to await when nothing should happen
        expect(page.url()).toBe(url(route))
      }
    })
  })

  // The archived Space groups Digests under UTC month headings: the newest month open, the rest
  // closed but still in the HTML, and a link into a closed month opens it.
  it('groups archived Digests by month and opens a closed month for a deep link', async () => {
    const dates = digestDates(ARCHIVED_DIGESTS_DIR)
    const oldest = dates[0]!
    expect(oldest.slice(0, 7)).not.toBe(dates.at(-1)!.slice(0, 7)) // else nothing is closed to open
    const html = await $fetch<string>('/t/journal/archived')
    expect(html).toContain(`id="digest-${oldest}"`) // a closed month's rows still ship
    expect(html).not.toMatch(/Show all \d+ digests/) // no Show-all fold here
    const route = `/t/journal/archived#digest-${oldest}`
    await withRendered('/t/journal/archived', async (page) => {
      const heads = page.locator('.mhead button')
      expect(await heads.first().getAttribute('aria-expanded')).toBe('true')
      expect(await heads.last().getAttribute('aria-expanded')).toBe('false')
      expect(await page.locator(`#digest-${oldest}`).isVisible()).toBe(false)
    })
    await withRendered(route, async (page) => {
      await page.locator(`#digest-${oldest} .digest-body`).waitFor({ state: 'visible' })
      expect(await page.locator('.mhead button').last().getAttribute('aria-expanded')).toBe('true')
    })
  })

  // The open item is mirrored to the URL hash so it can be shared, and the hash
  // clears when the item is collapsed — the two halves of the deep-link contract.
  it('mirrors the open item to the URL hash and clears it on collapse', async () => {
    const route = '/t/journal/current'
    await withRendered(route, async (page) => {
      const firstRow = page.locator('.digest .drow').first()
      await firstRow.click()
      await page.locator('.digest-body').first().waitFor({ state: 'visible' })
      await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#digest-/)
      await firstRow.click() // collapse
      await expect.poll(() => page.evaluate(() => location.hash)).toBe('')
    })
  })
})
