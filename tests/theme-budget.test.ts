import { describe, expect, it } from 'vitest'
import { CORE_BLOCKS, SAMPLE_EMBED_ID, SAMPLE_MEDIA_ID, SAMPLE_VIDEO_ID } from '../shared/blocks/library'
import { defaultBrandDoc } from '../shared/brand'
import { componentCss } from '../shared/css/component'
import { BLOCK_CSS_MAX_BYTES, CARD_LAYOUT_CSS_MAX_BYTES, CHROME_CSS_MAX_BYTES, COLUMNS_CSS_MAX_BYTES, COMPONENT_CSS_MAX_BYTES, COMPONENT_CSS_PAGE_MAX_BYTES, CTA_LAYOUT_CSS_MAX_BYTES, DARK_SECTION_CSS_MAX_BYTES, FAQ_COLUMNS_CSS_MAX_BYTES, FOCAL_CSS_MAX_BYTES, GALLERY_LAYOUT_CSS_MAX_BYTES, GLASS_CSS_PAGE_MAX_BYTES, HERO_COVER_CSS_MAX_BYTES, HERO_OPTIONS_CSS_MAX_BYTES, SEARCH_CSS_MAX_BYTES, PLUGIN_CSS_PAGE_MAX_BYTES, PRICING_CSS_MAX_BYTES, PRIMITIVES_CSS_MAX_BYTES, SECTION_CSS_MAX_BYTES, SHAPE_CSS_MAX_BYTES, SHELL_CSS_MAX_BYTES, SITE_CSS_MAX_BYTES, STATS_LAYOUT_CSS_MAX_BYTES, STYLE_MAX_BYTES, TEAM_CSS_MAX_BYTES, TESTIMONIALS_CSS_MAX_BYTES, TEXT_IMAGE_STYLE_CSS_MAX_BYTES, THEME_LAYER_CSS_MAX_BYTES, TIMELINE_CSS_MAX_BYTES } from '../shared/css/limits'
import { sanitizeCss } from '../shared/css/sanitize'
import { HOSTED_FONT_KEYS, HOSTED_FONT_LIMIT, hostedFontFaceCss, type HostedFontKey } from '../shared/fonts'
import { GLASS_PLUGIN_STEP_ASIDE_CSS as GLASS_PLUGIN_CSS, GLASS_STEP_ASIDE_CSS, isGlassType } from '../shared/glass'
import { emptyPageDoc, type PageDoc } from '../shared/page'
import { PLUGIN_CSS_MAX_BYTES } from '../shared/plugins/limits'
import { compileTemplate } from '../shared/plugins/template'
import { richTextFromParagraphs } from '../shared/richtext'
import { defaultSitePartDoc, type BannerDoc, type FooterDoc, type HeaderDoc, type MenuDoc } from '../shared/site-parts'
import {
  BANNER_ACCENT_CSS,
  BUTTON_ROW_CSS,
  CARD_LAYOUT_CSS,
  COLUMNS_CSS,
  CTA_LAYOUT_CSS,
  CONTACT_CSS,
  FAQ_COLUMNS_CSS,
  DEFAULT_BRAND_SHAPE,
  DEFAULT_THEME_TOKENS,
  SHAPE_CONTROLS,
  SHAPE_CORNERS,
  SHAPE_DENSITIES,
  SHAPE_HEADINGS,
  SHAPE_IMAGES,
  SHAPE_SCALES,
  SHAPE_SHADOWS,
  DONATE_PREVIEW_CSS,
  FOOTER_COLUMNS_CSS,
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
  PROSE_QUOTE_CSS,
  RHYTHM_CSS,
  SEARCH_CHROME_CSS,
  SEARCH_CSS,
  SK_PRIMITIVES_CSS,
  PRICING_CSS,
  SPACE_CSS,
  GALLERY_LAYOUT_CSS,
  STATS_LAYOUT_CSS,
  TEAM_CSS,
  TESTIMONIALS_CSS,
  TEXT_IMAGE_STYLE_CSS,
  THEME_CSS,
  TIMELINE_CSS,
  THERMOMETER_CSS,
  NAV_CTA_CSS,
  TILE_CSS,
  UTILITY_CSS,
  brandChromeCss,
  darkSectionCss,
  themeCssFromTokens,
  type BrandShape,
} from '../shared/theme-css'
import { THEME_KEYS, themeLayerCss } from '../shared/themes'
import type { PluginBlockRuntime } from '../server/services/plugins/runtime'
import { CONSENT_CSS, renderPageHtml, type MediaCatalogEntry, type SiteRenderContext } from '../server/services/render'

const DEFAULT_BODY = 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

/** The families with the longest @font-face rules, up to the schema cap. A page cannot load more than that. */
function longestHostedKeys(limit = HOSTED_FONT_LIMIT): HostedFontKey[] {
  return [...HOSTED_FONT_KEYS]
    .sort((a, b) => Buffer.byteLength(hostedFontFaceCss([b]), 'utf8') - Buffer.byteLength(hostedFontFaceCss([a]), 'utf8') || a.localeCompare(b))
    .slice(0, limit)
}

function focalRule(x: number, y: number): string {
  return `img.fp-${x}-${y}{object-position:${x}% ${y}%}`
}

/** The 26 longest distinct focal rules: (100, 100) then (100, 99) down to (100, 75). */
function longestFocalPairs(): Array<[number, number]> {
  const pairs: Array<[number, number]> = [[100, 100]]
  for (let y = 99; y >= 75; y--) pairs.push([100, y])
  return pairs
}

function padTo(emit: (css: string) => string, target: number): string {
  const bare = Buffer.byteLength(emit('.budget{--pad:}'), 'utf8')
  const css = `.budget{--pad:${'a'.repeat(target - bare)}}`
  const out = emit(css)
  if (Buffer.byteLength(out, 'utf8') !== target) throw new Error(`emitted ${Buffer.byteLength(out, 'utf8')} bytes, wanted ${target}`)
  return css
}

function utf8(text: string): number {
  return Buffer.byteLength(text, 'utf8')
}

describe('theme budget', () => {
  it('keeps every built-in sheet inside its own cap, and the page cap is the sum', () => {
    // The shell cap is not STYLE_MAX minus the other allowances. That subtraction would let the shell grow into them.
    expect(utf8(HERO_COVER_CSS)).toBeLessThanOrEqual(HERO_COVER_CSS_MAX_BYTES)
    expect(utf8(HERO_OPTIONS_CSS)).toBeLessThanOrEqual(HERO_OPTIONS_CSS_MAX_BYTES)
    expect(utf8(SK_PRIMITIVES_CSS)).toBeLessThanOrEqual(PRIMITIVES_CSS_MAX_BYTES)
    expect(utf8(CARD_LAYOUT_CSS)).toBeLessThanOrEqual(CARD_LAYOUT_CSS_MAX_BYTES)
    const dark = utf8(darkSectionCss(DEFAULT_THEME_TOKENS))
    expect(utf8(darkSectionCss({ ...DEFAULT_THEME_TOKENS, ink: '#111', paper: '#eee' }))).toBe(dark)
    expect(dark).toBeLessThanOrEqual(DARK_SECTION_CSS_MAX_BYTES)
    expect(utf8(STATS_LAYOUT_CSS)).toBeLessThanOrEqual(STATS_LAYOUT_CSS_MAX_BYTES)
    expect(utf8(TEAM_CSS)).toBeLessThanOrEqual(TEAM_CSS_MAX_BYTES)
    expect(utf8(TESTIMONIALS_CSS)).toBeLessThanOrEqual(TESTIMONIALS_CSS_MAX_BYTES)
    expect(utf8(TIMELINE_CSS)).toBeLessThanOrEqual(TIMELINE_CSS_MAX_BYTES)
    expect(utf8(CTA_LAYOUT_CSS)).toBeLessThanOrEqual(CTA_LAYOUT_CSS_MAX_BYTES)
    expect(utf8(GALLERY_LAYOUT_CSS)).toBeLessThanOrEqual(GALLERY_LAYOUT_CSS_MAX_BYTES)
    expect(utf8(TEXT_IMAGE_STYLE_CSS)).toBeLessThanOrEqual(TEXT_IMAGE_STYLE_CSS_MAX_BYTES)
    expect(utf8(FAQ_COLUMNS_CSS)).toBeLessThanOrEqual(FAQ_COLUMNS_CSS_MAX_BYTES)
    expect(utf8(PRICING_CSS)).toBeLessThanOrEqual(PRICING_CSS_MAX_BYTES)
    expect(utf8(COLUMNS_CSS)).toBeLessThanOrEqual(COLUMNS_CSS_MAX_BYTES)
    expect(utf8(SEARCH_CSS)).toBeLessThanOrEqual(SEARCH_CSS_MAX_BYTES)
    expect(PLUGIN_CSS_MAX_BYTES).toBe(PLUGIN_CSS_PAGE_MAX_BYTES)
    const shell = utf8(THEME_CSS + HEART_CSS + UTILITY_CSS + NAV_CTA_CSS + BANNER_ACCENT_CSS + FOOTER_COLUMNS_CSS + OVER_HERO_CSS + TILE_CSS + HERO_CAROUSEL_CSS + SEARCH_CHROME_CSS)
    const blocks = utf8(THERMOMETER_CSS + PICKER_CSS + DONATE_PREVIEW_CSS + RHYTHM_CSS + CONTACT_CSS + SPACE_CSS + BUTTON_ROW_CSS + PROSE_QUOTE_CSS + LOGO_CLOUD_CSS + HERO_VIDEO_CSS + HERO_SIZE_CSS + HERO_LAYOUT_CSS + HERO_COVER_CSS + HERO_OPTIONS_CSS + SK_PRIMITIVES_CSS + CARD_LAYOUT_CSS + darkSectionCss(DEFAULT_THEME_TOKENS) + STATS_LAYOUT_CSS + TEAM_CSS + TESTIMONIALS_CSS + TIMELINE_CSS + CTA_LAYOUT_CSS + GALLERY_LAYOUT_CSS + TEXT_IMAGE_STYLE_CSS + FAQ_COLUMNS_CSS + PRICING_CSS + COLUMNS_CSS + SEARCH_CSS)
    expect(shell).toBeLessThanOrEqual(SHELL_CSS_MAX_BYTES)
    expect(blocks).toBeLessThanOrEqual(BLOCK_CSS_MAX_BYTES)

    let largestLayer = 0
    for (const key of THEME_KEYS) {
      const raw = themeLayerCss(key)
      if (!raw) continue
      largestLayer = Math.max(largestLayer, utf8(sanitizeCss(raw, { scope: 'site', mode: 'emit' })))
    }
    expect(largestLayer).toBeLessThanOrEqual(THEME_LAYER_CSS_MAX_BYTES)

    const chrome = brandChromeCss({ logoPill: '#123456' }, { columns: true, overHero: true })
    const longestHosted = longestHostedKeys()
    expect(longestHosted).toEqual(['atkinson-hyperlegible', 'source-serif-4', 'space-grotesk'])
    // Fonts rewrite two :root values. The default heading value is var(--font-body).
    const fontReserve = utf8(themeCssFromTokens(DEFAULT_THEME_TOKENS, { body: 'B'.repeat(160), heading: 'A'.repeat(160), hosted: longestHosted })) - utf8(THEME_CSS)
    expect(fontReserve).toBe(utf8(hostedFontFaceCss(longestHosted)) + (160 - utf8(DEFAULT_BODY)) + (160 - utf8('var(--font-body)')))
    expect(utf8(CONSENT_CSS) + utf8(chrome) + fontReserve).toBeLessThanOrEqual(CHROME_CSS_MAX_BYTES)

    const focal26 = utf8(focalRule(100, 100)) + 25 * utf8(focalRule(100, 99))
    expect(focal26).toBeLessThanOrEqual(FOCAL_CSS_MAX_BYTES)

    expect(themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, DEFAULT_BRAND_SHAPE)).toBe(THEME_CSS)
    let shapeAddition = 0
    for (const corners of SHAPE_CORNERS) {
      for (const controls of SHAPE_CONTROLS) {
        for (const shadow of SHAPE_SHADOWS) {
          for (const density of SHAPE_DENSITIES) {
            for (const scale of SHAPE_SCALES) {
              for (const headings of SHAPE_HEADINGS) {
                for (const images of SHAPE_IMAGES) {
                  const shape: BrandShape = { corners, controls, shadow, density, scale, headings, images }
                  const added = utf8(themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, shape)) - utf8(THEME_CSS)
                  if (added > shapeAddition) shapeAddition = added
                }
              }
            }
          }
        }
      }
    }
    expect(shapeAddition).toBeLessThanOrEqual(SHAPE_CSS_MAX_BYTES)

    expect(STYLE_MAX_BYTES).toBe(
      SHELL_CSS_MAX_BYTES + SITE_CSS_MAX_BYTES + SECTION_CSS_MAX_BYTES + BLOCK_CSS_MAX_BYTES + PLUGIN_CSS_PAGE_MAX_BYTES + COMPONENT_CSS_PAGE_MAX_BYTES + GLASS_CSS_PAGE_MAX_BYTES + THEME_LAYER_CSS_MAX_BYTES + CHROME_CSS_MAX_BYTES + FOCAL_CSS_MAX_BYTES + SHAPE_CSS_MAX_BYTES,
    )
    expect(shell + blocks + SITE_CSS_MAX_BYTES + SECTION_CSS_MAX_BYTES + PLUGIN_CSS_PAGE_MAX_BYTES + COMPONENT_CSS_PAGE_MAX_BYTES + GLASS_CSS_PAGE_MAX_BYTES + THEME_LAYER_CSS_MAX_BYTES + CHROME_CSS_MAX_BYTES + focal26 + SHAPE_CSS_MAX_BYTES).toBeLessThanOrEqual(STYLE_MAX_BYTES)
  })

  // Every sheet is on this page, and every reserve is full.
  it('renders a showcase page with every sheet and every reserve full', async () => {
    const pairs = longestFocalPairs()
    expect(pairs).toHaveLength(26)
    const focalIds = pairs.map((_, index) => `med_${String(index + 1).padStart(26, '0')}`)
    const photo = (index: number) => ({ media: focalIds[index]!, alt: 'A rescued animal' })
    const media: Record<string, MediaCatalogEntry> = {
      [SAMPLE_MEDIA_ID]: { id: SAMPLE_MEDIA_ID, width: 1280, height: 720, alt: null, decorative: false, status: 'ready', kind: 'image', mime: 'image/jpeg', cropRatios: [] },
      [SAMPLE_VIDEO_ID]: { id: SAMPLE_VIDEO_ID, width: null, height: null, alt: null, decorative: false, status: 'ready', kind: 'video', mime: 'video/mp4', cropRatios: [] },
    }
    pairs.forEach(([x, y], index) => {
      const id = focalIds[index]!
      media[id] = { id, width: 100, height: 100, focalX: x, focalY: y, alt: null, decorative: false, status: 'ready', kind: 'image', mime: 'image/jpeg', cropRatios: [] }
    })

    const doc = emptyPageDoc('Showcase')
    const quote = richTextFromParagraphs(['A short story.'])
    quote.content.push({ type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'They gave her a second chance.' }] }] })
    doc.blocks = CORE_BLOCKS.map((block) => {
      const props = { ...(block.sample as Record<string, unknown>) }
      if (block.type === 'Hero') {
        props.mode = 'image-carousel'
        props.layout = 'split'
        props.size = 'tall'
        props.slides = [
          { image: props.image, heading: 'A warm bed tonight' },
          { image: props.image, heading: 'Food and treatment' },
        ]
      }
      if (block.type === 'RichText') {
        props.content = quote
        props.background = 'warm'
      }
      if (block.type === 'Quote') props.background = 'dark'
      if (block.type === 'ImpactTiers') props.layout = 'picker'
      if (block.type === 'CardGrid') {
        props.layout = 'plain'
        props.columns = '2'
      }
      if (block.type === 'Stats') props.layout = 'band'
      if (block.type === 'CallToAction') props.layout = 'panel'
      if (block.type === 'Gallery') {
        props.layout = 'mosaic'
        props.images = pairs.slice(0, 24).map((_, index) => photo(index))
      }
      if (block.type === 'FAQ') props.layout = 'columns'
      if (block.type === 'Image') props.image = photo(24)
      if (block.type === 'TextAndImage') {
        props.image = photo(25)
        props.style = 'bleed'
      }
      const slug = block.type.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16)
      return { id: `b_${slug}`, type: block.type, v: block.version, props }
    })
    const sectionCss = padTo((css) => sanitizeCss(css, { scope: 'section', sectionId: 'b_divider', mode: 'emit' }), SECTION_CSS_MAX_BYTES)
    const divider = doc.blocks.find((block) => block.type === 'Divider')
    if (!divider) throw new Error('missing divider')
    divider.css = sectionCss

    doc.blocks.push(
      { id: 'b_gifttiers', type: 'gift-tiers/Tiers', v: 1, props: {} },
      { id: 'b_pluginquotes', type: 'testimonials/Testimonials', v: 1, props: {} },
      { id: 'b_columns01', type: 'Columns', v: 1, props: { ratio: '1:1', gap: 'small', stack: [0, 1], columns: [{ align: 'top', blocks: [] }, { align: 'top', blocks: [] }] } },
      {
        id: 'b_herocover',
        type: 'Hero',
        v: 1,
        props: {
          heading: 'A cover with two buttons',
          subheading: 'Blankets and food.',
          eyebrow: 'Winter',
          image: { media: SAMPLE_MEDIA_ID, alt: 'A rescued animal' },
          cta: { label: 'Give', href: '#donate' },
          secondary: { label: 'Our work', href: '/work' },
          phone: 'stack',
        },
      },
    )

    const pluginCss = padTo((css) => sanitizeCss(css, { scope: 'plugin', pluginType: 'gift-tiers/Tiers', mode: 'emit' }), PLUGIN_CSS_PAGE_MAX_BYTES)
    const gift = pluginRuntime('gift-tiers/Tiers', '<ul class="gift-wrap"><li>A meal</li></ul>', pluginCss)
    const quotes = pluginRuntime('testimonials/Testimonials', '<ul class="testimonials"><li>Kind words</li></ul>', '')
    const heroTypeCss = padTo((css) => componentCss('Hero', css, 'emit'), COMPONENT_CSS_MAX_BYTES)
    const quoteTypeCss = padTo((css) => componentCss('Quote', css, 'emit'), COMPONENT_CSS_MAX_BYTES)
    expect(Buffer.byteLength(heroTypeCss, 'utf8')).toBeLessThanOrEqual(COMPONENT_CSS_MAX_BYTES)
    expect(Buffer.byteLength(quoteTypeCss, 'utf8')).toBeLessThanOrEqual(COMPONENT_CSS_MAX_BYTES)

    const tintTypes = [...new Set(doc.blocks.map((block) => block.type))].filter(isGlassType)
    const tint = '#112233'
    const tintCss = tintTypes.map((type) => `[data-sb-type="${type}"]{--sk-glass-tint:${tint}}`).join('')
    const glassBytes = Buffer.byteLength(GLASS_STEP_ASIDE_CSS + GLASS_PLUGIN_CSS['gift-tiers/Tiers'] + GLASS_PLUGIN_CSS['testimonials/Testimonials'] + tintCss, 'utf8')
    expect(glassBytes).toBeLessThanOrEqual(GLASS_CSS_PAGE_MAX_BYTES)

    const fonts = { body: 'B'.repeat(160), heading: 'A'.repeat(160), hosted: longestHostedKeys() }
    const themeCss = themeCssFromTokens(DEFAULT_THEME_TOKENS, fonts)
    const fontBytes = Buffer.byteLength(themeCss, 'utf8') - Buffer.byteLength(THEME_CSS, 'utf8')
    const chrome = brandChromeCss({ logoPill: '#123456' }, { columns: true, overHero: true })
    const header: HeaderDoc = {
      schemaVersion: 1,
      style: 'mega',
      menuKey: 'main',
      cta: { label: 'Donate', target: { type: 'url', url: 'https://example.org/donate' }, icon: 'heart' },
      utility: { label: 'Report', target: { type: 'url', url: 'https://example.org/report' } },
      appearance: 'light',
      overHero: true,
    }
    const menu: MenuDoc = {
      schemaVersion: 1,
      items: [{
        id: 'b_menu0001',
        label: 'About',
        target: { type: 'url', url: '/about' },
        children: [{ id: 'b_menu0002', label: 'Team', target: { type: 'url', url: '/team' }, featured: true }],
      }],
    }
    const siteCss = padTo((css) => sanitizeCss(css, { scope: 'site', mode: 'emit' }), SITE_CSS_MAX_BYTES)
    const site: SiteRenderContext = {
      name: 'Example charity',
      origin: 'https://example.org',
      titlePattern: '{page} | {site}',
      allowIndexing: true,
      defaultSocialImage: null,
      tracking: { ga4: 'G-ABC123XYZ', gtm: null, plausible: null, cookiebot: null },
      header: { id: 'sp_header', doc: header },
      footer: { id: 'sp_footer', doc: { ...(defaultSitePartDoc('footer') as FooterDoc), layout: 'columns' } },
      banner: { id: 'sp_banner', doc: { schemaVersion: 1, enabled: true, message: 'Open today', link: null, tone: 'accent' } satisfies BannerDoc },
      brand: { ...defaultBrandDoc(), theme: 'showcase', tokens: { ...DEFAULT_THEME_TOKENS, logoPill: '#123456' }, fonts, customCss: siteCss },
      themeCss,
      menus: { main: { id: 'sp_menu', doc: menu } },
      pagesById: {},
      media,
      mediaComplete: true,
      embeds: { [SAMPLE_EMBED_ID]: { id: SAMPLE_EMBED_ID, provider: 'virtuous', name: 'Example donation form', config: { formId: 'example-form' } } },
      pluginBlocks: { 'gift-tiers/Tiers': gift, 'testimonials/Testimonials': quotes },
      componentCss: { Hero: heroTypeCss, Quote: quoteTypeCss },
      glass: { enabled: true, types: Object.fromEntries(tintTypes.map((type) => [type, { tint }])) },
    }

    const rendered = await renderPageHtml({ doc: doc as PageDoc, pageId: 'pg_worst', versionId: 'ver_1', path: '/', site, now: new Date('2026-11-23T01:00:00.000Z') })
    const style = rendered.html.match(/<style>([\s\S]*?)<\/style>/)?.[1]
    if (style === undefined) throw new Error('missing style tag')
    const bytes = Buffer.byteLength(style, 'utf8')
    const shell = Buffer.byteLength(THEME_CSS + HEART_CSS + UTILITY_CSS + BANNER_ACCENT_CSS + FOOTER_COLUMNS_CSS + OVER_HERO_CSS + TILE_CSS + HERO_CAROUSEL_CSS, 'utf8')
    const blocks = Buffer.byteLength(THERMOMETER_CSS + PICKER_CSS + DONATE_PREVIEW_CSS + RHYTHM_CSS + CONTACT_CSS + SPACE_CSS + BUTTON_ROW_CSS + PROSE_QUOTE_CSS + LOGO_CLOUD_CSS + HERO_VIDEO_CSS + HERO_SIZE_CSS + HERO_LAYOUT_CSS + HERO_COVER_CSS + HERO_OPTIONS_CSS + SK_PRIMITIVES_CSS + CARD_LAYOUT_CSS + darkSectionCss(DEFAULT_THEME_TOKENS) + STATS_LAYOUT_CSS + TEAM_CSS + TESTIMONIALS_CSS + TIMELINE_CSS + CTA_LAYOUT_CSS + GALLERY_LAYOUT_CSS + TEXT_IMAGE_STYLE_CSS + FAQ_COLUMNS_CSS + PRICING_CSS + COLUMNS_CSS + SEARCH_CSS, 'utf8')
    const focal = Buffer.byteLength(pairs.map(([x, y]) => focalRule(x, y)).join(''), 'utf8')
    const showcase = themeLayerCss('showcase')
    if (!showcase) throw new Error('missing showcase layer')
    const themeLayer = utf8(sanitizeCss(showcase, { scope: 'site', mode: 'emit' }))
    const chromeBytes = Buffer.byteLength(chrome, 'utf8')
    const consent = Buffer.byteLength(CONSENT_CSS, 'utf8')
    const accounted = shell + fontBytes + chromeBytes + blocks + themeLayer + glassBytes + SITE_CSS_MAX_BYTES + PLUGIN_CSS_PAGE_MAX_BYTES + COMPONENT_CSS_PAGE_MAX_BYTES + SECTION_CSS_MAX_BYTES + focal + consent
    expect(style).toContain('.split picture::before')
    expect(style).toContain(HERO_VIDEO_CSS.trim())
    expect(style).toContain(HERO_SIZE_CSS)
    expect(style).toContain(HERO_LAYOUT_CSS.trim())
    expect(style).toContain(HERO_COVER_CSS.trim())
    expect(style).toContain(HERO_OPTIONS_CSS.trim())
    expect(style).toContain(SK_PRIMITIVES_CSS.trim())
    expect(style).toContain(CARD_LAYOUT_CSS.trim())
    expect(style).toContain(darkSectionCss(DEFAULT_THEME_TOKENS).trim())
    expect(style).toContain(STATS_LAYOUT_CSS.trim())
    expect(style).toContain(TEAM_CSS.trim())
    expect(style).toContain(TESTIMONIALS_CSS.trim())
    expect(style).toContain(TIMELINE_CSS.trim())
    expect(style).toContain(CTA_LAYOUT_CSS.trim())
    expect(style).toContain(GALLERY_LAYOUT_CSS.trim())
    expect(style).toContain(TEXT_IMAGE_STYLE_CSS.trim())
    expect(style).toContain(FAQ_COLUMNS_CSS.trim())
    expect(style).toContain(PRICING_CSS.trim())
    expect(style).toContain(COLUMNS_CSS.trim())
    expect(style).toContain(CONSENT_CSS)
    expect(style).toContain('fp-100-100')
    expect(bytes).toBe(accounted)
    expect(bytes).toBeLessThanOrEqual(STYLE_MAX_BYTES)
    expect(STYLE_MAX_BYTES - bytes).toBe(
      (SHELL_CSS_MAX_BYTES - shell) + (CHROME_CSS_MAX_BYTES - (fontBytes + chromeBytes + consent)) + (THEME_LAYER_CSS_MAX_BYTES - themeLayer) + SHAPE_CSS_MAX_BYTES + (BLOCK_CSS_MAX_BYTES - blocks) + (GLASS_CSS_PAGE_MAX_BYTES - glassBytes) + (FOCAL_CSS_MAX_BYTES - focal),
    )
    // The same page was over the previous 100,349-byte cap.
    expect(bytes).toBeGreaterThan(100349)
  })
})

function pluginRuntime(storedType: string, template: string, css: string): PluginBlockRuntime {
  return {
    storedType,
    pluginId: storedType.split('/')[0]!,
    css,
    head: [],
    csp: { img: [], frame: [], connect: [], font: [] },
    settings: {},
    computed: [],
    render: compileTemplate(template, { fields: [], computed: [] }),
  }
}
