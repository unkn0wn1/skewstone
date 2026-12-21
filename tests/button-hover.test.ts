import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GLASS_PLUGIN_STEP_ASIDE_CSS, GLASS_STEP_ASIDE_CSS } from '../shared/glass'
import {
  BANNER_ACCENT_CSS,
  BUTTON_ROW_CSS,
  CARD_LAYOUT_CSS,
  CONTACT_CSS,
  CTA_LAYOUT_CSS,
  DEFAULT_BRAND_SHAPE,
  DEFAULT_THEME_TOKENS,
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
  SHAPE_CONTROLS,
  SHAPE_CORNERS,
  SHAPE_DENSITIES,
  SHAPE_HEADINGS,
  SHAPE_IMAGES,
  SHAPE_SCALES,
  SHAPE_SHADOWS,
  SK_PRIMITIVES_CSS,
  SPACE_CSS,
  STATS_LAYOUT_CSS,
  TEAM_CSS,
  TESTIMONIALS_CSS,
  TEXT_IMAGE_STYLE_CSS,
  THERMOMETER_CSS,
  TILE_CSS,
  TIMELINE_CSS,
  UTILITY_CSS,
  darkSectionCss,
  themeCssFromTokens,
  type BrandShape,
} from '../shared/theme-css'
import { themeLayerCss } from '../shared/themes'

/** .btn and .cta-btn, not .btn-link, .btn-secondary, .btn-film or .hero-btn. */
const BUTTON = /\.(?:cta-btn|btn)(?![\w-])/

function specificity(selector: string): string {
  const bare = selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '')
  const ids = (bare.match(/#[\w-]+/g) ?? []).length
  const classes = (bare.match(/\.[\w-]+/g) ?? []).length
  const pseudos = (bare.match(/:(?!where\b)[\w-]+(\([^)]*\))?/g) ?? []).length
  const elements = (bare.match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) ?? []).length
  return `(${ids}, ${classes + pseudos}, ${elements})`
}

function buttonPaints(css: string): string[] {
  const found: string[] = []
  const rules = /([^{}@]+)\{([^{}]*)\}/g
  let match: RegExpExecArray | null
  while ((match = rules.exec(css))) {
    const paints = match[2]!.split(';').map((part) => part.trim()).filter((part) => /^(background|background-color|color)\s*:/.test(part))
    if (!paints.length) continue
    for (const selector of match[1]!.split(',')) {
      const text = selector.trim().replace(/\s+/g, ' ')
      if (!BUTTON.test(text)) continue
      found.push(`${text} ${specificity(text)} ${paints.join('; ')}`)
    }
  }
  return found
}

const pluginCss = ['testimonials/testimonials.css', 'team-grid/team.css', 'gift-tiers/tiers.css', 'match-thermometer/thermometer.css']
  .map((file) => readFileSync(new URL(`../plugins/official/${file}`, import.meta.url), 'utf8'))
  .join('\n')

describe('button colour rules', () => {
  it('lists every published rule that paints .btn or .cta-btn', () => {
    const sheets: [string, string][] = [
      ['theme', themeCssFromTokens(DEFAULT_THEME_TOKENS)],
      ['heart', HEART_CSS],
      ['utility', UTILITY_CSS],
      ['banner', BANNER_ACCENT_CSS],
      ['footer', FOOTER_COLUMNS_CSS],
      ['over-hero', OVER_HERO_CSS],
      ['tile', TILE_CSS],
      ['carousel', HERO_CAROUSEL_CSS],
      ['showcase', themeLayerCss('showcase')],
      ['hero-layout', HERO_LAYOUT_CSS],
      ['hero-cover', HERO_COVER_CSS],
      ['hero-options', HERO_OPTIONS_CSS],
      ['primitives', SK_PRIMITIVES_CSS],
      ['cards', CARD_LAYOUT_CSS],
      ['dark', darkSectionCss(DEFAULT_THEME_TOKENS)],
      ['stats', STATS_LAYOUT_CSS],
      ['team', TEAM_CSS],
      ['testimonials', TESTIMONIALS_CSS],
      ['timeline', TIMELINE_CSS],
      ['cta', CTA_LAYOUT_CSS],
      ['gallery', GALLERY_LAYOUT_CSS],
      ['text-image', TEXT_IMAGE_STYLE_CSS],
      ['faq', FAQ_COLUMNS_CSS],
      ['pricing', PRICING_CSS],
      ['thermometer', THERMOMETER_CSS],
      ['picker', PICKER_CSS],
      ['donate', DONATE_PREVIEW_CSS],
      ['rhythm', RHYTHM_CSS],
      ['contact', CONTACT_CSS],
      ['space', SPACE_CSS],
      ['button-row', BUTTON_ROW_CSS],
      ['quote', PROSE_QUOTE_CSS],
      ['logo', LOGO_CLOUD_CSS],
      ['hero-video', HERO_VIDEO_CSS],
      ['hero-size', HERO_SIZE_CSS],
      ['glass', GLASS_STEP_ASIDE_CSS],
      ['glass-plugin', Object.values(GLASS_PLUGIN_STEP_ASIDE_CSS).join('')],
      ['official-plugins', pluginCss],
    ]
    const rows = sheets.flatMap(([name, css]) => buttonPaints(css).map((row) => `${name}: ${row}`))
    expect(rows).toEqual([
      'theme: .cta-btn (0, 1, 0) background:var(--accent); color:var(--accent-ink)',
      'theme: .btn (0, 1, 0) background:var(--accent); color:var(--accent-ink)',
      'theme: .btn:hover (0, 2, 0) background:var(--btn-hover, var(--accent-strong))',
      'theme: .cta-btn:hover (0, 2, 0) background:var(--btn-hover, var(--accent-strong))',
      'theme: :where(.cta-band.tone-accent) a.btn (0, 1, 1) background:var(--surface); color:var(--ink)',
      'theme: :where(.cta-open.tone-accent) a.btn (0, 1, 1) background:var(--surface); color:var(--ink)',
      'theme: .match-banner.tone-primary a.btn (0, 3, 1) background:var(--surface); color:var(--ink)',
      'theme: .match-banner.tone-accent a.btn (0, 3, 1) background:var(--surface); color:var(--ink)',
      'showcase: .card .btn (0, 2, 0) background:none; color:var(--accent)',
      'showcase: .card .btn:hover (0, 3, 0) background:none; color:var(--accent-strong)',
      'dark: :where(.bg-dark) .btn (0, 1, 0) background:var(--accent); color:var(--accent-ink)',
      'glass: .btn:where([data-glass-ready]) (0, 1, 0) background:transparent',
      'glass: .cta-btn:where([data-glass-ready]) (0, 1, 0) background:transparent',
      'glass: .btn:where([data-glass-ready]):hover (0, 2, 0) background:transparent',
      'glass: .cta-btn:where([data-glass-ready]):hover (0, 2, 0) background:transparent',
      'glass: :where(.cta-band.tone-accent) a.btn:where([data-glass-ready]) (0, 1, 1) background:transparent',
      'glass: :where(.cta-open.tone-accent) a.btn:where([data-glass-ready]) (0, 1, 1) background:transparent',
    ])
    expect(rows.some((row) => row.startsWith('hero-layout:'))).toBe(false)
    expect(HERO_LAYOUT_CSS).toContain(':where(.hero-btn):hover{background:var(--accent-strong)}')
    expect(HERO_LAYOUT_CSS).toContain(':where(.hero-accent) :where(.hero-btn):hover{background:var(--paper)}')
  })

  it('does not let a brand shape add a button colour rule', () => {
    const baseline = buttonPaints(themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, DEFAULT_BRAND_SHAPE))
    const axes: [keyof BrandShape, readonly string[]][] = [
      ['corners', SHAPE_CORNERS],
      ['controls', SHAPE_CONTROLS],
      ['shadow', SHAPE_SHADOWS],
      ['density', SHAPE_DENSITIES],
      ['scale', SHAPE_SCALES],
      ['headings', SHAPE_HEADINGS],
      ['images', SHAPE_IMAGES],
    ]
    for (const [axis, values] of axes) {
      for (const value of values) {
        const shape: BrandShape = { ...DEFAULT_BRAND_SHAPE, [axis]: value }
        expect(buttonPaints(themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, shape)), `${axis}=${value}`).toEqual(baseline)
      }
    }
  })
})
