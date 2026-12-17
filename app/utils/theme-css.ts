// Scope the public theme so it only paints the canvas, not the builder chrome.
import { BUTTON_ROW_CSS, CARD_LAYOUT_CSS, CONTACT_CSS, CTA_LAYOUT_CSS, DONATE_PREVIEW_CSS, FAQ_COLUMNS_CSS, GALLERY_LAYOUT_CSS, HERO_CAROUSEL_CSS, HERO_LAYOUT_CSS, LOGO_CLOUD_CSS, PICKER_CSS, PRICING_CSS, RHYTHM_CSS, SK_PRIMITIVES_CSS, SPACE_CSS, STATS_LAYOUT_CSS, TEAM_CSS, TESTIMONIALS_CSS, TEXT_IMAGE_STYLE_CSS, THEME_CSS, THERMOMETER_CSS, TIMELINE_CSS } from '#shared/theme-css'

export const CANVAS_SCOPE = 'sb-canvas'
// :where() adds no specificity. A section rule of the same weight still wins when it comes later.
export const CANVAS_SCOPE_SELECTOR = `:where(.${CANVAS_SCOPE})`

export function scopeThemeCss(css: string = THEME_CSS, scope = CANVAS_SCOPE_SELECTOR): string {
  const out: string[] = []
  for (const line of css.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.startsWith('@') || trimmed.startsWith('}') || trimmed.length === 0) {
      out.push(line)
      continue
    }
    if (trimmed.startsWith(':root')) {
      out.push(line.replace(':root', scope))
      continue
    }
    const match = line.match(/^(\s*)([^@{]+)(\{.*)$/)
    if (match) {
      const [, indent = '', raw = '', rest = ''] = match
      const parts = raw.split(',').map((s) => {
        const sel = s.trim()
        if (!sel) return sel
        if (sel === 'html' || sel === 'body' || sel === 'html, body') return scope
        return `${scope} ${sel}`
      })
      out.push(`${indent}${parts.join(', ')} ${rest}`)
      continue
    }
    out.push(line)
  }
  return out.join('\n')
}

export const SCOPED_THEME_CSS = scopeThemeCss()

/** Carousel rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedHeroCarouselCss(): string {
  return scopeThemeCss(HERO_CAROUSEL_CSS)
}

/** Thermometer rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedThermometerCss(): string {
  return scopeThemeCss(THERMOMETER_CSS)
}

/** Gift picker rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedPickerCss(): string {
  return scopeThemeCss(PICKER_CSS)
}

/** Donation preview rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedDonatePreviewCss(): string {
  return scopeThemeCss(DONATE_PREVIEW_CSS)
}

/** Contact details rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedContactCss(): string {
  return scopeThemeCss(CONTACT_CSS)
}

/** Divider and spacer rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedSpaceCss(): string {
  return scopeThemeCss(SPACE_CSS)
}

/** Button group rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedButtonRowCss(): string {
  return scopeThemeCss(BUTTON_ROW_CSS)
}

/** Logo cloud link rule for the editor frame, scoped so it paints only inside .sb-canvas. */
export function scopedLogoCloudCss(): string {
  return scopeThemeCss(LOGO_CLOUD_CSS)
}

/** Split and text hero rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedHeroLayoutCss(): string {
  return scopeThemeCss(HERO_LAYOUT_CSS)
}

/** Shared primitive rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedPrimitivesCss(): string {
  return scopeThemeCss(SK_PRIMITIVES_CSS)
}

/** Card layout rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedCardLayoutCss(): string {
  return scopeThemeCss(CARD_LAYOUT_CSS)
}

/** Testimonials rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedTestimonialsCss(): string {
  return scopeThemeCss(TESTIMONIALS_CSS)
}

/** Dark-section rules for the editor frame. The colours are the brand's, already written into `css`. */
export function scopedDarkSectionCss(css: string): string {
  return scopeThemeCss(css)
}

/** Numbers layout rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedStatsLayoutCss(): string {
  return scopeThemeCss(STATS_LAYOUT_CSS)
}

/** Gallery mosaic and columns for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedGalleryLayoutCss(): string {
  return scopeThemeCss(GALLERY_LAYOUT_CSS)
}

/** Team grid, list and names for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedTeamCss(): string {
  return scopeThemeCss(TEAM_CSS)
}

/** Timeline rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedTimelineCss(): string {
  return scopeThemeCss(TIMELINE_CSS)
}

/** Call to action layout rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedCtaLayoutCss(): string {
  return scopeThemeCss(CTA_LAYOUT_CSS)
}

/** Text and image style rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedTextImageStyleCss(): string {
  return scopeThemeCss(TEXT_IMAGE_STYLE_CSS)
}

/** Questions-and-answers columns for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedFaqColumnsCss(): string {
  return scopeThemeCss(FAQ_COLUMNS_CSS)
}

/** Pricing rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedPricingCss(): string {
  return scopeThemeCss(PRICING_CSS)
}

/** Section rhythm rules for the editor frame, scoped so they paint only inside .sb-canvas. */
export function scopedRhythmCss(): string {
  return scopeThemeCss(RHYTHM_CSS)
}
