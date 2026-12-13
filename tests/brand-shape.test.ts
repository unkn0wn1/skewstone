import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { scopeThemeCss } from '../app/utils/theme-css'
import { changes } from '../server/db/schema'
import { getBrand } from '../server/services/brand'
import { renderPageHtml, type SiteRenderContext } from '../server/services/render'
import { brandContrastChecks, defaultBrandDoc, validateBrandDoc } from '../shared/brand'
import { sanitizeCss } from '../shared/css/sanitize'
import { emptyPageDoc } from '../shared/page'
import {
  DEFAULT_BRAND_SHAPE,
  DEFAULT_THEME_TOKENS,
  SHAPE_CONTROL_CSS,
  SHAPE_CONTROLS,
  SHAPE_CORNER_CSS,
  SHAPE_CORNERS,
  SHAPE_DENSITIES,
  SHAPE_DENSITY_CSS,
  SHAPE_FRAMED_CSS,
  SHAPE_HEADING_CSS,
  SHAPE_SCALE_CSS,
  SHAPE_SCALES,
  SHAPE_SHADOW_CSS,
  SHAPE_SHADOWS,
  THEME_CSS,
  themeCssFromTokens,
  type BrandShape,
} from '../shared/theme-css'
import { themeLayerCss } from '../shared/themes'
import { callOperation, drain, world } from './agent-helpers'

const REASON = 'The owner asked for this in the chat.'

function site(overrides: Partial<SiteRenderContext> = {}): SiteRenderContext {
  return {
    name: 'Test charity',
    origin: 'https://example.org',
    titlePattern: '{page} | {site}',
    allowIndexing: true,
    defaultSocialImage: null,
    tracking: { ga4: null, gtm: null, plausible: null, cookiebot: null },
    header: null,
    footer: null,
    banner: null,
    menus: {},
    pagesById: {},
    media: {},
    embeds: {},
    ...overrides,
  }
}

function styleOf(html: string): string {
  const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1]
  if (style === undefined) throw new Error('missing style tag')
  return style
}

function page() {
  const doc = emptyPageDoc('Shape')
  doc.blocks = [{ id: 'b_hero1', type: 'Hero', v: 1, props: { heading: 'Keep them warm', tone: 'primary' } }]
  return doc
}

/** The size a clamp() uses at a viewport width. */
function usedPx(value: string, viewport: number): number {
  const match = value.match(/^clamp\((\d+)px, ([\d.]+)vw, (\d+)px\)$/)
  if (!match) throw new Error(value)
  const min = Number(match[1])
  const preferred = (Number(match[2]) / 100) * viewport
  const max = Number(match[3])
  return Math.min(max, Math.max(min, preferred))
}

describe('brand shape', () => {
  it('leaves shape off the default brand and fills an omitted field with today\'s value', () => {
    expect(defaultBrandDoc()).not.toHaveProperty('shape')
    const absent = validateBrandDoc({ schemaVersion: 1 })
    expect(absent.ok).toBe(true)
    if (!absent.ok) return
    expect(absent.doc).not.toHaveProperty('shape')

    const cleared = validateBrandDoc({ schemaVersion: 1, shape: null })
    expect(cleared.ok).toBe(true)
    if (!cleared.ok) return
    expect(cleared.doc).not.toHaveProperty('shape')

    const partial = validateBrandDoc({ schemaVersion: 1, shape: { corners: 'round' } })
    expect(partial.ok).toBe(true)
    if (!partial.ok) return
    expect(partial.doc.shape).toEqual({ ...DEFAULT_BRAND_SHAPE, corners: 'round' })

    const bad = validateBrandDoc({ schemaVersion: 1, shape: { corners: 'blob' } })
    expect(bad.ok).toBe(false)
    if (bad.ok) return
    expect(bad.issues[0]?.message).toMatch(/Corners/)
    expect(bad.issues[0]?.path).toBe('shape.corners')
  })

  it('does not add a contrast warning for a shape', () => {
    const doc = defaultBrandDoc()
    const shaped = { ...doc, shape: { ...DEFAULT_BRAND_SHAPE, corners: 'none' as const } }
    expect(brandContrastChecks(shaped).warnings).toEqual(brandContrastChecks(doc).warnings)
    expect(brandContrastChecks(shaped).blocking).toEqual([])
  })

  it('writes today\'s variables when shape is absent, and each value when it is set', () => {
    expect(themeCssFromTokens(DEFAULT_THEME_TOKENS)).toBe(THEME_CSS)
    expect(themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, DEFAULT_BRAND_SHAPE)).toBe(THEME_CSS)

    for (const corners of SHAPE_CORNERS) {
      const css = themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, { ...DEFAULT_BRAND_SHAPE, corners })
      const value = SHAPE_CORNER_CSS[corners]
      expect(css).toContain(`--radius-card: ${value.card};`)
      expect(css).toContain(`--radius-tile: ${value.tile};`)
      expect(css).toContain(`--radius-media: ${value.media};`)
    }
    for (const controls of SHAPE_CONTROLS) {
      const css = themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, { ...DEFAULT_BRAND_SHAPE, controls })
      expect(css).toContain(`--radius-pill: ${SHAPE_CONTROL_CSS[controls]};`)
    }
    for (const shadow of SHAPE_SHADOWS) {
      const css = themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, { ...DEFAULT_BRAND_SHAPE, shadow })
      const value = SHAPE_SHADOW_CSS[shadow]
      expect(css).toContain(`--shadow-card: ${value.card};`)
      expect(css).toContain(`--shadow-raised: ${value.raised};`)
    }
    for (const density of SHAPE_DENSITIES) {
      const css = themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, { ...DEFAULT_BRAND_SHAPE, density })
      expect(css).toContain(`--section-y: ${SHAPE_DENSITY_CSS[density]};`)
    }
    for (const scale of SHAPE_SCALES) {
      const css = themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, { ...DEFAULT_BRAND_SHAPE, scale })
      const value = SHAPE_SCALE_CSS[scale]
      expect(css).toContain(`--fs-display: ${value.display};`)
      expect(css).toContain(`--fs-h2: ${value.h2};`)
      expect(css).toContain(`--fs-h3: ${value.h3};`)
      expect(css).toContain(`--fs-big: ${value.big};`)
    }
    expect(themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, { ...DEFAULT_BRAND_SHAPE, headings: 'heavy' })).toBe(THEME_CSS)
    expect(themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, { ...DEFAULT_BRAND_SHAPE, headings: 'regular' })).toContain(SHAPE_HEADING_CSS.regular)
    expect(themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, { ...DEFAULT_BRAND_SHAPE, headings: 'light' })).toContain(SHAPE_HEADING_CSS.light)
    const caps = themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, { ...DEFAULT_BRAND_SHAPE, headings: 'caps' })
    expect(caps).toContain('text-transform:uppercase')
    expect(caps).not.toContain(SHAPE_FRAMED_CSS)
    expect(themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, { ...DEFAULT_BRAND_SHAPE, images: 'framed' })).toContain(SHAPE_FRAMED_CSS)
  })

  it('keeps a display-scale heading inside the column at 320px', () => {
    const column = 320 - 40
    const scale = SHAPE_SCALE_CSS.display
    expect(usedPx(scale.display, 320)).toBe(34)
    expect(16 * 0.5 * usedPx(scale.display, 320)).toBeLessThanOrEqual(column)
    expect(usedPx(scale.h2, 320)).toBe(30)
    expect(14 * 0.5 * usedPx(scale.h2, 320)).toBeLessThanOrEqual(column)
    expect(usedPx(scale.h3, 320)).toBe(22)
    expect(14 * 0.5 * usedPx(scale.h3, 320)).toBeLessThanOrEqual(column)
  })

  it('renders today\'s page when shape is absent, and keeps capitals as stored text', async () => {
    const doc = page()
    const brand = defaultBrandDoc()
    const absent = await renderPageHtml({
      doc,
      pageId: 'pg_shape',
      versionId: 'ver_1',
      path: '/',
      site: site({ brand, themeCss: themeCssFromTokens(brand.tokens, brand.fonts) }),
    })
    const explicit = await renderPageHtml({
      doc,
      pageId: 'pg_shape',
      versionId: 'ver_1',
      path: '/',
      site: site({
        brand: { ...brand, shape: DEFAULT_BRAND_SHAPE },
        themeCss: themeCssFromTokens(brand.tokens, brand.fonts, DEFAULT_BRAND_SHAPE),
      }),
    })
    expect(styleOf(explicit.html)).toBe(styleOf(absent.html))

    const shape: BrandShape = { ...DEFAULT_BRAND_SHAPE, headings: 'caps' }
    const caps = await renderPageHtml({
      doc,
      pageId: 'pg_shape',
      versionId: 'ver_1',
      path: '/',
      site: site({ brand: { ...brand, shape }, themeCss: themeCssFromTokens(brand.tokens, brand.fonts, shape) }),
    })
    expect(caps.html).toContain('Keep them warm')
    expect(caps.html).not.toContain('KEEP THEM WARM')
    expect(styleOf(caps.html)).toContain('text-transform:uppercase')
  })

  it('drops the showcase :root block when a shape is set and keeps the rest of the layer', async () => {
    const full = themeLayerCss('showcase')
    const dropped = themeLayerCss('showcase', { omitRoot: true })
    expect(Buffer.byteLength(full, 'utf8') - Buffer.byteLength(dropped, 'utf8')).toBe(521)
    expect(dropped.startsWith('body{')).toBe(true)
    expect(dropped).not.toContain('--radius-card:22px')
    expect(dropped).toContain('.split picture::before')
    expect(() => sanitizeCss(dropped, { scope: 'site', mode: 'check' })).not.toThrow()
    expect(themeLayerCss('default', { omitRoot: true })).toBe('')

    const doc = page()
    const open = await renderPageHtml({
      doc,
      pageId: 'pg_shape',
      versionId: 'ver_1',
      path: '/',
      site: site({
        brand: { ...defaultBrandDoc(), theme: 'showcase' },
        themeCss: themeCssFromTokens(DEFAULT_THEME_TOKENS),
      }),
    })
    const shape: BrandShape = { ...DEFAULT_BRAND_SHAPE, corners: 'round' }
    const closed = await renderPageHtml({
      doc,
      pageId: 'pg_shape',
      versionId: 'ver_1',
      path: '/',
      site: site({
        brand: { ...defaultBrandDoc(), theme: 'showcase', shape },
        themeCss: themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, shape),
      }),
    })
    expect(styleOf(open.html)).toContain('--radius-card:22px')
    expect(styleOf(open.html)).toContain('8vw,108px')
    expect(styleOf(closed.html)).not.toContain('--radius-card:22px')
    expect(styleOf(closed.html)).not.toContain('8vw,108px')
    expect(styleOf(closed.html)).toContain('--radius-card: 28px')
    expect(styleOf(closed.html)).toContain('.split picture::before')
    expect(styleOf(closed.html).indexOf('--radius-card: 28px')).toBeLessThan(styleOf(closed.html).indexOf('.split picture::before'))
  })

  it('scopes a shaped sheet to the canvas', () => {
    const css = themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, { ...DEFAULT_BRAND_SHAPE, headings: 'caps', images: 'framed', corners: 'round' })
    const scoped = scopeThemeCss(css, '.sb-brand-preview')
    expect(scoped).toContain('.sb-brand-preview {')
    expect(scoped).toContain('--radius-card: 28px')
    expect(scoped).toContain('text-transform:uppercase')
    expect(scoped).toContain('.sb-brand-preview .split img')
  })

  it('edits shape through the agent, publishes it, and undo restores the previous brand', async () => {
    const w = await world()
    callOperation(w.ctx, w.agent, 'edit_brand', { set: { customCss: '.undo-shape-base { color: blue; }' }, reason: REASON })
    callOperation(w.ctx, w.agent, 'publish_brand', { reason: REASON })
    await drain(w)

    const edited = callOperation(w.ctx, w.agent, 'edit_brand', {
      set: { shape: { corners: 'round', images: 'framed' } },
      reason: 'The owner asked for rounder cards and framed photos.',
    }) as { doc: { shape: BrandShape; customCss?: string } }
    expect(edited.doc.shape).toEqual({ ...DEFAULT_BRAND_SHAPE, corners: 'round', images: 'framed' })
    expect(edited.doc.customCss).toContain('undo-shape-base')
    callOperation(w.ctx, w.agent, 'publish_brand', { reason: 'The owner approved the new shape.' })
    await drain(w)
    expect(getBrand(w.ctx).doc.shape?.corners).toBe('round')

    const row = w.ctx.db
      .select()
      .from(changes)
      .where(eq(changes.kind, 'snapshot'))
      .orderBy(changes.createdAt)
      .all()
      .filter((entry) => (entry.snapshot as { op?: string } | null)?.op === 'publish_brand')
      .at(-1)!
    await callOperation(w.ctx, w.agent, 'undo_change', { change_id: row.id, reason: 'Restore the previous brand.' })
    await drain(w)
    const restored = getBrand(w.ctx)
    expect(restored.doc.shape).toBeUndefined()
    expect(restored.doc.customCss).toContain('undo-shape-base')

    callOperation(w.ctx, w.agent, 'edit_brand', {
      set: { shape: { headings: 'caps' } },
      reason: 'The owner asked for capital headings.',
    })
    const cleared = callOperation(w.ctx, w.agent, 'edit_brand', {
      unset: ['shape'],
      reason: 'The owner asked to put the shape back.',
    }) as { doc: { shape?: BrandShape } }
    expect(cleared.doc.shape).toBeUndefined()

    const rejected = validateBrandDoc({ ...getBrand(w.ctx).doc, shape: { shadow: 'glow' } })
    expect(rejected.ok).toBe(false)
  })
})
