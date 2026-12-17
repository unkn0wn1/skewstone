import { describe, expect, it } from 'vitest'
import { scopeThemeCss, scopedButtonRowCss, scopedCardLayoutCss, scopedContactCss, scopedCtaLayoutCss, scopedDarkSectionCss, scopedDonatePreviewCss, scopedFaqColumnsCss, scopedGalleryLayoutCss, scopedHeroCarouselCss, scopedHeroLayoutCss, scopedLogoCloudCss, scopedPickerCss, scopedPricingCss, scopedPrimitivesCss, scopedRhythmCss, scopedSpaceCss, scopedStatsLayoutCss, scopedTeamCss, scopedTestimonialsCss, scopedTextImageStyleCss, scopedThermometerCss, scopedTimelineCss } from '../app/utils/theme-css'
import { BUTTON_ROW_CSS, CARD_LAYOUT_CSS, CONTACT_CSS, CTA_LAYOUT_CSS, DEFAULT_BRAND_SHAPE, DEFAULT_THEME_TOKENS, DONATE_PREVIEW_CSS, FAQ_COLUMNS_CSS, GALLERY_LAYOUT_CSS, HERO_CAROUSEL_CSS, HERO_LAYOUT_CSS, LOGO_CLOUD_CSS, PICKER_CSS, PRICING_CSS, RHYTHM_CSS, SK_PRIMITIVES_CSS, SPACE_CSS, STATS_LAYOUT_CSS, TEAM_CSS, TESTIMONIALS_CSS, TEXT_IMAGE_STYLE_CSS, THEME_CSS, THERMOMETER_CSS, TIMELINE_CSS, darkSectionCss, themeCssFromTokens } from '../shared/theme-css'

/** Every rule line is scoped. Blank lines and at-rules are left alone. */
function unscopedRuleLines(css: string): string[] {
  return css.split('\n').filter((line) => {
    const trimmed = line.trim()
    if (!trimmed || !trimmed.includes('{') || trimmed.startsWith('@')) return false
    return !line.includes('.sb-canvas')
  })
}

describe('theme canvas scope', () => {
  it('scopes the real sheet and a custom accent, with no keyframes', () => {
    expect(THEME_CSS).not.toContain('@keyframes')
    expect(unscopedRuleLines(scopeThemeCss(THEME_CSS))).toEqual([])
    const custom = themeCssFromTokens({ ...DEFAULT_THEME_TOKENS, accent: '#113399' })
    expect(custom).not.toContain('@keyframes')
    expect(unscopedRuleLines(scopeThemeCss(custom))).toEqual([])
    expect(custom).toContain('--accent: #113399;')
    expect(custom).toContain('--highlight: #f3b53f;')
    expect(custom).toContain('--decor:')
    const shaped = themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, { ...DEFAULT_BRAND_SHAPE, headings: 'caps', images: 'framed' })
    expect(shaped).not.toContain('@keyframes')
    expect(unscopedRuleLines(scopeThemeCss(shaped))).toEqual([])
    expect(scopeThemeCss(shaped)).toContain(':where(.sb-canvas) h1')
    expect(scopeThemeCss(shaped)).toContain(':where(.sb-canvas) .split img')
  })

  it('scopes the carousel sheet, with no keyframes', () => {
    expect(HERO_CAROUSEL_CSS).not.toContain('@keyframes')
    const scoped = scopedHeroCarouselCss()
    expect(scoped).toBe(scopeThemeCss(HERO_CAROUSEL_CSS))
    expect(scoped).not.toContain('@keyframes')
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain('.sb-canvas')
  })

  it('scopes the thermometer sheet, with no keyframes or animation', () => {
    expect(THERMOMETER_CSS).not.toContain('@keyframes')
    expect(THERMOMETER_CSS).not.toContain('animation')
    const scoped = scopedThermometerCss()
    expect(scoped).toBe(scopeThemeCss(THERMOMETER_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .th')
  })

  it('scopes the gift picker sheet, with no keyframes', () => {
    expect(PICKER_CSS).not.toContain('@keyframes')
    const scoped = scopedPickerCss()
    expect(scoped).toBe(scopeThemeCss(PICKER_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .ga')
  })

  it('scopes the donate preview and section rhythm sheets, with no keyframes', () => {
    expect(DONATE_PREVIEW_CSS).not.toContain('@keyframes')
    expect(RHYTHM_CSS).not.toContain('@keyframes')
    const donate = scopedDonatePreviewCss()
    const rhythm = scopedRhythmCss()
    expect(donate).toBe(scopeThemeCss(DONATE_PREVIEW_CSS))
    expect(rhythm).toBe(scopeThemeCss(RHYTHM_CSS))
    expect(unscopedRuleLines(donate)).toEqual([])
    expect(unscopedRuleLines(rhythm)).toEqual([])
    expect(donate).toContain(':where(.sb-canvas) .donate-preview')
    expect(rhythm).toContain(':where(.sb-canvas) .bg-card')
    expect(rhythm).toContain(':where(.sb-canvas) .bg-warm')
  })

  it('scopes the logo cloud sheet, with no keyframes', () => {
    expect(LOGO_CLOUD_CSS).not.toContain('@keyframes')
    const scoped = scopedLogoCloudCss()
    expect(scoped).toBe(scopeThemeCss(LOGO_CLOUD_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .logo-cloud a')
  })

  it('scopes the button group sheet, with no keyframes', () => {
    expect(BUTTON_ROW_CSS).not.toContain('@keyframes')
    const scoped = scopedButtonRowCss()
    expect(scoped).toBe(scopeThemeCss(BUTTON_ROW_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .btn-row')
  })

  it('scopes the contact details sheet, with no keyframes', () => {
    expect(CONTACT_CSS).not.toContain('@keyframes')
    const scoped = scopedContactCss()
    expect(scoped).toBe(scopeThemeCss(CONTACT_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .contact address')
    expect(scoped).toContain(':where(.sb-canvas) table.hours td')
  })

  it('scopes the primitive sheet, with no keyframes', () => {
    expect(SK_PRIMITIVES_CSS).not.toContain('@keyframes')
    const scoped = scopedPrimitivesCss()
    expect(scoped).toBe(scopeThemeCss(SK_PRIMITIVES_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .sk-c2')
    expect(scoped).toContain(':where(.sb-canvas) .btn-link')
  })

  it('scopes the dark section sheet, with no keyframes', () => {
    const css = darkSectionCss(DEFAULT_THEME_TOKENS)
    expect(css).not.toContain('@keyframes')
    expect(css).not.toMatch(/:where\([^)]*,/)
    const scoped = scopedDarkSectionCss(css)
    expect(scoped).toBe(scopeThemeCss(css))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .bg-dark')
    expect(scoped).toContain(':where(.sb-canvas) :where(.bg-dark) a')
    const custom = darkSectionCss({ ...DEFAULT_THEME_TOKENS, ink: '#112233', paper: '#fefefe' })
    expect(unscopedRuleLines(scopeThemeCss(custom))).toEqual([])
    expect(custom).toContain('--paper:#112233')
    expect(custom).toContain('--ink:#fefefe')
  })

  it('scopes the card layout sheet, with no keyframes', () => {
    expect(CARD_LAYOUT_CSS).not.toContain('@keyframes')
    const scoped = scopedCardLayoutCss()
    expect(scoped).toBe(scopeThemeCss(CARD_LAYOUT_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) :where(.cards-plain)')
    expect(scoped).toContain(':where(.sb-canvas) .card-label')
  })

  it('scopes the text and image sheet, with no keyframes', () => {
    expect(TEXT_IMAGE_STYLE_CSS).not.toContain('@keyframes')
    expect(TEXT_IMAGE_STYLE_CSS).not.toMatch(/:where\([^)]*,/)
    const scoped = scopedTextImageStyleCss()
    expect(scoped).toBe(scopeThemeCss(TEXT_IMAGE_STYLE_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .split-open')
    expect(scoped).toContain(':where(.sb-canvas) .split-bleed')
    expect(scoped).toContain(':where(.sb-canvas) .split-overlap')
    expect(scoped).toContain(':where(.sb-canvas) :where(.split-open) .split picture')
  })

  it('scopes the pricing sheet, with no keyframes', () => {
    expect(PRICING_CSS).not.toContain('@keyframes')
    expect(PRICING_CSS).not.toMatch(/:where\([^)]*,/)
    const scoped = scopedPricingCss()
    expect(scoped).toBe(scopeThemeCss(PRICING_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .price')
    expect(scoped).toContain(':where(.sb-canvas) :where(.price-list) h3::after')
    expect(scoped).toContain(':where(.sb-canvas) .price-four')
  })

  it('scopes the numbers layout sheet, with no keyframes', () => {
    expect(STATS_LAYOUT_CSS).not.toContain('@keyframes')
    const scoped = scopedStatsLayoutCss()
    expect(scoped).toBe(scopeThemeCss(STATS_LAYOUT_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .stats-open')
    expect(scoped).toContain(':where(.sb-canvas) .stats-band')
    expect(scoped).toContain(':where(.sb-canvas) :where(.stats-open) div.stats-rule')
  })

  it('scopes the timeline sheet, with no keyframes', () => {
    expect(TIMELINE_CSS).not.toContain('@keyframes')
    expect(TIMELINE_CSS).not.toMatch(/:where\([^)]*,/)
    const scoped = scopedTimelineCss()
    expect(scoped).toBe(scopeThemeCss(TIMELINE_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .timeline')
    expect(scoped).toContain(':where(.sb-canvas) .timeline-mark')
    expect(scoped).toContain(':where(.sb-canvas) :where(.timeline-line) :where(.timeline) > li')
  })

  it('scopes the questions-and-answers columns sheet, with no keyframes', () => {
    expect(FAQ_COLUMNS_CSS).not.toContain('@keyframes')
    expect(FAQ_COLUMNS_CSS).not.toMatch(/:where\([^)]*,/)
    const scoped = scopedFaqColumnsCss()
    expect(scoped).toBe(scopeThemeCss(FAQ_COLUMNS_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .faq-columns')
    expect(scoped).toContain(':where(.sb-canvas) :where(.faq-columns) dt')
    expect(scoped).toContain(':where(.sb-canvas) :where(.faq-columns) dd')
  })

  it('scopes the call to action layout sheet, with no keyframes', () => {
    expect(CTA_LAYOUT_CSS).not.toContain('@keyframes')
    expect(CTA_LAYOUT_CSS).not.toMatch(/:where\([^)]*,/)
    const scoped = scopedCtaLayoutCss()
    expect(scoped).toBe(scopeThemeCss(CTA_LAYOUT_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .cta-open')
    expect(scoped).toContain(':where(.sb-canvas) .cta-panel')
    expect(scoped).toContain(':where(.sb-canvas) :where(.cta-open) .btn')
    expect(scoped).toContain(':where(.sb-canvas) :where(.cta-panel) h2')
  })

  it('scopes the hero layout sheet, with no keyframes', () => {
    expect(HERO_LAYOUT_CSS).not.toContain('@keyframes')
    const scoped = scopedHeroLayoutCss()
    expect(scoped).toBe(scopeThemeCss(HERO_LAYOUT_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .hero-split')
    expect(scoped).toContain(':where(.sb-canvas) :where(.hero-text)')
  })

  it('scopes the team sheet, with no keyframes', () => {
    expect(TEAM_CSS).not.toContain('@keyframes')
    const scoped = scopedTeamCss()
    expect(scoped).toBe(scopeThemeCss(TEAM_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .team')
    expect(scoped).toContain(':where(.sb-canvas) :where(.team-list)')
    expect(scoped).toContain(':where(.sb-canvas) .team-names')
  })

  it('scopes the divider and spacer sheet, with no keyframes', () => {
    expect(SPACE_CSS).not.toContain('@keyframes')
    const scoped = scopedSpaceCss()
    expect(scoped).toBe(scopeThemeCss(SPACE_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .divider hr')
    expect(scoped).toContain(':where(.sb-canvas) .sp-l')
    expect(scoped).toContain(':where(.sb-canvas) .spacer')
  })

  it('scopes the testimonials sheet, with no keyframes', () => {
    expect(TESTIMONIALS_CSS).not.toContain('@keyframes')
    const scoped = scopedTestimonialsCss()
    expect(scoped).toBe(scopeThemeCss(TESTIMONIALS_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .quotes')
    expect(scoped).toContain(':where(.sb-canvas) .quotes-feature')
    expect(scoped).toContain(':where(.sb-canvas) .quotes-strip')
  })

  it('scopes the gallery layout sheet, with no keyframes', () => {
    expect(GALLERY_LAYOUT_CSS).not.toContain('@keyframes')
    const scoped = scopedGalleryLayoutCss()
    expect(scoped).toBe(scopeThemeCss(GALLERY_LAYOUT_CSS))
    expect(unscopedRuleLines(scoped)).toEqual([])
    expect(scoped).toContain(':where(.sb-canvas) .gallery-open')
    expect(scoped).toContain(':where(.sb-canvas) .gallery-mosaic')
    expect(scoped).toContain(':where(.sb-canvas) :where(.gallery-open)')
    expect(scoped).toContain(':where(.sb-canvas) .gallery-columns picture')
    expect(scoped).toContain(':where(.sb-canvas) .gallery-columns img')
  })
})
