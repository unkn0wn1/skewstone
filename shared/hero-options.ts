// Optional Hero cover options. Missing values keep today's cover. Shared code imports nothing from server/ or app/.

export const HERO_PHONES = ['overlay', 'stack', 'photo'] as const
export const HERO_INKS = ['light', 'dark'] as const
export const HERO_ALIGNS = ['start', 'center', 'end'] as const
export const HERO_PLACES = ['bottom', 'center', 'top'] as const
export const HERO_PANELS = ['none', 'card'] as const
export const HERO_HEADLINES = ['lines', 'run-in', 'pair'] as const
export const HERO_FRAMES = ['bleed', 'inset'] as const

export type HeroPhone = (typeof HERO_PHONES)[number]
export type HeroInk = (typeof HERO_INKS)[number]
export type HeroAlign = (typeof HERO_ALIGNS)[number]
export type HeroPlace = (typeof HERO_PLACES)[number]
export type HeroPanel = (typeof HERO_PANELS)[number]
export type HeroHeadline = (typeof HERO_HEADLINES)[number]
export type HeroFrame = (typeof HERO_FRAMES)[number]

const PHONE = new Set<string>(HERO_PHONES)
const INK = new Set<string>(HERO_INKS)
const ALIGN = new Set<string>(HERO_ALIGNS)
const PLACE = new Set<string>(HERO_PLACES)
const PANEL = new Set<string>(HERO_PANELS)
const HEADLINE = new Set<string>(HERO_HEADLINES)
const FRAME = new Set<string>(HERO_FRAMES)

function pick<T extends string>(value: unknown, allowed: Set<string>, fallback: T): T {
  return typeof value === 'string' && allowed.has(value) ? (value as T) : fallback
}

export function heroPhone(p: Record<string, unknown>): HeroPhone {
  return pick(p.phone, PHONE, 'overlay')
}

export function heroInk(p: Record<string, unknown>): HeroInk {
  return pick(p.ink, INK, 'light')
}

export function heroAlign(p: Record<string, unknown>): HeroAlign {
  return pick(p.align, ALIGN, 'start')
}

export function heroPlace(p: Record<string, unknown>): HeroPlace {
  return pick(p.place, PLACE, 'bottom')
}

export function heroPanel(p: Record<string, unknown>): HeroPanel {
  return pick(p.panel, PANEL, 'none')
}

export function heroHeadline(p: Record<string, unknown>): HeroHeadline {
  return pick(p.headline, HEADLINE, 'lines')
}

export function heroFrame(p: Record<string, unknown>): HeroFrame {
  return pick(p.frame, FRAME, 'bleed')
}

export function heroIsCover(p: Record<string, unknown>): boolean {
  return p.layout !== 'split' && p.layout !== 'text'
}

/** Tone paints a cover when the photo does not fill the section: stacked phone layout, or an inset frame. */
export function coverToneDrawn(p: Record<string, unknown>): boolean {
  if (!heroIsCover(p)) return true
  return heroPhone(p) !== 'overlay' || heroFrame(p) === 'inset'
}

/** True when a Hero needs the options sheet. Defaults add nothing, so an old page stays byte-identical. */
export function heroUsesOptionSheet(p: Record<string, unknown>): boolean {
  if (heroHeadline(p) !== 'lines') return true
  if (!heroIsCover(p)) return false
  if (heroPhone(p) !== 'overlay') return true
  if (heroInk(p) !== 'light') return true
  if (heroAlign(p) !== 'start') return true
  if (heroPlace(p) !== 'bottom') return true
  if (heroPanel(p) !== 'none') return true
  if (heroFrame(p) !== 'bleed') return true
  if (p.size === 'photo') return true
  return coverToneDrawn(p) && (p.tone === 'neutral' || p.tone === 'accent')
}

/** Extra classes on a cover section. Empty when every option is the default. */
export function heroCoverOptionClass(p: Record<string, unknown>): string {
  if (!heroIsCover(p)) return ''
  let cls = ''
  const phone = heroPhone(p)
  if (phone !== 'overlay') cls += ` hero-phone-${phone}`
  if (heroInk(p) === 'dark') cls += ' hero-ink-dark'
  const align = heroAlign(p)
  if (align !== 'start') cls += ` hero-align-${align}`
  const place = heroPlace(p)
  if (place !== 'bottom') cls += ` hero-place-${place}`
  if (heroPanel(p) === 'card') cls += ' hero-panel'
  const headline = heroHeadline(p)
  if (headline !== 'lines') cls += ` hero-${headline}`
  if (heroFrame(p) === 'inset') cls += ' hero-inset'
  if (coverToneDrawn(p) && p.tone === 'neutral') cls += ' hero-band'
  if (coverToneDrawn(p) && p.tone === 'accent') cls += ' hero-accent'
  return cls
}

/** Extra class on a split or text opening when the headline is not today's stacked lines. */
export function heroOpenHeadlineClass(p: Record<string, unknown>): string {
  const headline = heroHeadline(p)
  return headline === 'lines' ? '' : ` hero-${headline}`
}

/** Subheading class when the headline is run-in or a pair. Absent on today's stacked lines. */
export function heroSubClass(p: Record<string, unknown>): string | undefined {
  return heroHeadline(p) === 'lines' ? undefined : 'hero-sub'
}

const COVER_ONLY = ['phone', 'ink', 'align', 'place', 'panel', 'frame'] as const

/** Cover-only fields stored on a split or text hero. */
export function openHeroUnusedOptions(p: Record<string, unknown>): string[] {
  const unused: string[] = []
  for (const name of COVER_ONLY) {
    const value = p[name]
    if (typeof value === 'string' && value) unused.push(name)
  }
  if (p.size === 'photo') unused.push('size')
  return unused
}
