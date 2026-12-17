import { describe, expect, it } from 'vitest'
import { CORE_BLOCKS, SAMPLE_EMBED_ID, SAMPLE_MEDIA_ID, SAMPLE_VIDEO_ID } from '../shared/blocks/library'
import { defaultBrandDoc } from '../shared/brand'
import { componentCss } from '../shared/css/component'
import { BLOCK_CSS_MAX_BYTES, CARD_LAYOUT_CSS_MAX_BYTES, CHROME_CSS_MAX_BYTES, COLUMNS_CSS_MAX_BYTES, COMPONENT_CSS_MAX_BYTES, COMPONENT_CSS_PAGE_MAX_BYTES, CTA_LAYOUT_CSS_MAX_BYTES, DARK_SECTION_CSS_MAX_BYTES, FAQ_COLUMNS_CSS_MAX_BYTES, FOCAL_CSS_MAX_BYTES, GALLERY_LAYOUT_CSS_MAX_BYTES, GLASS_CSS_PAGE_MAX_BYTES, HERO_COVER_CSS_MAX_BYTES, PLUGIN_CSS_PAGE_MAX_BYTES, PRICING_CSS_MAX_BYTES, PRIMITIVES_CSS_MAX_BYTES, SECTION_CSS_MAX_BYTES, SHAPE_CSS_MAX_BYTES, SHELL_CSS_MAX_BYTES, SITE_CSS_MAX_BYTES, STATS_LAYOUT_CSS_MAX_BYTES, STYLE_MAX_BYTES, TEAM_CSS_MAX_BYTES, TESTIMONIALS_CSS_MAX_BYTES, TEXT_IMAGE_STYLE_CSS_MAX_BYTES, THEME_LAYER_CSS_MAX_BYTES, TIMELINE_CSS_MAX_BYTES } from '../shared/css/limits'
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
  SHAPE_FRAMED_CSS,
  SHAPE_HEADING_CSS,
  SHAPE_HEADINGS,
  SHAPE_IMAGES,
  SHAPE_SCALES,
  SHAPE_SHADOWS,
  DONATE_PREVIEW_CSS,
  FOOTER_COLUMNS_CSS,
  HEART_CSS,
  HERO_CAROUSEL_CSS,
  HERO_COVER_CSS,
  HERO_LAYOUT_CSS,
  HERO_SIZE_CSS,
  HERO_VIDEO_CSS,
  LOGO_CLOUD_CSS,
  OVER_HERO_CSS,
  PICKER_CSS,
  PROSE_QUOTE_CSS,
  RHYTHM_CSS,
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

describe('theme budget', () => {
  it('keeps every built-in sheet inside its own cap, and the page cap is the sum', () => {
    // The shell cap is not STYLE_MAX minus the other allowances. That subtraction would let the shell grow into them.
    expect(SHELL_CSS_MAX_BYTES).toBe(29962)
    expect(Buffer.byteLength(HERO_VIDEO_CSS, 'utf8')).toBe(2217)
    expect(Buffer.byteLength(HERO_SIZE_CSS, 'utf8')).toBe(417)
    expect(Buffer.byteLength(HERO_LAYOUT_CSS, 'utf8')).toBe(2884)
    expect(Buffer.byteLength(HERO_COVER_CSS, 'utf8')).toBe(452)
    expect(HERO_COVER_CSS_MAX_BYTES).toBe(452)
    expect(Buffer.byteLength(SK_PRIMITIVES_CSS, 'utf8')).toBe(1203)
    expect(Buffer.byteLength(CARD_LAYOUT_CSS, 'utf8')).toBe(1086)
    expect(Buffer.byteLength(darkSectionCss(DEFAULT_THEME_TOKENS), 'utf8')).toBe(252)
    expect(Buffer.byteLength(darkSectionCss({ ...DEFAULT_THEME_TOKENS, ink: '#111', paper: '#eee' }), 'utf8')).toBe(252)
    expect(Buffer.byteLength(STATS_LAYOUT_CSS, 'utf8')).toBe(919)
    expect(Buffer.byteLength(TESTIMONIALS_CSS, 'utf8')).toBe(783)
    expect(Buffer.byteLength(TIMELINE_CSS, 'utf8')).toBe(1073)
    expect(Buffer.byteLength(CTA_LAYOUT_CSS, 'utf8')).toBe(1285)
    expect(Buffer.byteLength(TEXT_IMAGE_STYLE_CSS, 'utf8')).toBe(1203)
    expect(Buffer.byteLength(FAQ_COLUMNS_CSS, 'utf8')).toBe(248)
    expect(Buffer.byteLength(PRICING_CSS, 'utf8')).toBe(1306)
    expect(Buffer.byteLength(COLUMNS_CSS, 'utf8')).toBe(876)
    expect(COLUMNS_CSS_MAX_BYTES).toBe(876)
    expect(PRIMITIVES_CSS_MAX_BYTES).toBe(1203)
    expect(CARD_LAYOUT_CSS_MAX_BYTES).toBe(1086)
    expect(Buffer.byteLength(TEAM_CSS, 'utf8')).toBe(845)
    expect(TEAM_CSS_MAX_BYTES).toBe(845)
    expect(DARK_SECTION_CSS_MAX_BYTES).toBe(252)
    expect(STATS_LAYOUT_CSS_MAX_BYTES).toBe(919)
    expect(TESTIMONIALS_CSS_MAX_BYTES).toBe(783)
    expect(TIMELINE_CSS_MAX_BYTES).toBe(1073)
    expect(CTA_LAYOUT_CSS_MAX_BYTES).toBe(1285)
    expect(TEXT_IMAGE_STYLE_CSS_MAX_BYTES).toBe(1203)
    expect(FAQ_COLUMNS_CSS_MAX_BYTES).toBe(248)
    expect(PRICING_CSS_MAX_BYTES).toBe(1306)
    expect(Buffer.byteLength(SPACE_CSS, 'utf8')).toBe(243)
    expect(Buffer.byteLength(PROSE_QUOTE_CSS, 'utf8')).toBe(160)
    expect(Buffer.byteLength(LOGO_CLOUD_CSS, 'utf8')).toBe(51)
    expect(Buffer.byteLength(GALLERY_LAYOUT_CSS, 'utf8')).toBe(323)
    expect(GALLERY_LAYOUT_CSS_MAX_BYTES).toBe(323)
    expect(SITE_CSS_MAX_BYTES).toBe(131_072)
    expect(SECTION_CSS_MAX_BYTES).toBe(32_768)
    expect(PLUGIN_CSS_PAGE_MAX_BYTES).toBe(32_768)
    expect(PLUGIN_CSS_MAX_BYTES).toBe(PLUGIN_CSS_PAGE_MAX_BYTES)
    expect(COMPONENT_CSS_MAX_BYTES).toBe(16_384)
    expect(COMPONENT_CSS_PAGE_MAX_BYTES).toBe(32_768)
    expect(BLOCK_CSS_MAX_BYTES).toBe(131_072)
    const shell = Buffer.byteLength(
      THEME_CSS + HEART_CSS + UTILITY_CSS + BANNER_ACCENT_CSS + FOOTER_COLUMNS_CSS + OVER_HERO_CSS + TILE_CSS + HERO_CAROUSEL_CSS,
      'utf8',
    )
    const blocks = Buffer.byteLength(
      THERMOMETER_CSS + PICKER_CSS + DONATE_PREVIEW_CSS + RHYTHM_CSS + CONTACT_CSS + SPACE_CSS + BUTTON_ROW_CSS + PROSE_QUOTE_CSS + LOGO_CLOUD_CSS + HERO_VIDEO_CSS + HERO_SIZE_CSS + HERO_LAYOUT_CSS + HERO_COVER_CSS + SK_PRIMITIVES_CSS + CARD_LAYOUT_CSS + darkSectionCss(DEFAULT_THEME_TOKENS) + STATS_LAYOUT_CSS + TEAM_CSS + TESTIMONIALS_CSS + TIMELINE_CSS + CTA_LAYOUT_CSS + GALLERY_LAYOUT_CSS + TEXT_IMAGE_STYLE_CSS + FAQ_COLUMNS_CSS + PRICING_CSS + COLUMNS_CSS,
      'utf8',
    )
    expect(shell).toBe(29943)
    expect(blocks).toBe(28559)
    expect(shell).toBeLessThanOrEqual(SHELL_CSS_MAX_BYTES)
    expect(blocks).toBeLessThanOrEqual(BLOCK_CSS_MAX_BYTES)

    expect(Buffer.byteLength(themeLayerCss('showcase'), 'utf8')).toBe(4098)
    let largestLayer = 0
    for (const key of THEME_KEYS) {
      const raw = themeLayerCss(key)
      if (!raw) continue
      largestLayer = Math.max(largestLayer, Buffer.byteLength(sanitizeCss(raw, { scope: 'site', mode: 'emit' }), 'utf8'))
    }
    expect(largestLayer).toBe(4043)
    expect(THEME_LAYER_CSS_MAX_BYTES).toBe(largestLayer)

    expect(Buffer.byteLength(CONSENT_CSS, 'utf8')).toBe(916)
    const chrome = brandChromeCss({ logoPill: '#123456' }, { columns: true, overHero: true })
    expect(Buffer.byteLength(chrome, 'utf8')).toBe(113)
    const longestHosted = longestHostedKeys()
    expect(longestHosted).toEqual(['atkinson-hyperlegible', 'source-serif-4', 'space-grotesk'])
    expect(Buffer.byteLength(hostedFontFaceCss(longestHosted), 'utf8')).toBe(1014)
    const heading = `\nh1, h2, h3, h4, .site-title, .hero h1 { font-family: ${'A'.repeat(160)}; }\n`
    expect(Buffer.byteLength(heading, 'utf8')).toBe(218)
    expect(Buffer.byteLength(DEFAULT_BODY, 'utf8')).toBe(59)
    const fontReserve = Buffer.byteLength(
      themeCssFromTokens(DEFAULT_THEME_TOKENS, { body: 'B'.repeat(160), heading: 'A'.repeat(160), hosted: longestHosted }),
      'utf8',
    ) - Buffer.byteLength(THEME_CSS, 'utf8')
    expect(fontReserve).toBe(1014 + 218 + (160 - 59))
    expect(Buffer.byteLength(CONSENT_CSS, 'utf8') + Buffer.byteLength(chrome, 'utf8') + fontReserve).toBe(CHROME_CSS_MAX_BYTES)
    expect(CHROME_CSS_MAX_BYTES).toBe(2362)

    expect(Buffer.byteLength(focalRule(100, 100), 'utf8')).toBe(41)
    expect(Buffer.byteLength(focalRule(100, 99), 'utf8')).toBe(39)
    const focal26 = 41 + 25 * 39
    expect(focal26).toBe(1016)
    expect(focal26).toBeLessThanOrEqual(FOCAL_CSS_MAX_BYTES)
    expect(41 + 26 * 39).toBeGreaterThan(FOCAL_CSS_MAX_BYTES)
    expect(FOCAL_CSS_MAX_BYTES).toBe(1024)

    expect(Buffer.byteLength(SHAPE_HEADING_CSS.regular, 'utf8')).toBe(75)
    expect(Buffer.byteLength(SHAPE_HEADING_CSS.light, 'utf8')).toBe(75)
    expect(Buffer.byteLength(SHAPE_HEADING_CSS.caps, 'utf8')).toBe(104)
    expect(Buffer.byteLength(SHAPE_FRAMED_CSS, 'utf8')).toBe(129)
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
                  const added = Buffer.byteLength(themeCssFromTokens(DEFAULT_THEME_TOKENS, undefined, shape), 'utf8') - Buffer.byteLength(THEME_CSS, 'utf8')
                  if (added > shapeAddition) shapeAddition = added
                }
              }
            }
          }
        }
      }
    }
    expect(shapeAddition).toBe(104 + 129 + 2 + 2)
    expect(shapeAddition).toBe(SHAPE_CSS_MAX_BYTES)

    expect(STYLE_MAX_BYTES).toBe(
      SHELL_CSS_MAX_BYTES + SITE_CSS_MAX_BYTES + SECTION_CSS_MAX_BYTES + BLOCK_CSS_MAX_BYTES + PLUGIN_CSS_PAGE_MAX_BYTES + COMPONENT_CSS_PAGE_MAX_BYTES + GLASS_CSS_PAGE_MAX_BYTES + THEME_LAYER_CSS_MAX_BYTES + CHROME_CSS_MAX_BYTES + FOCAL_CSS_MAX_BYTES + SHAPE_CSS_MAX_BYTES,
    )
    expect(STYLE_MAX_BYTES).toBe(400_124)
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
    const blocks = Buffer.byteLength(THERMOMETER_CSS + PICKER_CSS + DONATE_PREVIEW_CSS + RHYTHM_CSS + CONTACT_CSS + SPACE_CSS + BUTTON_ROW_CSS + PROSE_QUOTE_CSS + LOGO_CLOUD_CSS + HERO_VIDEO_CSS + HERO_SIZE_CSS + HERO_LAYOUT_CSS + HERO_COVER_CSS + SK_PRIMITIVES_CSS + CARD_LAYOUT_CSS + darkSectionCss(DEFAULT_THEME_TOKENS) + STATS_LAYOUT_CSS + TEAM_CSS + TESTIMONIALS_CSS + TIMELINE_CSS + CTA_LAYOUT_CSS + GALLERY_LAYOUT_CSS + TEXT_IMAGE_STYLE_CSS + FAQ_COLUMNS_CSS + PRICING_CSS + COLUMNS_CSS, 'utf8')
    const focal = Buffer.byteLength(pairs.map(([x, y]) => focalRule(x, y)).join(''), 'utf8')
    const accounted = shell + fontBytes + Buffer.byteLength(chrome, 'utf8') + blocks + THEME_LAYER_CSS_MAX_BYTES + glassBytes + SITE_CSS_MAX_BYTES + PLUGIN_CSS_PAGE_MAX_BYTES + COMPONENT_CSS_PAGE_MAX_BYTES + SECTION_CSS_MAX_BYTES + focal + Buffer.byteLength(CONSENT_CSS, 'utf8')
    expect(style).toContain('.split picture::before')
    expect(style).toContain(HERO_VIDEO_CSS.trim())
    expect(style).toContain(HERO_SIZE_CSS)
    expect(style).toContain(HERO_LAYOUT_CSS.trim())
    expect(style).toContain(HERO_COVER_CSS.trim())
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
      (SHELL_CSS_MAX_BYTES - shell) + SHAPE_CSS_MAX_BYTES + (BLOCK_CSS_MAX_BYTES - blocks) + (GLASS_CSS_PAGE_MAX_BYTES - glassBytes) + (FOCAL_CSS_MAX_BYTES - focal),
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
