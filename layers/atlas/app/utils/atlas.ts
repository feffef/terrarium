// Pure presentation logic for the Atlas layer — rarity marks, the food-web
// relationship model (#70/#71), activity-rhythm geometry (#73), and color-
// signature CSS. Split out of the SFCs so the fiddly, correctness-sensitive parts
// (reverse-edge derivation, band math) are unit-testable without Nuxt, matching
// the journal Tenant's `utils/dashboard` pattern. Nuxt-free on purpose: the SFCs
// pass plain data in.
import type { Span } from './almanac'

// ── Rarity (#69) ─────────────────────────────────────────────────────────────
export type Rarity = 'abundant' | 'common' | 'uncommon' | 'rare' | 'mythic'

export interface RarityMeta {
  grade: Rarity
  /** Filled dots out of five — the specimen-index / label mark. `mythic` is a lone star. */
  dots: number
  /** The single glyph used where a compact mark is wanted (food web, tight labels). */
  mark: string
  /** The naturalist's gloss for the legend. */
  gloss: string
}

// Ordered least → most precious. The dots ladder (5→1) reads "everywhere → almost
// never"; mythic breaks the ladder with a star, earning its extra ceremony (#69).
export const RARITIES: RarityMeta[] = [
  { grade: 'abundant', dots: 5, mark: '●', gloss: 'underfoot, daily' },
  { grade: 'common', dots: 4, mark: '●', gloss: 'seen most visits' },
  { grade: 'uncommon', dots: 3, mark: '◐', gloss: 'worth a note' },
  { grade: 'rare', dots: 2, mark: '◆', gloss: 'worth a plate' },
  { grade: 'mythic', dots: 0, mark: '✦', gloss: 'reported, and never confirmed' },
]

const RARITY_BY_GRADE: Record<Rarity, RarityMeta> = Object.fromEntries(
  RARITIES.map((r) => [r.grade, r]),
) as Record<Rarity, RarityMeta>

export function rarityMeta(grade: Rarity | undefined): RarityMeta {
  return (grade && RARITY_BY_GRADE[grade]) || RARITY_BY_GRADE.common
}

// ── Relationships / food web (#70/#71) ───────────────────────────────────────
export type InteractionKind = 'preys-on' | 'pollinates' | 'mimics' | 'shelters' | 'fears'

/** One authored directed edge (an `interactions` Document). */
export interface Edge {
  from: string
  to: string
  kind: InteractionKind
  note: string
}

/** How an edge reads from a given specimen's side. `out` = this specimen is the
 *  `from` (actor); `in` = it is the `to` (acted-upon), so the reverse label shows. */
export type Direction = 'out' | 'in'

const FORWARD: Record<InteractionKind, string> = {
  'preys-on': 'preys on',
  pollinates: 'pollinates',
  mimics: 'mimics',
  shelters: 'shelters',
  fears: 'fears',
}
const REVERSE: Record<InteractionKind, string> = {
  'preys-on': 'preyed on by',
  pollinates: 'pollinated by',
  mimics: 'mimicked by',
  shelters: 'sheltered by',
  fears: 'feared by',
}

/** The label an edge wears from one side — the single move that makes both
 *  directions visible from one authored fact (#71: "a creature knows its
 *  predators as well as its prey"). */
export function relationLabel(kind: InteractionKind, dir: Direction): string {
  return dir === 'out' ? FORWARD[kind] : REVERSE[kind]
}

/** A relation as it appears in one specimen's Relations section. */
export interface Relation {
  /** The counterpart specimen's slug. */
  other: string
  kind: InteractionKind
  dir: Direction
  /** The side-aware phrase, e.g. "pollinates" or "preyed on by". */
  label: string
  note: string
}

/** Every relation touching `slug`, from that specimen's point of view — both the
 *  edges it authors (`out`) and the edges that name it (`in`). Deterministically
 *  ordered so the section is stable across renders. Same-biome data only (the
 *  caller passes this biome's edges), so no cross-Space read (layers/atlas/GLOSSARY.md: Interaction). */
export function relationsFor(slug: string, edges: Edge[]): Relation[] {
  const out: Relation[] = []
  for (const e of edges) {
    if (e.from === slug) {
      out.push({ other: e.to, kind: e.kind, dir: 'out', label: relationLabel(e.kind, 'out'), note: e.note })
    } else if (e.to === slug) {
      out.push({ other: e.from, kind: e.kind, dir: 'in', label: relationLabel(e.kind, 'in'), note: e.note })
    }
  }
  return out.sort((a, b) => a.label.localeCompare(b.label) || a.other.localeCompare(b.other))
}

// ── Phenology (#279/#282) ────────────────────────────────────────────────────
/** One phase of a specimen's Glass Year (`phenology.phases[]` in the manifest
 *  schema) — the annual sibling of an activity `Band`. `span` is a day-of-year
 *  `Span` that may wrap the New Year; `quiet` marks a going-dark phase the
 *  almanac dial draws in the inverse hatched register rather than omitting
 *  (silence is still data in this Atlas). */
export interface PhenologyPhase {
  name: string
  label: string
  span: Span
  gloss?: string
  quiet?: boolean
}

// ── Activity rhythm (#73) ────────────────────────────────────────────────────
export type Band = [number, number]

/** True when hour `h` (0–23) falls inside any of a Specimen's active bands.
 *  Bands may wrap past midnight (e.g. [20, 4] means 20:00→04:00), so the wrap
 *  case is handled. Named with Specimen vocabulary, not generic `activeAt` —
 *  the auto-import namespace is global across every layer
 *  (.claude/rules/tenant-layers.md), and `activeAt` is exactly generic
 *  enough for another Tenant to mint. */
export function specimenActiveAt(hour: number, bands: Band[]): boolean {
  return bands.some(([a, b]) => (a <= b ? hour >= a && hour < b : hour >= a || hour < b))
}

/** 24 booleans, midnight→midnight — the rhythm band's cells. */
export function rhythmCells(bands: Band[]): boolean[] {
  return Array.from({ length: 24 }, (_, h) => specimenActiveAt(h, bands))
}

// ── Color signature (#68) ────────────────────────────────────────────────────
export interface SignatureColor {
  name: string
  hex: string
}

// ── Specimen view model ──────────────────────────────────────────────────────
// The shape the pages project each `pages` Document into before handing it to
// the presentational components — so components never touch Nuxt Content's
// generated item types. Built once per page from the queried docs.
export interface SpecimenView {
  /** Path without the leading slash — the id interactions reference. */
  slug: string
  /** Space-relative document path (leading '/'). */
  path: string
  binomial: string // the page title
  common: string // commonName, or a fallback
  blurb: string // the page description — the index's one-line character
  classification?: string
  rarity?: Rarity
  size?: string
  diet?: string
  activity?: { label: string; bands: Band[] }
  phenology?: { phases: PhenologyPhase[] }
  signature?: { colors: SignatureColor[]; gloss: string }
  plate?: { number: string; conjectural?: boolean }
  illustration?: string
}

/** Specimen document path → slug: '/lumina-fabulae' → 'lumina-fabulae'; the Space
 *  root is ''. */
function specimenSlugOf(path: string): string {
  return path.replace(/^\//, '')
}

/** The subset of a queried `pages` Document the view is built from — a structural
 *  type so the pure mapper stays Nuxt-free while accepting the generated item. */
export interface RawSpecimenDoc {
  path: string
  title?: string
  description?: string
  commonName?: string
  classification?: string
  rarity?: Rarity
  size?: string
  diet?: string
  activity?: { label: string; bands: Band[] }
  phenology?: { phases: PhenologyPhase[] }
  signature?: { colors: SignatureColor[]; gloss: string }
  plate?: { number: string; conjectural?: boolean }
  illustration?: string
}

/** Project a queried Specimen Document into the view model the components read. */
export function toSpecimenView(d: RawSpecimenDoc): SpecimenView {
  return {
    slug: specimenSlugOf(d.path),
    path: d.path,
    binomial: d.title ?? specimenSlugOf(d.path),
    common: d.commonName ?? d.description ?? '',
    blurb: d.description ?? '',
    classification: d.classification,
    rarity: d.rarity,
    size: d.size,
    diet: d.diet,
    activity: d.activity,
    phenology: d.phenology,
    signature: d.signature,
    plate: d.plate,
    illustration: d.illustration,
  }
}

/** The one Specimen of a Biome whose real `commonName` ("the lantern moth")
 *  reads as `segment` ("lantern-moth"), for the 404's "Did you mean". Failing
 *  a full match, the one whose name ends in the word `segment` ("moth"; a
 *  hyphenated name stays one word). Matches `commonName` only, never
 *  `common`'s fallback; none or several give null. */
export function specimenByCommonName(
  segment: string,
  docs: RawSpecimenDoc[],
): { slug: string; binomial: string; commonName: string } | null {
  const named = docs.filter((d) => d.commonName)
  const words = (d: RawSpecimenDoc) =>
    d.commonName!.replace(/^the\s+/i, '').trim().toLowerCase().split(/\s+/)
  const full = named.filter((d) => words(d).join('-') === segment)
  const hits = full.length ? full : named.filter((d) => words(d).at(-1) === segment)
  const d = hits[0]
  if (hits.length !== 1 || !d) return null
  return { slug: specimenSlugOf(d.path), binomial: toSpecimenView(d).binomial, commonName: d.commonName! }
}

/** Percentage of a signature color that dark mode keeps when inking it: all of it,
 *  else the most (in steps of 5) that reaches 3.2:1 on the Floor's paper. The two
 *  colors are theme.css's dark `--atlas-paper` (Floor) and `--atlas-ink`;
 *  atlas-contrast.spec.ts checks every Specimen against the real ones. Light mode
 *  overrides it with `--atlas-sig-keep`. */
function signatureDarkKeep(hex: string): number {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const luminance = (c: number[]) =>
    c.map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0)
  const paper = luminance(rgb('#191510'))
  const ink = rgb('#e9e2cf')
  for (let keep = 100; keep > 0; keep -= 5) {
    const mixed = rgb(hex).map((v, i) => (v * keep + ink[i]! * (100 - keep)) / 100)
    if ((luminance(mixed) + 0.05) / (paper + 0.05) >= 3.2) return keep
  }
  return 0
}

/** A specimen's primary signature color, inked until it reads on the page, or the
 *  biome accent fallback — the color a food-web/relations-web strand or sigrule
 *  borrows from its node. Shared so a specimen's strand color can't drift between
 *  the two diagrams. */
export function specimenAccent(s: SpecimenView | undefined): string {
  const hex = s?.signature?.colors?.[0]?.hex
  return hex
    ? `color-mix(in srgb, ${hex} var(--atlas-sig-keep, ${signatureDarkKeep(hex)}%), var(--atlas-ink))`
    : 'var(--biome-accent)'
}

/** Inline CSS custom properties for a specimen's color signature — `--sig-1..3`,
 *  with `--sig-1` doubling as the catch-all accent. Applied to the specimen's own
 *  artifacts only; the biome palette still owns the frame (#68). */
export function signatureVars(colors: SignatureColor[] | undefined): Record<string, string> {
  const vars: Record<string, string> = {}
  ;(colors ?? []).slice(0, 3).forEach((c, i) => {
    vars[`--sig-${i + 1}`] = c.hex
    if (i === 0) vars['--sig-1-keep'] = `${signatureDarkKeep(c.hex)}%`
  })
  return vars
}
