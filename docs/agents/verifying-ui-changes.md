# Verifying UI changes

Goal: see the change work in the rendered page before you commit. A passing
test, a string in the HTML or a glance at a screenshot is not proof: the HTML
carries the `useAsyncData` payload, so text can match that the page never shows.

## Tools

Run `pnpm exec tsx scripts/ui/<file>.ts` (flags: each script's `USAGE`).

- **The deployed site (terrarium.feffef.de) is usually blocked in cloud
  sessions.** Check a local build: `pnpm build`, then `preview.ts`.
- **One screenshot:** `preview.ts shot <route> <out.png>` shoots the production
  build (a `#anchor` scrolls to it).
- **A page review:** `preview.ts review <route> <out-dir>`, desktop and mobile
  in light and dark.
- **Several shots:** `preview.ts start` once (`--dev` for samples),
  `screenshot.ts <url> <out.png>` per shot, then `preview.ts stop <pid>`.
- **`--dev`** needs no build and suits samples for the owner; after an edit,
  curl the URL until 200 and wait for HMR before you reshoot. It can serve stale code or CSS, never
  hydrate or time out cold, compiles routes on demand and its DevTools badge can
  cover content: for a diagnosis or a trusted shot, build. Vue's dev warnings
  (hydration mismatches too) show only under `--dev`: read the console there.
- **One in-page value** (computed style, bounding rect): `eval-in-page.ts`,
  before an ad-hoc script.
- **A click or other interaction:** a `playwright-core` script in `.throwaway/`
  that uses `launchChromium()` from `scripts/lib/chromium.ts`. Pass
  `page.evaluate` a **string**: a function throws `__name is not defined`.

## What a screenshot can't show

- **Colour, tint, scheme or a missing style** (a grey passes for a tint): read the
  computed value with `eval-in-page.ts` before you report the fix or accept a
  subagent's "green", and pin it with an e2e assert. Before you show a colour
  sample, compute its WCAG contrast in each scheme on every background it lands
  on, translucent overlays included.
- **Text fitting a fixed width:** this Linux build's fallback fonts are narrow.
  Force DejaVu Serif or Sans Mono, compare `scrollWidth` with `clientWidth`,
  and ideally pin it with an e2e assert.
- **Sticky or scroll-dependent layout:** scroll, then assert bounding boxes.

## The sharp edges

- `isVisible()` is true off-screen; compare `getBoundingClientRect()` with the
  viewport.
- `locator.click()` scrolls first, so geometry around a click is post-scroll:
  when it matters, call `scrollIntoViewIfNeeded()` yourself first.
- `screenshot({ clip })` below the fold needs `fullPage: true`.
- Set a mobile width through the driver's `viewport`, not `--window-size`
  (#575). Desktop Chromium ignores `<meta name="viewport">`.
- An early frame may lack client-only content: use
  `preview.ts shot --wait-for <selector>`.
- `<ClientOnly>` renders its slot after the parent's `onMounted`: `watch` the
  ref with `{ immediate: true }`.
- A component's narrow-screen rules may sit in the layer's `theme.css`: grep the
  repo before you rename a class (#1434). A parent's scoped class also styles a
  child's root (#1522).
- An equal-specificity rule in `@media` loses to a later base rule: put the
  override after it (#1312).
- A fade positioned inside a scroller scrolls away: put `mask-image` on the
  scroller (#1476).
- CSS can't change an SVG `viewBox`: crop it from JS with `matchMedia` (#1494).
- Headless Chromium can't reproduce banding some phone GPUs show on a
  translucent full-page background; prefer opaque (#1506).

## Before you commit

- **A repro passes but the live app doesn't:** render the computed value into the
  DOM first; it tells a stale build from a logic bug.
- **An e2e failure is "pre-existing" only** if the full `pnpm test:e2e` shows it
  on `origin/main` and on your branch, never a `-t`-filtered run (#907; rebuild
  rules: `tests/README.md`).
- **A Space landing may be a custom `.vue` page**, so editing `index.md` may not
  change it: check the layer's `app/pages/` and its
  glossary's "What lives where".
- **Before a `display: none` rule,** check what it hides. If it is the only
  rendering of real data at that breakpoint, say in the PR why, or where it
  reappears.

Nuxt-layer render gotchas: `docs/agents/tenant-layers.md`; auto-imports and
aliases: `.claude/rules/tenant-layers.md`.
