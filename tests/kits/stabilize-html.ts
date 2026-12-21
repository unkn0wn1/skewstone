// Published HTML names photos by generated media ids. Those ids change every provision.
// Substituting them in order of first appearance leaves the markup and copy to compare.
//
// The style block is not part of that comparison. A kit fixture pins the markup a kit publishes.
// Stylesheet bytes are the CSS budget tests. Each inline style is replaced with the ids of the
// sheets it contains, and the stylesheet's CSP hash (and any hashed CSS filename) is replaced
// with a fixed token. A declaration edit keeps the same ids, so the fixture does not change.
// Byte length is left out of the placeholder: a one-line edit changes the length, which is the
// churn this avoids. Which sheets a page includes stays in the placeholder.

import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sanitizeCss } from '../../shared/css/sanitize'
import { GLASS_PLUGIN_STEP_ASIDE_CSS, GLASS_STEP_ASIDE_CSS } from '../../shared/glass'
import { SITE_KITS } from '../../shared/kits'
import { themeLayerCss } from '../../shared/themes'
import {
  BANNER_ACCENT_CSS,
  BUTTON_ROW_CSS,
  CARD_LAYOUT_CSS,
  CONTACT_CSS,
  CTA_LAYOUT_CSS,
  DONATE_PREVIEW_CSS,
  FAQ_COLUMNS_CSS,
  FOOTER_COLUMNS_CSS,
  GALLERY_LAYOUT_CSS,
  HEART_CSS,
  HERO_CAROUSEL_CSS,
  HERO_COVER_CSS,
  HERO_OPTIONS_CSS,
  HERO_LAYOUT_CSS,
  HERO_SIZE_CSS,
  HERO_VIDEO_CSS,
  LOGO_CLOUD_CSS,
  OVER_HERO_CSS,
  PICKER_CSS,
  PRICING_CSS,
  PROSE_QUOTE_CSS,
  RHYTHM_CSS,
  SHAPE_FRAMED_CSS,
  SHAPE_HEADING_CSS,
  SK_PRIMITIVES_CSS,
  SPACE_CSS,
  STATS_LAYOUT_CSS,
  TEAM_CSS,
  TESTIMONIALS_CSS,
  TEXT_IMAGE_STYLE_CSS,
  THEME_CSS,
  THERMOMETER_CSS,
  TILE_CSS,
  TIMELINE_CSS,
  UTILITY_CSS,
} from '../../shared/theme-css'

const GENERATED_ID = /\b(?:med|emb)_[0-9A-Z]{26}\b|\bb_[a-z0-9]{4,16}\b/g
const STYLE_TAG = /<style\b([^>]*)>([\s\S]*?)<\/style>/gi
const HASHED_CSS = /([\w-]+)\.[a-f0-9]{8,}\.css/g
const BODY_FONT = 'font-family: system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;'

/** Emission order. The placeholder lists a page's sheets in this order. */
const SHEET_ORDER = [
  'fonts',
  'theme',
  'shape',
  'heart',
  'utility',
  'footer-columns',
  'over-hero',
  'banner-accent',
  'menu-tiles',
  'logo-pill',
  'hero-carousel',
  'hero-video',
  'thermometer',
  'picker',
  'donate-preview',
  'rhythm',
  'contact',
  'space',
  'button-row',
  'prose-quote',
  'logo-cloud',
  'theme-showcase',
  'hero-layout',
  'hero-cover',
  'hero-options',
  'primitives',
  'card-layout',
  'dark',
  'stats-layout',
  'team',
  'testimonials',
  'timeline',
  'cta-layout',
  'gallery-layout',
  'text-image',
  'faq-columns',
  'pricing',
  'glass',
  'hero-size',
  'site',
  'plugin-carousel',
  'plugin-gift-tiers',
  'plugin-match-thermometer',
  'plugin-poster',
  'plugin-team-grid',
  'plugin-testimonials',
  'glass-gift-tiers',
  'glass-testimonials',
  'focal',
  'consent',
] as const

type SheetId = (typeof SHEET_ORDER)[number]

function sheetId(id: string): SheetId {
  if (!(SHEET_ORDER as readonly string[]).includes(id)) throw new Error(`Add "${id}" to the kit fixture sheet order.`)
  return id as SheetId
}

const MARKERS: { id: SheetId; test: (css: string) => boolean }[] = [
  { id: 'fonts', test: (css) => css.includes('@font-face{') },
  {
    id: 'logo-pill',
    test: (css) => css.includes('.ft-logo { background:') || css.includes('.site-header-over.js-over:not(.is-solid) .site-title { background:'),
  },
  { id: 'dark', test: (css) => css.includes('.bg-dark{--ink:') },
  { id: 'focal', test: (css) => /img\.fp-\d+-\d+\{object-position:/.test(css) },
  { id: 'consent', test: (css) => css.includes('.sk-consent') },
]

type Probe = { id: SheetId; css: string }

let cached: Probe[] | null = null

function themeTail(): string {
  const at = THEME_CSS.indexOf(BODY_FONT)
  if (at < 0) throw new Error('The theme sheet no longer has the default body font, so kit fixtures cannot name it.')
  return THEME_CSS.slice(at + BODY_FONT.length)
}

function pluginProbes(): Probe[] {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../../plugins/official')
  const out: Probe[] = []
  for (const name of readdirSync(root).filter((entry) => statSync(join(root, entry)).isDirectory()).sort()) {
    const manifest = JSON.parse(readFileSync(join(root, name, 'plugin.json'), 'utf8')) as {
      id: string
      blocks?: { type: string; css?: string }[]
    }
    for (const block of manifest.blocks ?? []) {
      if (!block.css) continue
      const stored = `${manifest.id}/${block.type}`
      const source = readFileSync(join(root, name, block.css), 'utf8')
      const css = sanitizeCss(source, { scope: 'plugin', pluginType: stored, mode: 'emit' })
      if (css) out.push({ id: sheetId(`plugin-${manifest.id}`), css })
    }
  }
  return out
}

// A new built-in sheet needs a probe and an id in SHEET_ORDER. Without that, a kit page can lose the sheet and the fixture will not notice.
function probes(): Probe[] {
  if (cached) return cached
  const exact: Probe[] = [
    { id: 'theme', css: themeTail() },
    { id: 'shape', css: SHAPE_FRAMED_CSS },
    ...Object.values(SHAPE_HEADING_CSS).filter(Boolean).map((css) => ({ id: 'shape' as const, css })),
    { id: 'heart', css: HEART_CSS },
    { id: 'utility', css: UTILITY_CSS },
    { id: 'footer-columns', css: FOOTER_COLUMNS_CSS },
    { id: 'over-hero', css: OVER_HERO_CSS },
    { id: 'banner-accent', css: BANNER_ACCENT_CSS },
    { id: 'menu-tiles', css: TILE_CSS },
    { id: 'hero-carousel', css: HERO_CAROUSEL_CSS },
    { id: 'hero-video', css: HERO_VIDEO_CSS },
    { id: 'thermometer', css: THERMOMETER_CSS },
    { id: 'picker', css: PICKER_CSS },
    { id: 'donate-preview', css: DONATE_PREVIEW_CSS },
    { id: 'rhythm', css: RHYTHM_CSS },
    { id: 'contact', css: CONTACT_CSS },
    { id: 'space', css: SPACE_CSS },
    { id: 'button-row', css: BUTTON_ROW_CSS },
    { id: 'prose-quote', css: PROSE_QUOTE_CSS },
    { id: 'logo-cloud', css: LOGO_CLOUD_CSS },
    { id: 'theme-showcase', css: sanitizeCss(themeLayerCss('showcase'), { scope: 'site', mode: 'emit' }) },
    { id: 'theme-showcase', css: sanitizeCss(themeLayerCss('showcase', { omitRoot: true }), { scope: 'site', mode: 'emit' }) },
    { id: 'hero-layout', css: HERO_LAYOUT_CSS },
    { id: 'hero-cover', css: HERO_COVER_CSS },
    { id: 'hero-options', css: HERO_OPTIONS_CSS },
    { id: 'primitives', css: SK_PRIMITIVES_CSS },
    { id: 'card-layout', css: CARD_LAYOUT_CSS },
    { id: 'stats-layout', css: STATS_LAYOUT_CSS },
    { id: 'team', css: TEAM_CSS },
    { id: 'testimonials', css: TESTIMONIALS_CSS },
    { id: 'timeline', css: TIMELINE_CSS },
    { id: 'cta-layout', css: CTA_LAYOUT_CSS },
    { id: 'gallery-layout', css: GALLERY_LAYOUT_CSS },
    { id: 'text-image', css: TEXT_IMAGE_STYLE_CSS },
    { id: 'faq-columns', css: FAQ_COLUMNS_CSS },
    { id: 'pricing', css: PRICING_CSS },
    { id: 'glass', css: GLASS_STEP_ASIDE_CSS },
    { id: 'hero-size', css: HERO_SIZE_CSS },
  ]
  for (const kit of Object.values(SITE_KITS)) {
    const raw = kit.look.brand.customCss
    if (!raw?.trim()) continue
    exact.push({ id: 'site', css: sanitizeCss(raw, { scope: 'site', mode: 'emit' }) })
  }
  exact.push(...pluginProbes())
  for (const [stored, css] of Object.entries(GLASS_PLUGIN_STEP_ASIDE_CSS)) {
    exact.push({ id: sheetId(`glass-${stored.split('/')[0]}`), css })
  }
  cached = exact.filter((probe) => probe.css.length > 0)
  return cached
}

/** Ids of the built-in sheets in this CSS, in publish order. The bytes are not part of the result. */
export function sheetIds(css: string): SheetId[] {
  const found = new Set<SheetId>()
  let rest = css
  const exact = probes().slice().sort((a, b) => b.css.length - a.css.length)
  for (const probe of exact) {
    const at = rest.indexOf(probe.css)
    if (at < 0) continue
    found.add(probe.id)
    rest = rest.slice(0, at) + rest.slice(at + probe.css.length)
  }
  for (const marker of MARKERS) if (marker.test(css)) found.add(marker.id)
  return SHEET_ORDER.filter((id) => found.has(id))
}

function styleDigest(css: string): string {
  return `'sha256-${createHash('sha256').update(css).digest('base64')}'`
}

function placeholder(ids: readonly string[]): string {
  return ids.length ? `/* sheets: ${ids.join(' ')} */` : '/* stylesheet */'
}

function stabilizeIds(html: string): string {
  const map = new Map<string, string>()
  let media = 0
  let embeds = 0
  let blocks = 0
  return html.replace(GENERATED_ID, (id) => {
    const seen = map.get(id)
    if (seen) return seen
    let next: string
    if (id.startsWith('med_')) next = `med_${String(++media).padStart(26, '0')}`
    else if (id.startsWith('emb_')) next = `emb_${String(++embeds).padStart(26, '0')}`
    else next = `b_${String(++blocks).padStart(8, '0')}`
    map.set(id, next)
    return next
  })
}

export function stabilizeHtml(html: string): string {
  const hashes: string[] = []
  const withoutCss = html.replace(STYLE_TAG, (_whole, attrs: string, body: string) => {
    hashes.push(styleDigest(body))
    return `<style${attrs}>${placeholder(sheetIds(body))}</style>`
  })
  let next = withoutCss
  for (const hash of hashes) next = next.split(hash).join("'sha256-stylesheet'")
  next = next.replace(HASHED_CSS, '$1.[hash].css')
  return stabilizeIds(next)
}
