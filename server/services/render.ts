// Public-site renderer: Vue's server renderer turns a page document and the site shell
// into static HTML. Theme CSS is inlined (spike 001). Each page records a dependency map
// and a Content-Security-Policy. This is the hand-written v1 render bundle; a Vite compile
// step can replace the block components later (ADR 0004).
import { publicOriginOf } from './site-host'
import { createHash } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import { cloneVNode, createSSRApp, defineComponent, h, type VNode } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { BREAKPOINTS } from '../../shared/breakpoints'
import { sanitizeBadgeHtml } from '../../shared/badge-html'
import { COMPONENT_CSS_PAGE_MAX_BYTES, CssRejected, PLUGIN_CSS_PAGE_MAX_BYTES, sanitizeCss, STYLE_MAX_BYTES } from '../../shared/css/sanitize'
import { componentCss as componentCssFor } from '../../shared/css/component'
import { GLASS_HOOKS, GLASS_PLUGIN_STEP_ASIDE_CSS, GLASS_STEP_ASIDE_CSS, isGlassType, type ComponentGlass, type GlassHookRule, type GlassRenderConfig } from '../../shared/glass'
import { formatMoney, hasEnded, progressPercent, endOfUtcDay } from '../../shared/amounts'
import {
  ENDED_TEXT,
  barLayout,
  chipText,
  countdownParts,
  gaugeLabel,
  goalTicks,
  groupNumber,
  money,
  pad2,
  thermoFigures,
  tubeLayout,
} from '../../shared/thermometer'
import { readEmbedChoices, type EmbedHostPolicy } from '../../shared/choices-embeds'
import { embedIsSample, embedIsVideo, raiseFormKind, resolveEmbed } from '../../shared/embeds'
import { virtuousPrefill } from '../../shared/donate-prefill'
import { clientReferenceForPath, stripeDonationHref } from '../../shared/stripe-links'
import type { ImageRef } from '../../shared/blocks/define'
import { imageAltOf } from '../../shared/image-ref'
import type { StoredBlock } from '../../shared/blocks/registry'
import { migratePageDoc, type PageDoc } from '../../shared/page'
import { containsBlockquote, isSafeHref, type RichTextDoc, type TextNode } from '../../shared/richtext'
import { evaluateComputed } from '../../shared/plugins/compute'
import { pluginTypeSlug } from '../../shared/plugins/html-allow'
import { endpointPublish } from '../../shared/plugins/endpoint'
import { cspOriginList, headLinkAllowed, headSettingName } from '../../shared/plugins/manifest'
import type { TemplateHooks } from '../../shared/plugins/template'
import { getPluginChromeRuntime, getPluginRuntime, pluginChromeRuntimesFor, pluginRuntimesFor, type PluginBlockRuntime, type PluginChromeRuntime } from './plugins/runtime'
import {
  migrateSitePartDoc,
  type BannerDoc,
  type FooterDoc,
  type HeaderDoc,
  type LinkTarget,
  type MenuDoc,
  type SitePartKind,
} from '../../shared/site-parts'
import { BUNDLE_ID, EMBED_JS, HEADER_JS, HERO_JS, THEME_CSS, THERMOMETER_JS } from '../theme/default'
import { migrateBrandDoc, validateBrandDoc, type BrandDoc } from '../../shared/brand'
import { BANNER_ACCENT_CSS, BUTTON_ROW_CSS, CARD_LAYOUT_CSS, COLUMNS_CSS, CONTACT_CSS, CTA_LAYOUT_CSS, DEFAULT_THEME_TOKENS, DONATE_PREVIEW_CSS, FAQ_COLUMNS_CSS, FOOTER_COLUMNS_CSS, GALLERY_LAYOUT_CSS, HEART_CSS, HERO_CAROUSEL_CSS, HERO_COVER_CSS, HERO_LAYOUT_CSS, HERO_OPTIONS_CSS, HERO_VIDEO_CSS, LOGO_CLOUD_CSS, OVER_HERO_CSS, PICKER_CSS, PRICING_CSS, PROSE_QUOTE_CSS, RHYTHM_CSS, SEARCH_CHROME_CSS, SEARCH_CSS, SK_PRIMITIVES_CSS, SPACE_CSS, STATS_LAYOUT_CSS, TEAM_CSS, TESTIMONIALS_CSS, TEXT_IMAGE_STYLE_CSS, THERMOMETER_CSS, NAV_CTA_CSS, TILE_CSS, TIMELINE_CSS, UTILITY_CSS, HERO_SIZE_CSS, HERO_SIZES as HERO_SIZE_KEYS, brandChromeCss, darkSectionCss, themeCssFromTokens } from '../../shared/theme-css'
import { heroCoverOptionClass, heroOpenHeadlineClass, heroSubClass, heroUsesOptionSheet } from '../../shared/hero-options'
import { blocksOnPage, renderColumnsBlock } from './render-columns'
import { themeLayerCss } from '../../shared/themes'
import { embeds, media, mediaCrops, pages, redirects, siteParts, sites, versions, type ReleaseManifest } from '../db/schema'
import type { ServiceCtx } from './context'
import { widthsFor } from './media'
import { builtInConsentBanner, FATHOM_SCRIPT_ORIGIN, readSettings, trackingNeedsConsent, trackingScriptHosts, trackingUsesGoogle, type SiteSettings, type TrackingScript } from '../../shared/settings'
import { renderRobotsTxt } from '../../shared/robots'
import { customHtmlSources } from './custom-html'
import { aliasesFromRedirects, hrefQueryAndHash, pageIdByPath, pageIdForHref, pathForPageId } from '../../shared/internal-links'
import { folderFeedHrefs, pageListPropsSchema, queryPageList, type PageListEntry } from '../../shared/page-lists'
import { headerSearchOn, searchFormNode, searchSectionNode } from './render-search'
import { searchTargetPath } from '../../shared/search-index'

export { BUNDLE_ID, EMBED_JS, HEADER_JS, HERO_JS, THEME_CSS, THERMOMETER_JS }

export function styleHash(css: string = THEME_CSS): string {
  return `'sha256-${createHash('sha256').update(css).digest('base64')}'`
}
export const STYLE_HASH = styleHash(THEME_CSS)

const VIRTUOUS_SCRIPT = 'https://cdn.virtuoussoftware.com/virtuous.embed.min.js'
// Origins the official virtuous.embed.min.js loader needs to initialise a form.
// Applied only on pages that render a Virtuous donation embed, not site-wide.
// The loader starts with a CSS <link> and a promise chain: if style-src blocks
// the forms stylesheet, later scripts from the allowlisted CDN never load
// (the loader logs "Script load error for <css url>").
// Payment-processor origins (WePay, Stripe, Plaid, Fattpay, Double the Donation)
// depend on merchant type and are not in this base pack.
const VIRTUOUS_STYLE_ORIGINS = [
  'https://cdn.virtuoussoftware.com',
  'https://cdnjs.cloudflare.com', // paymentfont CSS, next in the same chain
] as const
const VIRTUOUS_SCRIPT_ORIGINS = [
  'https://cdn.virtuoussoftware.com',
  'https://cdn.jsdelivr.net', // React, LaunchDarkly, and other loader deps
  'https://www.google.com', // reCAPTCHA, injected after the forms script
  'https://js.hcaptcha.com',
] as const
const VIRTUOUS_CONNECT_ORIGINS = [
  'https://cdn.virtuoussoftware.com',
  'https://forms.virtuoussoftware.com',
  'https://app.launchdarkly.com',
  'https://events.launchdarkly.com',
  'https://clientstream.launchdarkly.com',
] as const
const VIRTUOUS_FRAME_ORIGINS = [
  'https://www.google.com',
  'https://www.gstatic.com',
  'https://js.hcaptcha.com',
  'https://newassets.hcaptcha.com',
] as const
const VIRTUOUS_FONT_ORIGINS = ['https://cdnjs.cloudflare.com'] as const
const VIRTUOUS_RAISE_SCRIPT = 'https://cdn.virtuousraise.org/embed/embed.js'
// Origins a Virtuous Raise embed uses to draw a Stripe form. Applied only on pages
// that render a Raise embed. The loader injects <style> tags, so those pages
// cannot keep the theme style hash: a hash makes the browser ignore 'unsafe-inline'.
const VIRTUOUS_RAISE_SCRIPT_ORIGINS = [
  'https://cdn.virtuousraise.org',
  'https://js.stripe.com',
  'https://m.stripe.network',
  'https://www.google.com',
  'https://www.gstatic.com',
] as const
const VIRTUOUS_RAISE_STYLE_ORIGINS = [
  'https://cdn.virtuousraise.org',
  'https://fonts.googleapis.com',
  'https://www.gstatic.com',
] as const
const VIRTUOUS_RAISE_CONNECT_ORIGINS = [
  'https://cdn.virtuousraise.org',
  'https://public-api.raisedonors.com',
  'https://js.stripe.com',
  'https://m.stripe.com',
  'https://r.stripe.com',
  'https://www.google.com',
] as const
const VIRTUOUS_RAISE_FRAME_ORIGINS = [
  'https://js.stripe.com',
  'https://hooks.stripe.com',
  'https://m.stripe.network',
  'https://www.google.com',
] as const
const VIRTUOUS_RAISE_FONT_ORIGINS = ['https://cdn.virtuousraise.org', 'https://fonts.gstatic.com'] as const
const VIRTUOUS_RAISE_IMG_ORIGINS = ['https://www.gstatic.com', 'https://cdn.virtuousraise.org'] as const
const DEFAULT_WIDTHS = [320, 640, 960, 1280]

export interface PageDependencies {
  pageId: string
  versionId: string
  path: string
  bundleId: string
  siteParts: string[]
  media: string[]
  links: string[]
  linkedPageIds: string[]
}

export interface RenderedPage {
  html: string
  deps: PageDependencies
  csp: string
  cacheTags: string[]
}

export interface MediaCatalogEntry {
  id: string
  width: number | null
  height: number | null
  alt: string | null
  decorative: boolean
  status: string
  kind: string
  mime: string
  cropRatios: string[]
  /** Width of the approved crop for each ratio. Crop renditions are made up to this width, not the original's. */
  cropWidths?: Record<string, number>
  /** Focal point in original pixels. A photo cropped to fit its frame (object-fit: cover) is positioned on it. */
  focalX?: number | null
  focalY?: number | null
}

export interface EmbedCatalogEntry {
  id: string
  provider: string
  name: string
  config: Record<string, unknown>
}

export interface ResolvedLink {
  href: string
  label: string
  pageId?: string
}

export interface SiteRenderContext {
  name: string
  origin: string | null
  titlePattern: string
  allowIndexing: boolean
  robotsTxt?: string | null
  defaultSocialImage: string | null
  tracking: SiteSettings['tracking']
  /** No-nanny G3: present only when the admin turned custom HTML on. Then Custom HTML sections and the head snippet are drawn. */
  customCode?: { headHtml: string | null }
  header: { id: string; doc: HeaderDoc } | null
  footer: { id: string; doc: FooterDoc } | null
  banner: { id: string; doc: BannerDoc } | null
  brand?: BrandDoc | null
  themeCss?: string
  menus: Record<string, { id: string; doc: MenuDoc }>
  pagesById: Record<string, { path: string; title: string }>
  /** Published pages a Page list can show. Built once per render pass, and only when a page has a list. */
  pageCatalog?: PageListEntry[]
  /** IANA zone for Page list dates. Missing means UTC. */
  timeZone?: string
  /** Feeds for folders that have a published child, such as `/news/feed.xml`. */
  feedHrefs?: string[]
  /** The page being drawn, so a list can leave itself out. */
  renderingPageId?: string
  /** Former paths of pages that have moved, so stored hrefs still resolve to the live address. */
  pathAliases?: Map<string, string>
  media: Record<string, MediaCatalogEntry>
  /** True when `media` is the whole library (the real site). Then a photo or video that is not in it is left out
   * instead of published as a broken image (a sample placeholder, or a deleted file). */
  mediaComplete?: boolean
  /** Builder preview of a draft: sections carry data-block-id, a missing photo shows a placeholder, and a section
   * that cannot be drawn shows a note instead of failing the whole page. Never set for a release. */
  preview?: boolean
  embeds: Record<string, EmbedCatalogEntry>
  /** Generic iframe hosts. Missing means no generic host is allowed. */
  embedPolicy?: EmbedHostPolicy
  /** When set, plugin blocks are drawn from this map and the process registry is left alone. */
  pluginBlocks?: Record<string, PluginBlockRuntime>
  /**
   * Header and footer plugins for this site. Undefined in a demo sandbox (the renderer reads that sandbox's map).
   * An empty object means this site has none: do not fall back to another site.
   */
  pluginChrome?: Record<string, PluginChromeRuntime>
  /** The site's CSS per section type (component_settings): the release's pin, or the saved CSS in a preview. */
  componentCss?: Record<string, string>
  /** Liquid Glass (ADR 0027): the site toggle and per-type settings. Missing or disabled: no hooks, byte-identical. */
  glass?: GlassRenderConfig
  /** Visitor search. Missing when the setting is off, so a site that never turns it on stays byte-identical. */
  search?: { enabled: true; targetPath: string | null }
}

interface Collector {
  media: Set<string>
  links: Set<string>
  linkedPageIds: Set<string>
  siteParts: Set<string>
  scriptSrcs: Set<string>
  styleSrcs: Set<string>
  frameSrcs: Set<string>
  imgSrcs: Set<string>
  fontSrcs: Set<string>
  connectSrcs: Set<string>
  /** CSP hashes for inline scripts in custom HTML (G3). */
  scriptHashes: Set<string>
  needsEmbedJs: boolean
  needsVirtuousEmbed: boolean
  needsVirtuousRaiseEmbed: boolean
  needsHeaderJs: boolean
  needsSearchJs: boolean
  needsHeroJs: boolean
  needsThermometerJs: boolean
  /** A section got a data-glass hook: glass.js and the step-aside rules go on this page. */
  needsGlassJs: boolean
  /** Plugin types hooked on this page: their step-aside rules follow the plugin CSS. */
  glassPlugins: Set<string>
  /** Photos drawn with a focal point: class name to object-position, emitted into the page sheet. */
  focal: Map<string, string>
  /** Clock for server-rendered countdowns. Publish uses the real time. Goldens pass a fixed instant. */
  now: Date
  pageIdByPath: Map<string, string>
  origin: string | null
  aliases: Map<string, string>
  /** Published path, so a Stripe donation link can carry the page slug. */
  pagePath: string
}

function newCollector(site: SiteRenderContext, now = new Date()): Collector {
  return { media: new Set(), links: new Set(), linkedPageIds: new Set(), siteParts: new Set(), scriptSrcs: new Set(), styleSrcs: new Set(), frameSrcs: new Set(), imgSrcs: new Set(), fontSrcs: new Set(), connectSrcs: new Set(), scriptHashes: new Set(), needsEmbedJs: false, needsVirtuousEmbed: false, needsVirtuousRaiseEmbed: false, needsHeaderJs: false, needsSearchJs: false, needsHeroJs: false, needsThermometerJs: false, needsGlassJs: false, glassPlugins: new Set(), focal: new Map(), now, pageIdByPath: pageIdByPath(site.pagesById), origin: site.origin, aliases: site.pathAliases ?? new Map(), pagePath: '' }
}

/** Record an internal target and return the href that should be written (the live path, if known). */
function resolvedHref(href: string, bag: Collector): string {
  bag.links.add(href)
  const id = pageIdForHref(href, bag.pageIdByPath, bag.origin, bag.aliases)
  if (!id) return href
  bag.linkedPageIds.add(id)
  const live = pathForPageId(bag.pageIdByPath, id)
  return live ? live + hrefQueryAndHash(href) : href
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function htmlPathFor(sitePath: string): string {
  if (sitePath === '/') return 'index.html'
  return `${sitePath.replace(/^\//, '').replace(/\/+$/, '')}/index.html`
}

export function publicUrl(origin: string | null, path: string): string {
  if (!origin) return path
  if (path.startsWith('http://') || path.startsWith('https://')) return path
  return `${origin.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`
}

function applyTitlePattern(pattern: string, page: string, site: string): string {
  if (page.trim() === site.trim()) return site
  return pattern.replaceAll('{page}', page).replaceAll('{site}', site)
}

export function resolveLink(target: LinkTarget, label: string, site: SiteRenderContext, bag: Collector): ResolvedLink {
  if (target.type === 'url') {
    return { href: resolvedHref(target.url, bag), label }
  }
  bag.linkedPageIds.add(target.pageId)
  const page = site.pagesById[target.pageId]
  const href = page?.path ?? '#'
  bag.links.add(href)
  return { href, label, pageId: target.pageId }
}

function textNodes(nodes: TextNode[] | undefined, bag: Collector): VNode[] {
  return (nodes ?? []).map((n) => {
    let child: VNode | string = n.text
    for (const mark of n.marks ?? []) {
      if (mark.type === 'bold') child = h('strong', [child])
      else if (mark.type === 'italic') child = h('em', [child])
      else if (mark.type === 'link') {
        child = h('a', { href: resolvedHref(mark.href, bag) }, [child])
      }
    }
    return typeof child === 'string' ? h('span', child) : child
  })
}

function renderRichText(doc: RichTextDoc | null | undefined, bag: Collector): VNode[] {
  if (!doc) return []
  return doc.content.map((node) => {
    if (node.type === 'paragraph') return h('p', textNodes(node.content, bag))
    if (node.type === 'heading') return h(`h${node.level}`, textNodes(node.content, bag))
    if (node.type === 'blockquote') return h('blockquote', node.content.map((p) => h('p', textNodes(p.content, bag))))
    const tag = node.type === 'orderedList' ? 'ol' : 'ul'
    return h(tag, node.content.map((item) => h('li', item.content.map((p) => h('p', textNodes(p.content, bag))))))
  })
}

function ratioKey(ratio: string): string {
  return ratio.replace(':', 'x')
}

function widthsForMedia(entry: MediaCatalogEntry | undefined, cropRatio?: string | null): number[] {
  const cropWidth = cropRatio ? entry?.cropWidths?.[cropRatio] : undefined
  if (cropWidth) return widthsFor(cropWidth)
  if (entry?.width) return widthsFor(entry.width)
  return [...DEFAULT_WIDTHS]
}

/** AVIF and WebP candidates for one picture. pictureVNode and the hero preload both use this. */
function rasterSources(image: ImageRef, entry: MediaCatalogEntry | undefined, slot?: { width: number; height: number }): { avif: string; webp: string; base: string; fallbackW: number; useCrop: boolean } {
  const ratio = slot && slot.height ? ratioFor(slot.width, slot.height) : null
  const useCrop = !!(ratio && entry?.cropRatios.includes(ratio))
  const base = useCrop && ratio ? `${image.media}-${ratioKey(ratio)}` : image.media
  const widths = widthsForMedia(entry, useCrop ? ratio : null)
  const candidate = (ext: 'avif' | 'webp') => widths.map((w) => `/media/${base}-${w}.${ext} ${w}w`).join(', ')
  return {
    avif: candidate('avif'),
    webp: candidate('webp'),
    base,
    fallbackW: widths.includes(1280) ? 1280 : widths[widths.length - 1]!,
    useCrop,
  }
}

// 1160px is the viewport where the 70rem wrap, plus two 1.25rem gutters, stops growing.
const HERO_SIZES = '100vw'
const HERO_SLOT = { width: 1280, height: 720 }
const GRID_SIZES = '(min-width: 1160px) 364px, (min-width: 1024px) 33vw, (min-width: 700px) 50vw, 100vw'
// The first mosaic photo spans two of those columns from 700px. 744 is two 364px columns plus the 16px gap.
// Below 700px the span stays 1, so the last clause is the full column.
const MOSAIC_LEAD_SIZES = '(min-width: 1160px) 744px, (min-width: 1024px) 66vw, (min-width: 700px) calc(100vw - 2.5rem), 100vw'
const HALF_SIZES = '(min-width: 1160px) 560px, (min-width: 700px) 50vw, 100vw'
const BLEED_SIZES = '(min-width: 700px) 50vw, 100vw'
const CARD_COL4_SIZES = '(min-width: 1160px) 270px, (min-width: 1024px) 25vw, (min-width: 700px) 50vw, 100vw'
const CARD_ROW_SIZES = '(min-width: 700px) 192px, 100vw'

type CardLayoutName = 'cards' | 'plain' | 'overlay' | 'rows'

interface CardFields {
  title?: string
  label?: unknown
  text?: string
  image?: ImageRef
  link?: { label: string; href: string }
}

function cardLayoutName(props: Record<string, unknown>): CardLayoutName {
  return props.layout === 'plain' || props.layout === 'overlay' || props.layout === 'rows' ? props.layout : 'cards'
}

function cardColumnCount(props: Record<string, unknown>): '2' | '4' | undefined {
  return props.columns === '2' || props.columns === '4' ? props.columns : undefined
}

function cardItems(props: Record<string, unknown>): CardFields[] {
  return Array.isArray(props.cards) ? (props.cards as CardFields[]) : []
}

function cardLabelText(card: CardFields): string {
  return typeof card.label === 'string' ? card.label.trim() : ''
}

/** True when the rendered cards use a class from SK_PRIMITIVES_CSS. */
export function cardGridUsesPrimitives(props: Record<string, unknown>): boolean {
  const layout = cardLayoutName(props)
  if (layout === 'plain' || layout === 'rows') return true
  if (cardColumnCount(props)) return true
  if (layout === 'overlay') return cardItems(props).some((card) => typeof card?.link?.href === 'string' && card.link.href.length > 0)
  return false
}

/** True when the rendered cards need CARD_LAYOUT_CSS. `cards` with no label does not. */
export function cardGridUsesLayoutSheet(props: Record<string, unknown>): boolean {
  if (cardLayoutName(props) !== 'cards') return true
  return cardItems(props).some((card) => cardLabelText(card).length > 0)
}

type StatsLayoutName = 'boxes' | 'plain' | 'band'

function statsLayoutName(props: Record<string, unknown>): StatsLayoutName {
  return props.layout === 'plain' || props.layout === 'band' ? props.layout : 'boxes'
}

/** True when a Numbers section uses plain or band. `boxes`, and a missing layout, do not. */
function statsUsesLayoutSheet(props: Record<string, unknown>): boolean {
  return statsLayoutName(props) !== 'boxes'
}

/** `columns` shows every answer. Anything else, including a missing layout, is the accordion. */
function faqUsesColumns(props: Record<string, unknown>): boolean {
  return props.layout === 'columns'
}

type TimelineLayoutName = 'steps' | 'milestones' | 'agenda'

interface TimelineItem {
  when?: string
  title?: string
  text?: string
  link?: { label: string; href: string }
}

function timelineLayoutName(props: Record<string, unknown>): TimelineLayoutName {
  return props.layout === 'milestones' || props.layout === 'agenda' ? props.layout : 'steps'
}

function timelineItems(props: Record<string, unknown>): TimelineItem[] {
  return Array.isArray(props.items) ? (props.items as TimelineItem[]) : []
}

/** Agenda always uses the list primitives. A link on any layout uses the text-link primitive. */
function timelineUsesPrimitives(props: Record<string, unknown>): boolean {
  if (timelineLayoutName(props) === 'agenda') return true
  return timelineItems(props).some((item) => typeof item?.link?.href === 'string' && item.link.href.length > 0)
}

function timelineSectionClass(layout: TimelineLayoutName): string {
  if (layout === 'agenda') return ' timeline-agenda'
  if (layout === 'milestones') return ' timeline-line timeline-milestones'
  return ' timeline-line timeline-steps'
}

type CtaLayoutName = 'band' | 'split' | 'panel'

function ctaLayoutName(props: Record<string, unknown>): CtaLayoutName {
  return props.layout === 'split' || props.layout === 'panel' ? props.layout : 'band'
}

/** True when a Call to action uses split or panel. `band`, and a missing layout, do not. */
function ctaUsesLayoutSheet(props: Record<string, unknown>): boolean {
  return ctaLayoutName(props) !== 'band'
}

/** The inset panel centres its words with .sk-center. Split does not use a primitive. */
function ctaUsesPrimitives(props: Record<string, unknown>): boolean {
  return ctaLayoutName(props) === 'panel'
}

type GalleryLayoutName = 'grid' | 'mosaic' | 'columns'

function galleryLayoutName(props: Record<string, unknown>): GalleryLayoutName {
  return props.layout === 'mosaic' || props.layout === 'columns' ? props.layout : 'grid'
}

/** True when a Gallery uses mosaic or columns. `grid`, and a missing layout, do not. */
function galleryUsesLayoutSheet(props: Record<string, unknown>): boolean {
  return galleryLayoutName(props) !== 'grid'
}

/** True when a mosaic Gallery uses .sk-r1 from the shared primitives. Columns do not. */
function galleryUsesPrimitives(props: Record<string, unknown>): boolean {
  return galleryLayoutName(props) === 'mosaic'
}

type TextImageStyleName = 'contained' | 'bleed' | 'overlap'

function textImageStyleName(props: Record<string, unknown>): TextImageStyleName {
  return props.style === 'bleed' || props.style === 'overlap' ? props.style : 'contained'
}

/** True when a Text and image section uses bleed or overlap. `contained`, and a missing style, do not. */
function textImageUsesStyleSheet(props: Record<string, unknown>): boolean {
  return textImageStyleName(props) !== 'contained'
}

/** Cards and a Page list share this markup. `titleIsLink` makes the title the link and draws no button. */
function cardSectionChildren(props: Record<string, unknown>, cards: CardFields[], site: SiteRenderContext, bag: Collector, titleIsLink: boolean): Array<VNode | null> {
  const layout = cardLayoutName(props)
  const columns = cardColumnCount(props)
  const linkClass = layout === 'overlay' || layout === 'rows' ? 'btn-link' : 'btn'
  const sizes = layout === 'rows' ? CARD_ROW_SIZES : columns === '2' ? HALF_SIZES : columns === '4' ? CARD_COL4_SIZES : GRID_SIZES
  const articles = cards.map((card) => {
    const label = cardLabelText(card)
    const titleText = card.title ?? ''
    const title = titleIsLink && card.link ? h('h3', [h('a', { href: resolvedHref(card.link.href, bag) }, titleText)]) : h('h3', titleText)
    const labelNode = label ? h('p', { class: 'eyebrow card-label' }, label) : null
    const head = layout === 'rows' && labelNode ? h('div', { class: 'sk-head' }, [title, labelNode]) : null
    const button = titleIsLink ? null : linkButton(card.link, bag, linkClass)
    const body = head
      ? [head, card.text ? h('p', card.text) : null, button]
      : [labelNode, title, card.text ? h('p', card.text) : null, button].filter((node, index) => index > 0 || node)
    return h('article', { class: layout === 'plain' ? 'card sk-flat' : layout === 'rows' ? (card.image ? 'card sk-bare sk-rules cards-row-photo' : 'card sk-bare sk-rules') : 'card' }, [
      pictureVNode(card.image, site, bag, { slot: { width: 640, height: 480 }, sizes, ...(layout === 'rows' ? { class: 'sk-r43' } : {}) }),
      h('div', { class: 'card-body' }, body),
    ])
  })
  return [
    props.heading ? h('h2', String(props.heading)) : null,
    articles.length ? h('div', { class: cardGridClass(props) }, articles) : null,
  ]
}

/** Props the card CSS predicates understand. A Page list stores no cards array. */
function pageListMeasured(block: StoredBlock, site: SiteRenderContext, pageId: string, now: Date): Record<string, unknown> {
  const parsed = pageListPropsSchema.safeParse(block.props)
  if (!parsed.success) return { layout: 'cards', cards: [] }
  const cards = queryPageList(parsed.data, site.pageCatalog ?? [], pageId, listClock(site, now))
  return {
    layout: parsed.data.layout,
    ...(parsed.data.columns ? { columns: parsed.data.columns } : {}),
    cards: cards.map((card) => ({
      ...(card.label ? { label: card.label } : {}),
      ...(card.imageId ? { image: { media: card.imageId } } : {}),
      link: { href: card.href, label: card.title },
    })),
  }
}

function cardGridClass(props: Record<string, unknown>): string {
  const layout = cardLayoutName(props)
  const columns = cardColumnCount(props)
  const classes = ['cards']
  if (layout === 'plain') classes.push('cards-plain')
  if (layout === 'overlay') classes.push('cards-overlay')
  if (layout === 'rows') classes.push('cards-rows', 'sk-list')
  if (layout !== 'rows' && columns === '2') classes.push('sk-c2')
  if (layout !== 'rows' && columns === '4') classes.push('sk-c4')
  return classes.join(' ')
}

type TeamLayoutName = 'grid' | 'list' | 'names'

interface TeamPerson {
  name?: string
  role?: string
  photo?: ImageRef
  bio?: string
  link?: { label: string; href: string }
}

const TEAM_PHOTO = { width: 640, height: 640 }
const TEAM_LIST_SIZES = '4.5rem'

function teamLayoutName(props: Record<string, unknown>): TeamLayoutName {
  return props.layout === 'list' || props.layout === 'names' ? props.layout : 'grid'
}

function teamPeople(props: Record<string, unknown>): TeamPerson[] {
  return Array.isArray(props.people) ? (props.people as TeamPerson[]) : []
}

/** True when the rendered team uses a class from SK_PRIMITIVES_CSS. */
export function teamUsesPrimitives(props: Record<string, unknown>): boolean {
  const layout = teamLayoutName(props)
  const people = teamPeople(props)
  if (layout === 'list') return true
  if (layout === 'names') return people.some((person) => typeof person?.link?.href === 'string' && person.link.href.length > 0)
  return people.some((person) => !!person?.photo?.media)
}

function renderTeamPerson(person: TeamPerson, layout: TeamLayoutName, site: SiteRenderContext, bag: Collector): VNode {
  const name = typeof person.name === 'string' ? person.name : ''
  const role = typeof person.role === 'string' ? person.role.trim() : ''
  const link = asLink(person.link)
  if (layout === 'names') {
    return h('li', [
      h('p', { class: 'team-name' }, name),
      role ? h('p', { class: 'team-role' }, role) : null,
      linkButton(link, bag, 'btn-link'),
    ])
  }
  const bio = typeof person.bio === 'string' ? person.bio.trim() : ''
  const photo = person.photo
    ? pictureVNode(person.photo, site, bag, {
      slot: TEAM_PHOTO,
      class: layout === 'list' ? 'sk-avatar' : 'sk-r1',
      sizes: layout === 'list' ? TEAM_LIST_SIZES : GRID_SIZES,
    })
    : null
  const body = h('div', { class: 'card-body' }, [
    h('h3', name),
    role ? h('p', { class: 'eyebrow' }, role) : null,
    bio ? h('p', { class: 'team-bio' }, bio) : null,
    linkButton(link, bag, layout === 'list' ? 'btn-link' : 'btn'),
  ])
  if (layout === 'list') {
    return h('li', { class: photo ? 'card sk-bare sk-rules team-row team-row-photo' : 'card sk-bare sk-rules team-row' }, [photo, body])
  }
  return h('li', { class: 'card' }, [photo, body])
}

function renderTeam(blockId: string, p: Record<string, unknown>, site: SiteRenderContext, bag: Collector): VNode {
  const layout = teamLayoutName(p)
  const heading = typeof p.heading === 'string' ? p.heading.trim() : ''
  const intro = typeof p.intro === 'string' ? p.intro.trim() : ''
  const headingId = heading ? `${blockId}-heading` : undefined
  const listLabel = headingId ? { 'aria-labelledby': headingId } : { 'aria-label': 'People' }
  const items = teamPeople(p).map((person) => renderTeamPerson(person, layout, site, bag))
  const list = layout === 'names'
    ? h('ul', { class: 'team-names', ...listLabel }, items)
    : h('ul', { class: layout === 'list' ? 'cards team team-list sk-list' : 'cards team', ...listLabel }, items)
  return wrapSection([
    heading ? h('h2', { id: headingId }, heading) : null,
    intro ? h('p', { class: 'lede' }, intro) : null,
    list,
  ], p, ` layout-${layout}`)
}

const FIGURE_SIZES = '(min-width: 1160px) 70rem, calc(100vw - 2.5rem)'
const TRUST_SIZES = '10rem'
const LOGO_SLOT = { width: 320, height: 160 }
const PORTRAIT_SLOT = { width: 320, height: 320 }

function joinClass(...parts: Array<string | undefined>): string | undefined {
  const value = parts.filter((part) => !!part).join(' ')
  return value || undefined
}

function placementAlt(image: ImageRef, entry: MediaCatalogEntry | undefined, fallback?: string): string {
  const spoken = imageAltOf(image, entry)
  if (spoken.decorative) return ''
  return spoken.alt || fallback || ''
}

export function pictureVNode(
  image: ImageRef | undefined,
  site: SiteRenderContext,
  bag: Collector,
  opts: { slot?: { width: number; height: number }; eager?: boolean; class?: string; imgClass?: string; sizes: string; altFallback?: string },
): VNode | null {
  if (!image) return null
  const entry = site.media[image.media]
  if (!entry && site.preview) return h('img', { class: joinClass(opts.class, opts.imgClass), src: previewPlaceholder(image.media), alt: placementAlt(image, undefined, opts.altFallback), width: opts.slot?.width, height: opts.slot?.height, 'data-sample-photo': '' })
  if (!entry && site.mediaComplete) return null
  if (entry?.kind === 'document' || entry?.kind === 'font') return null
  bag.media.add(image.media)
  if (entry?.kind === 'svg' || entry?.mime === 'image/svg+xml') {
    const alt = placementAlt(image, entry, opts.altFallback)
    const width = opts.slot?.width ?? entry?.width ?? undefined
    const height = opts.slot?.height ?? entry?.height ?? undefined
    return h('img', {
      class: joinClass(opts.class, opts.imgClass),
      src: `/media/${image.media}.svg`,
      alt,
      width,
      height,
      loading: opts.eager ? 'eager' : 'lazy',
      decoding: 'async',
      fetchpriority: opts.eager ? 'high' : undefined,
    })
  }
  const sources = rasterSources(image, entry, opts.slot)
  const avif = sources.avif
  const webp = sources.webp
  const fallbackW = sources.fallbackW
  const useCrop = sources.useCrop
  const alt = placementAlt(image, entry, opts.altFallback)
  const width = opts.slot?.width ?? entry?.width ?? fallbackW
  const height = opts.slot?.height ?? entry?.height ?? undefined
  // An approved crop already frames the photo. Otherwise a focal point positions it inside its frame.
  const focal = useCrop ? null : focalClass(entry, bag)
  const imgClass = joinClass(focal ?? undefined, opts.imgClass)
  return h('picture', { class: opts.class }, [
    h('source', { type: 'image/avif', srcset: avif, sizes: opts.sizes }),
    h('source', { type: 'image/webp', srcset: webp, sizes: opts.sizes }),
    h('img', {
      ...(imgClass ? { class: imgClass } : {}),
      src: `/media/${sources.base}-${fallbackW}.webp`,
      alt,
      width,
      height,
      loading: opts.eager ? 'eager' : 'lazy',
      decoding: 'async',
      fetchpriority: opts.eager ? 'high' : undefined,
    }),
  ])
}

function focalClass(entry: MediaCatalogEntry | undefined, bag: Collector): string | null {
  if (!entry?.width || !entry.height || entry.focalX == null || entry.focalY == null) return null
  const x = Math.round(Math.min(100, Math.max(0, (entry.focalX / entry.width) * 100)))
  const y = Math.round(Math.min(100, Math.max(0, (entry.focalY / entry.height) * 100)))
  const name = `fp-${x}-${y}`
  bag.focal.set(name, `${x}% ${y}%`)
  return name
}

function focalCss(bag: Collector): string {
  return [...bag.focal].sort(([a], [b]) => a.localeCompare(b)).map(([name, pos]) => `img.${name}{object-position:${pos}}`).join('')
}

function heroSizeClass(p: Record<string, unknown>): string {
  return typeof p.size === 'string' && (HERO_SIZE_KEYS as readonly string[]).includes(p.size) ? ` hero-${p.size}` : ''
}

function heroCoverClass(p: Record<string, unknown>, reserve: boolean, extra = ''): string {
  return (reserve ? 'hero hero-lead' : 'hero') + extra + heroSizeClass(p) + heroCoverOptionClass(p)
}

function sizedHeroCss(p: Record<string, unknown>): boolean {
  return typeof p.size === 'string' && p.size !== 'photo' && (HERO_SIZE_KEYS as readonly string[]).includes(p.size)
}

/** cover is the full-bleed photo. Anything else is a split or text opening. */
function heroComposition(p: Record<string, unknown>): 'cover' | 'split' | 'text' {
  return p.layout === 'split' || p.layout === 'text' ? p.layout : 'cover'
}

function heroOpenButtons(p: Record<string, unknown>, bag: Collector): VNode | null {
  const primary = linkButton(p.cta as { label: string; href: string } | undefined, bag, 'hero-btn')
  const secondary = linkButton(p.secondary as { label: string; href: string } | undefined, bag, 'hero-btn hero-btn-secondary')
  if (!primary && !secondary) return null
  return h('div', { class: 'hero-actions' }, [primary, secondary])
}

function heroEyebrowNode(value: unknown): VNode | null {
  return typeof value === 'string' && value ? h('p', { class: 'eyebrow' }, value) : null
}

/** Heading, supporting line and buttons on a cover. An absent eyebrow is left out, so a cover without one stays the same HTML.
 *  A lone primary button stays unwrapped. A second button, or a film control, sits in `.hero-actions`. */
function coverHeroInner(heading: unknown, subheading: unknown, eyebrow: unknown, cta: unknown, secondary: unknown, bag: Collector, extras: VNode[] = [], subClass?: string): Array<VNode | null> {
  const brow = heroEyebrowNode(eyebrow)
  const primary = linkButton(asLink(cta), bag, 'btn')
  const second = linkButton(asLink(secondary), bag, 'btn hero-ghost')
  const actions = second || extras.length
    ? h('div', { class: 'hero-actions' }, second ? [primary, second, ...extras].filter((node): node is VNode => node != null) : [primary, ...extras])
    : primary
  const sub = subheading ? (subClass ? h('p', { class: subClass }, String(subheading)) : h('p', String(subheading))) : null
  return [
    ...(brow ? [brow] : []),
    h('h1', String(heading ?? '')),
    sub,
    actions,
  ]
}

/** A cover that draws an eyebrow or a second button. Split and text use the layout sheet instead. */
function coverHeroCopy(block: StoredBlock): boolean {
  if (block.type !== 'Hero') return false
  const p = block.props as Record<string, unknown>
  if (heroComposition(p) !== 'cover') return false
  return heroEyebrowNode(p.eyebrow) != null || asLink(p.secondary) != null
}

/** Text beside a photo, or a text band with no photo. Not the full-bleed cover, so the header is not drawn over it. */
function renderHeroOpen(p: Record<string, unknown>, site: SiteRenderContext, bag: Collector, firstHero: boolean, composition: 'split' | 'text'): VNode {
  const toneClass = p.tone === 'neutral' ? ' hero-band' : p.tone === 'accent' ? ' hero-accent' : ''
  const subClass = heroSubClass(p)
  const copy = h('div', { class: 'hero-copy' }, [
    p.eyebrow ? h('p', { class: 'eyebrow' }, String(p.eyebrow)) : null,
    h('h1', String(p.heading ?? '')),
    p.subheading ? h('p', { class: subClass ? `lede ${subClass}` : 'lede' }, String(p.subheading)) : null,
    heroOpenButtons(p, bag),
  ])
  const photo = composition === 'split'
    ? pictureVNode(p.image as ImageRef | undefined, site, bag, { slot: HERO_SLOT, eager: firstHero, class: 'hero-photo', sizes: HALF_SIZES })
    : null
  return h('section', { class: `hero-open hero-${composition}${toneClass}${heroSizeClass(p)}${heroOpenHeadlineClass(p)}`, 'aria-label': String(p.heading ?? '') }, [copy, photo])
}

const SPACE_CLASS = { small: 'sp-s', medium: 'sp-m', large: 'sp-l' } as const

function sectionSpaceClass(value: unknown): string {
  if (value === 'small' || value === 'large') return SPACE_CLASS[value]
  return SPACE_CLASS.medium
}

const themeSheets = new Map<string, string>()
/** The brand's built-in theme layer, through the same sanitiser as the site's CSS. */
function emitThemeCss(brand: SiteRenderContext['brand']): string {
  const raw = themeLayerCss(brand?.theme, { omitRoot: brand?.shape != null })
  if (!raw) return ''
  let sheet = themeSheets.get(raw)
  if (sheet === undefined) {
    sheet = sanitizeCss(raw, { scope: 'site', mode: 'emit' })
    themeSheets.set(raw, sheet)
  }
  return sheet
}

function ratioFor(width: number, height: number): string {
  const g = gcd(width, height)
  return `${width / g}:${height / g}`
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b)
}

function linkButton(link: { label: string; href: string } | undefined, bag: Collector, className = 'btn'): VNode | null {
  if (!link) return null
  return h('a', { class: className, href: resolvedHref(link.href, bag) }, link.label)
}

const SAMPLE_ID = 'med_00000000000000000000000001'

/** What a builder preview shows where a photo is not in the library: the sample photo of a new section, or a lost one. */
export function previewPlaceholder(mediaId: string): string {
  const [line1, line2] = mediaId === SAMPLE_ID ? ['Sample photo', 'Choose one in the panel'] : ['Photo not found', 'Choose another in the panel']
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720" viewBox="0 0 960 720"><rect width="960" height="720" fill="#e5e7eb"/><rect x="24" y="24" width="912" height="672" fill="none" stroke="#9ca3af" stroke-width="4" stroke-dasharray="16 12"/><text x="480" y="350" font-family="system-ui,sans-serif" font-size="44" fill="#374151" text-anchor="middle">${line1}</text><text x="480" y="410" font-family="system-ui,sans-serif" font-size="30" fill="#4b5563" text-anchor="middle">${line2}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

function authoredCss(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value : ''
}

function emitSectionCss(block: StoredBlock, site: SiteRenderContext): string {
  if (block.type.includes('/') && !pluginBlockRuntime(site, block.type)) return ''
  const css = authoredCss(block.css)
  if (!css) return ''
  return sanitizeCss(css, { scope: 'section', sectionId: block.id, mode: 'emit' })
}

function emitSiteCss(brand: SiteRenderContext['brand']): string {
  if (!brand) return ''
  const css = authoredCss(brand.customCss)
  if (!css) return ''
  return sanitizeCss(css, { scope: 'site', mode: 'emit' })
}

/** The type's glass settings when glass draws on it: the site toggle is on, the type is hookable and not off. */
function activeGlass(site: SiteRenderContext, type: string): ComponentGlass | null {
  if (!site.glass?.enabled || !isGlassType(type)) return null
  const settings = site.glass.types[type] ?? {}
  return settings.off ? null : settings
}

/** data-glass on the type's hook elements (ADR 0027). Only when glass is active, so other pages stay byte-identical. */
function withGlass(block: StoredBlock, site: SiteRenderContext, bag: Collector, vnode: VNode): VNode {
  if (!vnode || !activeGlass(site, block.type)) return vnode
  if (hookGlass(vnode, GLASS_HOOKS[block.type as keyof typeof GLASS_HOOKS], bag) && block.type.includes('/')) bag.glassPlugins.add(block.type)
  return vnode
}

/** Walk a vnode tree and set data-glass where a rule matches. Nothing inside a card or a lens is hooked. True if any hook was set. */
export function hookGlass(root: unknown, rules: readonly GlassHookRule[], bag: { needsGlassJs: boolean }): boolean {
  let hooked = false
  const visit = (node: unknown, parent: string[], within: Set<string>) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach((n) => visit(n, parent, within))
    const v = node as VNode
    let cls: string[] = parent
    let inside = within
    if (typeof v.type === 'string') {
      cls = typeof v.props?.class === 'string' ? v.props.class.split(/\s+/).filter(Boolean) : []
      // The film play button and the cover outline stay drawn on the photo. Glass would fill them.
      const rule = cls.includes('btn-film') || cls.includes('hero-ghost')
        ? undefined
        : rules.find((r) => (r.cls ? cls.includes(r.cls) : true) && (r.tag ? v.type === r.tag : true) && (r.parent ? parent.includes(r.parent) : true) && (r.within ? within.has(r.within) : true) && (r.cls || r.tag))
      if (rule) {
        v.props = { ...v.props, 'data-glass': rule.kind }
        bag.needsGlassJs = true
        hooked = true
        // No glass inside glass: a card's own button stays the theme's.
        if (rule.kind !== 'button') return
      }
      if (cls.length) inside = new Set([...within, ...cls])
    }
    if (Array.isArray(v.children)) v.children.forEach((c) => visit(c, cls, inside))
  }
  visit(root, [], new Set())
  return hooked
}

/** A site part's hooks (header, footer; never the hidden header layout copy), when glass is on for that part. */
function withPartGlass(part: 'SiteHeader' | 'SiteFooter', site: SiteRenderContext, bag: Collector, vnode: VNode | null): VNode | null {
  if (vnode && activeGlass(site, part)) hookGlass(vnode, GLASS_HOOKS[part], bag)
  return vnode
}

/** The data-sb-type hook on a core section, added only when the site has CSS or a glass tint for its type (byte-identical otherwise). */
function withTypeCss(block: StoredBlock, site: SiteRenderContext, vnode: VNode): VNode {
  if (block.type.includes('/') || (!authoredCss(site.componentCss?.[block.type]) && !activeGlass(site, block.type)?.tint)) return vnode
  const attrs = { 'data-sb-type': block.type }
  if (vnode && typeof vnode.type === 'string') return cloneVNode(vnode, attrs)
  return h('div', attrs, [vnode])
}

/** Each section type on the page once: the site's CSS for it, scoped to that type. */
function emitComponentCss(doc: PageDoc, site: SiteRenderContext): string {
  if (!site.componentCss && !site.glass?.enabled) return ''
  let css = ''
  let tints = ''
  for (const type of new Set(blocksOnPage(doc.blocks).map((block) => block.type))) {
    // The type's glass tint comes first, so the type's own CSS (and a section's) can override --sk-glass-tint.
    const tint = activeGlass(site, type)?.tint
    if (tint && /^#[0-9a-f]{6}$/i.test(tint)) tints += `[data-sb-type="${type}"]{--sk-glass-tint:${tint}}`
    const text = authoredCss(site.componentCss?.[type])
    if (!text || (type.includes('/') && !pluginBlockRuntime(site, type))) continue
    css += componentCssFor(type, text, 'emit')
  }
  if (Buffer.byteLength(css, 'utf8') > COMPONENT_CSS_PAGE_MAX_BYTES) throw new CssRejected(1, 1, "This page's section-type CSS is over the limit.")
  return tints + css
}

/** The attribute is added only when this section has CSS, so pages without it stay byte-identical. */
function withSectionCss(block: StoredBlock, vnode: VNode): VNode {
  if (!authoredCss(block.css)) return vnode
  const attrs = { 'data-sb-css': block.id }
  if (vnode && typeof vnode.type === 'string') return cloneVNode(vnode, attrs)
  return h('div', attrs, [vnode])
}

/** In a builder preview, mark each section with its block id (for click to select), and never let one bad section
 * stop the page from drawing. */
function previewBlock(block: StoredBlock, draw: () => VNode): VNode {
  let vnode: VNode
  try {
    vnode = draw()
  } catch {
    vnode = h('section', { class: 'section' }, [h('div', { class: 'wrap' }, [h('p', `This ${block.type} section can't be shown until the problems in the panel on the right are fixed.`)])])
  }
  if (vnode && typeof vnode.type === 'string') return cloneVNode(vnode, { 'data-block-id': block.id })
  return h('div', { 'data-block-id': block.id }, [vnode])
}

function backgroundClass(props?: Record<string, unknown>): string {
  if (props?.background === 'card') return ' bg-card'
  if (props?.background === 'warm') return ' bg-warm'
  if (props?.background === 'dark') return ' bg-dark'
  return ''
}

function wrapSection(children: VNode | null | Array<VNode | null>, props?: Record<string, unknown>, extraClass = ''): VNode {
  return h('section', { class: 'section' + backgroundClass(props) + extraClass }, [h('div', { class: 'wrap' }, Array.isArray(children) ? children : [children])])
}

function heroSlides(props: Record<string, unknown>): Array<Record<string, unknown>> {
  if (!Array.isArray(props.slides)) return []
  return props.slides.filter((slide): slide is Record<string, unknown> => !!slide && typeof slide === 'object' && !Array.isArray(slide))
}

/** A real carousel: Hero in a carousel mode with at least two slides. The same check picks the CSS and the script flag. */
function heroCarouselActive(block: { type: string; props: Record<string, unknown> }): boolean {
  if (block.type !== 'Hero') return false
  const mode = block.props.mode
  if (mode !== 'image-carousel' && mode !== 'video-carousel') return false
  return heroSlides(block.props).length >= 2
}

interface VideoFilm {
  video: string
  label?: string
  transcript?: string
}

function videoFilmOf(value: unknown): VideoFilm | undefined {
  if (!value || typeof value !== 'object') return undefined
  const film = value as Record<string, unknown>
  if (typeof film.video !== 'string' || !film.video) return undefined
  return {
    video: film.video,
    label: typeof film.label === 'string' && film.label.trim() ? film.label.trim() : undefined,
    transcript: typeof film.transcript === 'string' && film.transcript.trim() ? film.transcript.trim() : undefined,
  }
}

function videoSrc(videoId: string, site: SiteRenderContext): { src: string; mime: string } {
  const clip = site.media[videoId]
  const webm = clip?.mime === 'video/webm'
  return { src: `/media/${videoId}.${webm ? 'webm' : 'mp4'}`, mime: webm ? 'video/webm' : 'video/mp4' }
}

/** The film button and its dialog. Without hero.js the button is a plain link to the file, which every browser can play. */
function videoFilmNodes(film: VideoFilm | undefined, blockId: string, site: SiteRenderContext, bag: Collector): VNode[] {
  if (!film) return []
  if (!site.media[film.video] && site.mediaComplete) return []
  bag.media.add(film.video)
  bag.needsHeroJs = true
  const { src, mime } = videoSrc(film.video, site)
  const label = film.label ?? 'Watch the film'
  const dialogId = `film-${blockId}`
  const paragraphs = (film.transcript ?? '').split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean)
  return [
    h('a', { class: 'btn btn-film hero-film', href: src, 'data-film': dialogId }, [
      heroSvg({ d: 'M8 5l12 7-12 7z', fill: 'currentColor' }),
      h('span', label),
    ]),
    h('dialog', { class: 'hero-film-dialog', id: dialogId, 'aria-label': label }, [
      h('div', { class: 'hero-film-box' }, [
        h('button', { type: 'button', class: 'hero-film-close', 'aria-label': 'Close the film' }, [
          heroSvg({ d: 'M6 6l12 12M18 6 6 18', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' }),
        ]),
        h('video', { class: 'hero-film-video', controls: true, playsinline: true, preload: 'none' }, [h('source', { src, type: mime })]),
        paragraphs.length ? h('details', { class: 'hero-film-transcript' }, [h('summary', 'Transcript'), ...paragraphs.map((part) => h('p', part))]) : null,
      ]),
    ]),
  ]
}

function renderVideoHeroSection(
  heading: unknown,
  subheading: unknown,
  poster: ImageRef | undefined,
  videoId: string,
  cta: unknown,
  site: SiteRenderContext,
  bag: Collector,
  firstHero: boolean,
  reserve: VNode | null = null,
  sizeClass = '',
  extras: { blockId?: string; film?: VideoFilm; eyebrow?: unknown; secondary?: unknown; subClass?: string; optionClass?: string } = {},
): VNode {
  if (videoId && (site.media[videoId] || !site.mediaComplete)) bag.media.add(videoId)
  const clip = videoId ? site.media[videoId] : undefined
  const playVideo = !!videoId && (!!clip || !site.mediaComplete)
  const ext = clip?.mime === 'video/webm' ? 'webm' : 'mp4'
  const mime = clip?.mime === 'video/webm' ? 'video/webm' : 'video/mp4'
  if (playVideo) bag.needsHeroJs = true
  const filmNodes = videoFilmNodes(extras.film, extras.blockId ?? 'hero', site, bag)
  return h('section', { class: (reserve ? 'hero hero-lead' : 'hero') + sizeClass + (extras.optionClass ?? ''), 'aria-label': String(heading ?? '') }, [
    ...(reserve ? [reserve] : []),
    pictureVNode(poster, site, bag, { slot: HERO_SLOT, eager: firstHero, class: 'hero-media', sizes: HERO_SIZES }),
    playVideo
      ? h('video', { class: 'hero-video', autoplay: true, muted: true, loop: true, playsinline: true, preload: 'none', 'aria-hidden': 'true' }, [
          h('source', { src: `/media/${videoId}.${ext}`, type: mime, media: `(min-width: ${BREAKPOINTS.md}px)` }),
        ])
      : null,
    h('div', { class: 'hero-inner' }, coverHeroInner(heading, subheading, extras.eyebrow, cta, extras.secondary, bag, filmNodes[0] ? [filmNodes[0]] : [], extras.subClass)),
    ...filmNodes.slice(1),
    playVideo
      ? h('button', { type: 'button', class: 'hero-video-toggle', 'aria-pressed': 'false', 'aria-label': 'Pause the background video', hidden: true }, [
          heroSvg({ d: 'M8 5v14M16 5v14', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' }, 'ico-pause'),
          heroSvg({ d: 'M8 5l12 7-12 7z', fill: 'currentColor' }, 'ico-play'),
        ])
      : null,
  ])
}

/** A single-clip video hero (VideoHero, or Hero in video mode without a working carousel). It gets the pause button and its CSS. */
function videoHeroPlays(block: StoredBlock): boolean {
  const p = block.props as Record<string, unknown>
  if (block.type === 'VideoHero') return typeof p.video === 'string' && !!p.video
  if (block.type !== 'Hero') return false
  if (p.mode === 'video') return typeof p.video === 'string' && !!p.video
  return p.mode === 'video-carousel' && !heroCarouselActive(block) && typeof p.video === 'string' && !!p.video
}

function slideText(value: unknown): string {
  return typeof value === 'string' && value ? value : ''
}

function heroSr(label: string): VNode {
  return h('span', { class: 'hero-sr' }, label)
}

function heroSvg(pathAttrs: Record<string, string>, className?: string): VNode {
  return h(
    'svg',
    {
      ...(className ? { class: className } : {}),
      viewBox: '0 0 24 24',
      width: 24,
      height: 24,
      'aria-hidden': 'true',
      focusable: 'false',
    },
    [h('path', pathAttrs)],
  )
}

function renderHeroCarousel(block: StoredBlock, site: SiteRenderContext, bag: Collector, firstHero: boolean): VNode {
  const p = block.props
  const slides = heroSlides(p)
  const count = slides.length
  const videoMode = p.mode === 'video-carousel'
  const first = slides[0] ?? {}
  const heading = slideText(first.heading) || String(p.heading ?? '')
  const subheading = slideText(first.subheading) || (p.subheading ? String(p.subheading) : '')
  return h('section', { class: heroCoverClass(p, false, ' hero-carousel'), tabindex: '0', 'aria-roledescription': 'carousel', 'aria-label': String(p.heading ?? '') }, [
    h(
      'div',
      { class: 'hero-stage' },
      slides.map((slide, index) => {
        const slideHeading = slideText(slide.heading)
        const slideSubheading = slideText(slide.subheading)
        const image = (slide.image as ImageRef | undefined) ?? (p.poster as ImageRef | undefined) ?? (p.image as ImageRef | undefined)
        const children: VNode[] = []
        const picture = pictureVNode(image, site, bag, { slot: HERO_SLOT, eager: firstHero && index === 0, class: 'hero-media', sizes: HERO_SIZES })
        if (picture) children.push(picture)
        if (videoMode) {
          const video = carouselVideo(slide, site, bag)
          if (video) children.push(video)
        }
        return h(
          'div',
          {
            class: 'hero-slide',
            'aria-roledescription': 'slide',
            'aria-label': `Slide ${index + 1} of ${count}`,
            hidden: index === 0 ? undefined : true,
            'data-heading': slideHeading || undefined,
            'data-subheading': slideSubheading || undefined,
          },
          children,
        )
      }),
    ),
    h('div', { class: 'hero-inner' }, coverHeroInner(heading, subheading, p.eyebrow, p.cta, p.secondary, bag, [], heroSubClass(p))),
    h('div', { class: 'hero-controls', hidden: true }, [
      h('button', { type: 'button', class: 'hero-prev', 'aria-label': 'Previous slide' }, [
        heroSvg({ d: 'M15 4 7 12l8 8', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
        heroSr('Previous slide'),
      ]),
      h('button', { type: 'button', class: 'hero-pause', 'aria-label': 'Pause' }, [
        heroSvg({ d: 'M8 5v14M16 5v14', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' }, 'ico-pause'),
        heroSvg({ d: 'M8 5l12 7-12 7z', fill: 'currentColor' }, 'ico-play'),
        heroSr('Pause'),
      ]),
      ...slides.map((_, index) =>
        h('button', { type: 'button', class: 'hero-dot', 'aria-label': `Slide ${index + 1} of ${count}` }, [heroSr(`Slide ${index + 1} of ${count}`)]),
      ),
      h('button', { type: 'button', class: 'hero-next', 'aria-label': 'Next slide' }, [
        heroSvg({ d: 'M9 4l8 8-8 8', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
        heroSr('Next slide'),
      ]),
      h('span', { class: 'hero-live', 'aria-live': 'off' }, `Slide 1 of ${count}`),
    ]),
  ])
}

function carouselVideo(slide: Record<string, unknown>, site: SiteRenderContext, bag: Collector): VNode | null {
  const videoId = typeof slide.video === 'string' ? slide.video : ''
  if (!videoId) return null
  const clip = site.media[videoId]
  if (!clip && site.mediaComplete) return null
  if (clip || !site.mediaComplete) bag.media.add(videoId)
  const ext = clip?.mime === 'video/webm' ? 'webm' : 'mp4'
  const mime = clip?.mime === 'video/webm' ? 'video/webm' : 'video/mp4'
  return h('video', {
    class: 'hero-video',
    muted: true,
    playsinline: true,
    loop: true,
    preload: 'none',
    'data-src': `/media/${videoId}.${ext}`,
    'data-type': mime,
  })
}

export const MISSING_PLUGIN_TEXT = 'This section belongs to a plugin that is turned off or was removed. You can remove it. Turning the plugin back on brings it back.'

/** Shown where a plugin script would run. Previews do not run it. */
export const PLUGIN_SCRIPT_PREVIEW_NOTE = 'This widget runs once the page is published.'

function pluginBlockRuntime(site: SiteRenderContext, storedType: string): PluginBlockRuntime | undefined {
  if (site.pluginBlocks) return site.pluginBlocks[storedType]
  return getPluginRuntime(storedType)
}

function missingPluginNote(): VNode {
  return h('section', { class: 'section' }, [h('div', { class: 'wrap' }, [h('p', MISSING_PLUGIN_TEXT)])])
}

function pluginHooks(site: SiteRenderContext, bag: Collector): TemplateHooks {
  return {
    richtext: (value) => {
      if (!value || typeof value !== 'object' || (value as { type?: unknown }).type !== 'doc' || !Array.isArray((value as { content?: unknown }).content)) return null
      const nodes = renderRichText(value as RichTextDoc, bag)
      return nodes.length ? nodes : null
    },
    image: (value, slot) => {
      if (!value || typeof value !== 'object' || typeof (value as { media?: unknown }).media !== 'string') return null
      return pictureVNode(value as ImageRef, site, bag, { slot, sizes: `(min-width: 1160px) ${slot.width}px, 100vw` })
    },
    link: (value, plain) => pluginLinkNode(value, bag, plain),
  }
}

function pluginLinkNode(value: unknown, bag: Collector, plain = false): VNode | null {
  if (!value || typeof value !== 'object') return null
  const label = (value as { label?: unknown }).label
  const href = (value as { href?: unknown }).href
  if (typeof label !== 'string' || !label || typeof href !== 'string' || !isSafeHref(href)) return null
  const props: Record<string, string> = { href: resolvedHref(href, bag) }
  if (!plain) props.class = 'btn'
  return h('a', props, label)
}

function publishPluginEndpoint(drawn: VNode | null, runtime: PluginBlockRuntime, site: SiteRenderContext, bag: Collector): VNode | null {
  const published = endpointPublish(runtime.endpointFields ?? [], runtime.settings, site.origin)
  for (const origin of published.origins) bag.connectSrcs.add(origin)
  if (!Object.keys(published.attrs).length) return drawn
  return drawn && typeof drawn.type === 'string' ? cloneVNode(drawn, published.attrs) : h('div', published.attrs, drawn ? [drawn] : [])
}

function renderPluginBlock(block: StoredBlock, site: SiteRenderContext, bag: Collector): VNode | null {
  const runtime = pluginBlockRuntime(site, block.type)
  if (!runtime) return site.preview ? missingPluginNote() : null
  for (const origin of runtime.csp.img) bag.imgSrcs.add(origin)
  for (const origin of runtime.csp.font) bag.fontSrcs.add(origin)
  for (const origin of runtime.csp.frame) bag.frameSrcs.add(origin)
  for (const origin of runtime.csp.connect) bag.connectSrcs.add(origin)
  for (const origin of runtime.csp.script ?? []) bag.scriptSrcs.add(origin)
  const props = block.props as Record<string, unknown>
  const vnode = runtime.render(
    {
      props,
      computed: evaluateComputed(runtime.computed, props),
      settings: runtime.settings,
      sectionId: block.id,
      blockSlug: pluginTypeSlug(block.type),
    },
    pluginHooks(site, bag),
  )
  let drawn = vnode
  if (runtime.css || runtime.siteCss || authoredCss(site.componentCss?.[block.type])) {
    drawn = vnode && typeof vnode.type === 'string' ? cloneVNode(vnode, { 'data-sb-plugin': block.type }) : h('div', { 'data-sb-plugin': block.type }, [vnode])
  }
  // Preview and share links set site.preview. They must not publish the address or its origin.
  if (!site.preview) {
    const stamped = publishPluginEndpoint(drawn, runtime, site, bag)
    if (stamped) drawn = stamped
  }
  // The script stays out of a preview. The builder page shares the builder's origin, and a share link must not contact another site.
  if (!site.preview || !runtime.scripts?.length) return drawn
  return h('div', { 'data-plugin-preview': runtime.pluginId }, [drawn, h('p', { class: 'embed-fallback' }, PLUGIN_SCRIPT_PREVIEW_NOTE)])
}

function renderChildBlock(block: StoredBlock, site: SiteRenderContext, bag: Collector): VNode | null {
  const drawn = () => renderBlock(block, site, bag, false)
  const vnode = site.preview ? previewBlock(block, () => drawn() ?? missingPluginNote()) : drawn()
  if (!vnode) return null
  return withSectionCss(block, withTypeCss(block, site, withGlass(block, site, bag, vnode)))
}

function renderBlock(block: StoredBlock, site: SiteRenderContext, bag: Collector, firstHero: boolean, reserve: VNode | null = null): VNode | null {
  if (block.type.includes('/')) return renderPluginBlock(block, site, bag)
  if (block.type === 'Columns') return renderColumnsBlock(block, (child) => renderChildBlock(child, site, bag))
  const p = block.props as Record<string, unknown>
  switch (block.type) {
    case 'Hero': {
      const composition = heroComposition(p)
      if (composition !== 'cover') return renderHeroOpen(p, site, bag, firstHero, composition)
      if (p.mode === 'video' || (p.mode === 'video-carousel' && !heroCarouselActive(block))) {
        return renderVideoHeroSection(
          p.heading,
          p.subheading,
          (p.poster as ImageRef | undefined) ?? (p.image as ImageRef | undefined),
          typeof p.video === 'string' ? p.video : '',
          p.cta,
          site,
          bag,
          firstHero,
          reserve,
          heroSizeClass(p),
          { eyebrow: p.eyebrow, secondary: p.secondary, subClass: heroSubClass(p), optionClass: heroCoverOptionClass(p) },
        )
      }
      if (heroCarouselActive(block)) {
        bag.needsHeroJs = true
        return renderHeroCarousel(block, site, bag, firstHero)
      }
      return h('section', { class: heroCoverClass(p, !!reserve), 'aria-label': String(p.heading ?? '') }, [
        ...(reserve ? [reserve] : []),
        pictureVNode(p.image as ImageRef | undefined, site, bag, { slot: HERO_SLOT, eager: firstHero, class: 'hero-media', sizes: HERO_SIZES }),
        h('div', { class: 'hero-inner' }, coverHeroInner(p.heading, p.subheading, p.eyebrow, p.cta, p.secondary, bag, [], heroSubClass(p))),
      ])
    }
    case 'VideoHero':
      return renderVideoHeroSection(p.heading, p.subheading, p.poster as ImageRef | undefined, typeof p.video === 'string' ? p.video : '', p.cta, site, bag, firstHero, reserve, '', {
        blockId: block.id,
        film: videoFilmOf(p.film),
      })
    case 'RichText':
      return wrapSection([h('div', { class: 'prose' }, renderRichText(p.content as RichTextDoc, bag))], p)
    case 'TextAndImage': {
      const layout = p.layout === 'image-left' ? 'split split-image-left' : 'split'
      const style = textImageStyleName(p)
      const copyClass = style === 'overlap' ? 'split-copy prose sk-fill' : 'split-copy prose'
      const sectionClass = style === 'bleed' ? ' split-open split-bleed' : style === 'overlap' ? ' split-open split-overlap' : ''
      return wrapSection(
        h('div', { class: layout }, [
          h('div', { class: copyClass }, [
            p.heading ? h('h2', String(p.heading)) : null,
            ...renderRichText(p.content as RichTextDoc, bag),
          ]),
          pictureVNode(p.image as ImageRef | undefined, site, bag, { slot: { width: 960, height: 720 }, sizes: style === 'bleed' ? BLEED_SIZES : HALF_SIZES }),
        ]),
        p,
        sectionClass,
      )
    }
    case 'Image':
      return wrapSection(
        h('figure', { class: 'figure' }, [
          pictureVNode(p.image as ImageRef | undefined, site, bag, { slot: { width: 1280, height: 853 }, sizes: FIGURE_SIZES }),
          p.caption ? h('figcaption', String(p.caption)) : null,
        ]),
        p,
      )
    case 'Gallery': {
      const images = (p.images as ImageRef[] | undefined) ?? []
      const layout = galleryLayoutName(p)
      return wrapSection([
        p.heading ? h('h2', String(p.heading)) : null,
        h('div', { class: layout === 'grid' ? 'gallery' : `gallery gallery-open gallery-${layout}` }, images.map((img, index) => {
          if (layout === 'columns') return pictureVNode(img, site, bag, { sizes: GRID_SIZES })
          if (layout === 'mosaic') return pictureVNode(img, site, bag, { slot: { width: 800, height: 800 }, class: 'sk-r1', sizes: index === 0 ? MOSAIC_LEAD_SIZES : GRID_SIZES })
          return pictureVNode(img, site, bag, { slot: { width: 800, height: 800 }, sizes: GRID_SIZES })
        })),
      ], p, ` layout-${layout}`)
    }
    case 'Quote':
      return wrapSection(
        h('blockquote', { class: 'quote' }, [h('p', String(p.text ?? '')), p.attribution ? h('footer', String(p.attribution)) : null]),
        p,
      )
    case 'Stats': {
      const items = (p.items as { value: string; label: string }[] | undefined) ?? []
      const layout = statsLayoutName(p)
      const figures = h(
        'div',
        { class: 'stats' },
        items.map((item, index) => {
          const cell = [h('span', { class: 'stat-value' }, item.value), h('span', { class: 'stat-label' }, item.label)]
          // The value stays before the label. A later cell carries the rule; the first does not.
          return layout === 'boxes' || index === 0 ? h('div', cell) : h('div', { class: 'stats-rule' }, cell)
        }),
      )
      const heading = p.heading ? h('h2', String(p.heading)) : null
      const sectionClass = layout === 'plain' ? ' stats-open stats-plain' : layout === 'band' ? ' stats-open stats-band' : ''
      return wrapSection([heading, figures], p, sectionClass)
    }
    case 'CardGrid': {
      const layout = cardLayoutName(p)
      return wrapSection(cardSectionChildren(p, cardItems(p), site, bag, false), p, ` layout-${layout}`)
    }
    case 'PageList': {
      const parsed = pageListPropsSchema.safeParse(p)
      if (!parsed.success) return null
      const props = parsed.data
      const found = queryPageList(props, site.pageCatalog ?? [], site.renderingPageId ?? '', listClock(site, bag.now))
      const cards: CardFields[] = found.map((card) => ({
        title: card.title,
        ...(card.label ? { label: card.label } : {}),
        ...(card.text ? { text: card.text } : {}),
        ...(card.imageId ? { image: { media: card.imageId } } : {}),
        link: { label: card.title.slice(0, 40) || card.href, href: card.href },
      }))
      const measured = { layout: props.layout, ...(props.columns ? { columns: props.columns } : {}), ...(props.heading ? { heading: props.heading } : {}), cards }
      const children = cardSectionChildren(measured, cards, site, bag, true)
      if (props.seeAll) children.push(linkButton(props.seeAll, bag))
      return wrapSection(children, p, ` layout-${props.layout}`)
    }
    case 'CallToAction': {
      const toneClass = `tone-${String(p.tone ?? 'accent')}`
      const button = linkButton(p.button as { label: string; href: string } | undefined, bag)
      const layout = ctaLayoutName(p)
      // Absent and band stay the centred band, with the same classes and the same children.
      if (layout === 'band') {
        return h('section', { class: `cta-band ${toneClass}` }, [
          h('div', { class: 'wrap' }, [
            h('h2', String(p.heading ?? '')),
            p.text ? h('p', String(p.text)) : null,
            button,
          ]),
        ])
      }
      const open = layout === 'panel' ? `cta-open cta-panel sk-center ${toneClass}` : `cta-open cta-split ${toneClass}`
      return h('section', { class: open }, [
        h('div', { class: 'wrap' }, [
          h('div', { class: 'cta-copy' }, [
            h('h2', String(p.heading ?? '')),
            p.text ? h('p', String(p.text)) : null,
          ]),
          button,
        ]),
      ])
    }
    case 'ButtonGroup': {
      const buttons = Array.isArray(p.buttons) ? p.buttons : []
      const heading = typeof p.heading === 'string' ? p.heading.trim() : ''
      const headingId = heading ? `${block.id}-heading` : undefined
      return wrapSection(
        [
          heading ? h('h2', { id: headingId }, heading) : null,
          h(
            'ul',
            { class: 'btn-row', ...(headingId ? { 'aria-labelledby': headingId } : {}) },
            buttons.map((item) => {
              const link = asLink(item)
              if (!link) return null
              const secondary = !!item && typeof item === 'object' && (item as { style?: unknown }).style === 'secondary'
              return h('li', [linkButton(link, bag, secondary ? 'btn-secondary' : 'btn')])
            }),
          ),
        ],
        p,
      )
    }
    case 'FAQ': {
      const items = (p.items as { question: string; answer: RichTextDoc }[] | undefined) ?? []
      if (faqUsesColumns(p)) {
        return wrapSection([
          p.heading ? h('h2', String(p.heading)) : null,
          h(
            'dl',
            { class: 'faq faq-columns sk-c2' },
            items.map((item) => h('div', [
              h('dt', item.question),
              h('dd', { class: 'prose' }, renderRichText(item.answer, bag)),
            ])),
          ),
        ], p, ' layout-columns')
      }
      return wrapSection([
        p.heading ? h('h2', String(p.heading)) : null,
        h(
          'div',
          { class: 'faq' },
          items.map((item) => h('details', [h('summary', item.question), h('div', { class: 'prose' }, renderRichText(item.answer, bag))])),
        ),
      ], p, ' layout-accordion')
    }
    case 'DonationEmbed':
    case 'Embed':
      return renderEmbed(block.type, p, site, bag)
    case 'ImpactTiers':
      return renderImpactTiers(block.id, p, site, bag)
    case 'StripeDonation':
      return renderStripeDonation(p, bag)
    case 'DonationProgress':
      return renderDonationProgress(p, bag)
    case 'MatchBanner':
      return renderMatchBanner(p, bag)
    case 'MatchThermometer':
      return renderMatchThermometer(block.id, p, bag)
    case 'StoryBeforeAfter':
      return renderStoryBeforeAfter(p, site, bag)
    case 'TrustStrip':
      return renderTrustStrip(p, site, bag)
    case 'ContactDetails': {
      const hours = (p.hours as { day: string; hours: string }[] | undefined) ?? []
      const hasContact = !!(p.address || p.email || p.phone)
      return wrapSection([
        p.heading ? h('h2', String(p.heading)) : null,
        h('div', { class: 'contact' }, [
          hasContact
            ? h('address', [
                p.address ? h('div', String(p.address)) : null,
                p.phone ? h('div', [h('a', { href: 'tel:' + String(p.phone).replace(/ /g, '') }, String(p.phone))]) : null,
                p.email ? h('div', [h('a', { href: 'mailto:' + String(p.email) }, String(p.email))]) : null,
              ])
            : null,
          hours.length
            ? h('table', { class: 'hours' }, [
                h('caption', 'Opening hours'),
                h('tbody', hours.map((row) => h('tr', [h('th', { scope: 'row' }, row.day), h('td', row.hours)]))),
              ])
            : null,
        ]),
      ], p)
    }
    case 'LogoCloud':
      return renderLogoCloud(block.id, p, site, bag)
    case 'Team':
      return renderTeam(block.id, p, site, bag)
    case 'Testimonials':
      return renderTestimonials(block.id, p, site, bag)
    case 'Timeline':
      return renderTimeline(block.id, p, bag)
    case 'Pricing':
      return renderPricing(block.id, p, bag)
    case 'Search': {
      if (!site.preview && site.search?.enabled) bag.needsSearchJs = true
      return wrapSection(searchSectionNode(block.id, p, bag.pagePath), p)
    }
    case 'CustomHtml': {
      // Never run in a builder preview: the preview shares the builder's origin and session.
      if (site.preview) return wrapSection(h('p', { class: 'preview-note' }, site.customCode ? `Custom HTML${p.label ? `: ${String(p.label)}` : ''}. It runs on the published page, not in the preview.` : 'Custom HTML is turned off in Settings › Checks and code.'), p)
      if (!site.customCode) return null
      const html = String(p.html ?? '')
      collectCustomHtml(html, bag)
      return wrapSection(h('div', { class: 'custom-html', innerHTML: html }), p)
    }
    case 'Divider':
      return h('section', { class: `divider ${sectionSpaceClass(p.space)}` }, [h('div', { class: 'wrap' }, [h('hr')])])
    case 'Spacer':
      return h('div', { class: `spacer ${sectionSpaceClass(p.space)}`, 'aria-hidden': 'true' })
    default:
      throw new Error(`Unknown section type "${block.type}" cannot be published.`)
  }
}


function asLink(value: unknown): { label: string; href: string } | undefined {
  if (value && typeof value === 'object' && 'label' in value && 'href' in value) {
    const link = value as { label: string; href: string }
    if (link.label && link.href) return link
  }
  return undefined
}

function addCspOrigin(set: Set<string>, src: string) {
  try {
    const url = new URL(src)
    set.add(`${url.protocol}//${url.host}`)
  } catch {
    /* ignore */
  }
}

function applyBadgeHtml(raw: string, bag: Collector): string {
  const sanitized = sanitizeBadgeHtml(raw)
  for (const src of sanitized.scriptSrcs) {
    bag.scriptSrcs.add(src)
    addCspOrigin(bag.connectSrcs, src)
  }
  for (const src of sanitized.imgSrcs) addCspOrigin(bag.imgSrcs, src)
  for (const src of sanitized.frameSrcs) addCspOrigin(bag.frameSrcs, src)
  return sanitized.html
}

function frequencyLabel(value: string | undefined): string | undefined {
  if (!value) return undefined
  if (value === 'once') return 'One-time'
  return value.charAt(0).toUpperCase() + value.slice(1)
}

interface TierItem {
  amount: string
  title?: string
  explanation?: string
  frequency?: string
  image?: ImageRef
}

function tierGiveAttrs(item: TierItem, className: string): Record<string, string> {
  const prefill = virtuousPrefill({ amount: item.amount, frequency: item.frequency, label: item.amount })
  const attrs: Record<string, string> = { class: className, href: '#donate' }
  if (prefill.amount) attrs['data-donate-amount'] = prefill.amount
  if (prefill.frequency) attrs['data-donate-frequency'] = prefill.frequency
  if (prefill.label) attrs['data-donate-label'] = prefill.label
  return attrs
}

interface PricingItem {
  name?: unknown
  price?: unknown
  period?: unknown
  note?: unknown
  features?: unknown
  cta?: unknown
  highlight?: unknown
  tag?: unknown
}

function pricingText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** True when a Pricing section uses `.sk-list`: the price list, or any plan with features. */
export function pricingUsesPrimitives(props: Record<string, unknown>): boolean {
  if (props.layout === 'list') return true
  const items = Array.isArray(props.items) ? (props.items as PricingItem[]) : []
  return items.some((item) => {
    const features = item?.features
    return Array.isArray(features) && features.some((feature) => pricingText(feature).trim())
  })
}

/** Plans reuse `.tiers` and `.tier`. A list is that grid plus `.sk-list` (one column, no gap).
 *  The containers are divs, the same way card rows carry `.sk-list`: a ul would need its own margin and marker reset.
 *  `role="list"` keeps them list items. The price string is rendered as given. */
function renderPricing(blockId: string, p: Record<string, unknown>, bag: Collector): VNode {
  const layout = p.layout === 'list' ? 'list' : 'plans'
  const items = Array.isArray(p.items) ? (p.items as PricingItem[]) : []
  const heading = pricingText(p.heading).trim()
  const intro = pricingText(p.intro).trim()
  const headingId = heading ? `${blockId}-heading` : undefined
  const listClass = layout === 'list' ? 'tiers price-list sk-list' : items.length === 4 ? 'tiers price-plans price-four' : 'tiers price-plans'
  const rows = items.map((item) => {
    const tag = pricingText(item.tag).trim()
    const features = Array.isArray(item.features) ? item.features.map(pricingText).filter((feature) => feature.trim()) : []
    const mark = item.highlight === true ? ' price-mark' : ''
    const featureList = features.length
      ? h('div', { class: 'tiers price-features sk-list', role: 'list' }, features.map((feature) => h('div', { class: 'price-feature', role: 'listitem' }, feature)))
      : null
    const body = [
      tag ? h('p', { class: 'eyebrow' }, tag) : null,
      h('h3', pricingText(item.name)),
      h('p', { class: 'tier-amount' }, pricingText(item.price)),
      pricingText(item.period).trim() ? h('p', { class: 'price-period' }, pricingText(item.period)) : null,
      pricingText(item.note).trim() ? h('p', { class: 'price-note' }, pricingText(item.note)) : null,
      featureList,
      linkButton(asLink(item.cta), bag),
    ]
    if (layout === 'list') return h('div', { class: `price-row${mark}`, role: 'listitem' }, body)
    return h('article', { class: `tier${mark}`, role: 'listitem' }, [h('div', { class: 'tier-body' }, body)])
  })
  return wrapSection(
    [
      heading ? h('h2', { id: headingId }, heading) : null,
      intro ? h('p', { class: 'lede' }, intro) : null,
      h('div', { class: listClass, role: 'list', ...(headingId ? { 'aria-labelledby': headingId } : {}) }, rows),
    ],
    p,
    ' price' + ` layout-${layout}`,
  )
}

function renderImpactTiers(blockId: string, p: Record<string, unknown>, site: SiteRenderContext, bag: Collector): VNode {
  if (p.layout === 'picker') return renderImpactPicker(blockId, p, site, bag)
  const items = (p.items as TierItem[] | undefined) ?? []
  bag.needsEmbedJs = true
  return wrapSection([
    ...(typeof p.eyebrow === 'string' && p.eyebrow.trim() ? [h('p', { class: 'eyebrow' }, p.eyebrow)] : []),
    p.heading ? h('h2', String(p.heading)) : null,
    p.intro ? h('p', { class: 'lede' }, String(p.intro)) : null,
    h(
      'div',
      { class: 'tiers' },
      items.map((item) => {
        const frequency = virtuousPrefill({ amount: item.amount, frequency: item.frequency, label: item.amount }).frequency
        return h('article', { class: 'tier' }, [
          h('a', tierGiveAttrs(item, 'tier-give'), [
            pictureVNode(item.image, site, bag, { slot: { width: 640, height: 480 }, sizes: GRID_SIZES }),
            h('div', { class: 'tier-body' }, [
              h('p', { class: 'tier-amount' }, item.amount),
              item.title ? h('h3', item.title) : null,
              item.explanation ? h('p', item.explanation) : null,
              frequency ? h('p', { class: 'tier-frequency' }, frequencyLabel(frequency) ?? frequency) : null,
            ]),
          ]),
        ])
      }),
    ),
    p.otherAmount ? h('p', { class: 'tier-other' }, [h('a', { class: 'tier-give', href: '#donate' }, String(p.otherAmount))]) : null,
    linkButton(asLink(p.cta), bag),
  ], p)
}

const PICKER_SIZES = '(max-width: 759px) 100vw, 560px'

function renderImpactPicker(blockId: string, p: Record<string, unknown>, site: SiteRenderContext, bag: Collector): VNode {
  const items = (p.items as TierItem[] | undefined) ?? []
  bag.needsEmbedJs = true
  const group = `it-${blockId}`
  const radios = items.map((item, index) =>
    h('input', {
      class: 'ga-sr',
      type: 'radio',
      name: group,
      id: `${group}-${index + 1}`,
      checked: index === 0 ? true : undefined,
    }),
  )
  const figures = items.map((item, index) =>
    h('figure', { class: 'ga-f', hidden: index === 0 ? undefined : true }, [
      pictureVNode(item.image, site, bag, { slot: { width: 640, height: 480 }, sizes: PICKER_SIZES, eager: index === 0 }),
      h('figcaption', [h('b', item.amount), item.explanation ? h('span', item.explanation) : null]),
    ]),
  )
  const labels = items.map((item, index) =>
    h('label', { class: 'ga-l', for: `${group}-${index + 1}` }, [h('b', item.amount), item.title ? h('span', item.title) : null]),
  )
  const gives = items.map((item, index) =>
    h('a', { ...tierGiveAttrs(item, 'btn tier-give ga-give'), hidden: index === 0 ? undefined : true }, `Give ${item.amount}`),
  )
  const other = typeof p.otherAmount === 'string' && p.otherAmount.trim() ? h('a', { class: 'tier-other', href: '#donate' }, p.otherAmount) : null
  return wrapSection([
    ...(typeof p.eyebrow === 'string' && p.eyebrow.trim() ? [h('p', { class: 'eyebrow' }, p.eyebrow)] : []),
    p.heading ? h('h2', String(p.heading)) : null,
    p.intro ? h('p', { class: 'lede' }, String(p.intro)) : null,
    h('div', { class: 'ga' }, [
      ...radios,
      h('div', { class: 'ga-stage' }, figures),
      h('div', { class: 'ga-list' }, labels),
      h('div', { class: 'ga-foot' }, [...gives, other]),
    ]),
    // No section button under the picker: the card's own "Give $X" is the ask.
  ], p)
}

interface StripeTier {
  amount: string
  impact: string
  href: string
}

function stripeTiers(value: unknown): StripeTier[] {
  if (!Array.isArray(value)) return []
  const tiers: StripeTier[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    if (typeof row.amount !== 'string' || typeof row.impact !== 'string' || typeof row.href !== 'string') continue
    tiers.push({ amount: row.amount, impact: row.impact, href: row.href })
  }
  return tiers
}

/** Currency symbol plus the amount label. A label that already starts with the symbol is left as written. */
function stripeAmountLabel(currency: string, amount: string): string {
  const symbol = currency.trim()
  const label = amount.trim()
  if (!symbol || label.startsWith(symbol)) return label
  return symbol + label
}

function stripeTierCard(item: StripeTier, currency: string, clientReferenceId: string | undefined, bag: Collector): VNode | null {
  const href = stripeDonationHref(item.href, clientReferenceId)
  if (!href) return null
  return h('article', { class: 'tier' }, [
    h('a', { class: 'tier-give', href: resolvedHref(href, bag) }, [
      h('div', { class: 'tier-body' }, [
        h('p', { class: 'tier-amount' }, stripeAmountLabel(currency, item.amount)),
        item.impact.trim() ? h('p', item.impact) : null,
      ]),
    ]),
  ])
}

function stripeTierCards(items: StripeTier[], currency: string, clientReferenceId: string | undefined, bag: Collector): VNode[] {
  const cards: VNode[] = []
  for (const item of items) {
    const card = stripeTierCard(item, currency, clientReferenceId, bag)
    if (card) cards.push(card)
  }
  return cards
}

function renderStripeDonation(p: Record<string, unknown>, bag: Collector): VNode {
  const currency = typeof p.currency === 'string' && p.currency.trim() ? p.currency : '$'
  const clientReferenceId = p.prefillClientReference === true ? clientReferenceForPath(bag.pagePath) : undefined
  const oneTime = stripeTierCards(stripeTiers(p.tiers), currency, clientReferenceId, bag)
  const monthly = stripeTierCards(stripeTiers(p.monthly), currency, clientReferenceId, bag)
  const other = p.other && typeof p.other === 'object' ? (p.other as { label?: unknown; href?: unknown }) : undefined
  const otherHref = typeof other?.href === 'string' ? stripeDonationHref(other.href, clientReferenceId) : null
  const otherLabel = typeof other?.label === 'string' ? other.label.trim() : ''
  return wrapSection([
    p.heading ? h('h2', String(p.heading)) : null,
    p.intro ? h('p', { class: 'lede' }, String(p.intro)) : null,
    monthly.length ? h('p', { class: 'eyebrow' }, 'One-time') : null,
    oneTime.length ? h('div', { class: 'tiers' }, oneTime) : null,
    otherHref && otherLabel ? h('p', { class: 'tier-other' }, [h('a', { class: 'tier-give', href: resolvedHref(otherHref, bag) }, otherLabel)]) : null,
    monthly.length ? h('p', { class: 'eyebrow' }, 'Monthly') : null,
    monthly.length ? h('div', { class: 'tiers' }, monthly) : null,
    typeof p.smallPrint === 'string' && p.smallPrint.trim() ? h('p', { class: 'tier-other' }, p.smallPrint) : null,
  ], p)
}

function renderDonationProgress(p: Record<string, unknown>, bag: Collector): VNode {
  const raised = String(p.raised ?? '')
  const goal = String(p.goal ?? '')
  const currency = typeof p.currency === 'string' ? p.currency : ''
  const percent = progressPercent(raised, goal)
  const raisedLabel = formatMoney(currency, raised)
  const goalLabel = formatMoney(currency, goal)
  const label = typeof p.label === 'string' && p.label ? p.label : 'raised so far'
  return wrapSection([
    p.heading ? h('h2', String(p.heading)) : null,
    percent !== null
      ? h('progress', { class: 'goal-progress', max: 100, value: percent, 'aria-label': `${percent}% of the goal` }, `${percent}%`)
      : null,
    h('p', { class: 'progress-meta' }, `${raisedLabel} ${label} of ${goalLabel}`),
    p.matchLine ? h('p', { class: 'progress-match' }, String(p.matchLine)) : null,
    p.endDate ? h('p', { class: 'progress-date' }, `Until ${String(p.endDate)}`) : null,
    linkButton(asLink(p.cta), bag),
  ], p)
}

function renderMatchBanner(p: Record<string, unknown>, bag: Collector): VNode {
  const endDate = typeof p.endDate === 'string' ? p.endDate : undefined
  const hideWhenPassed = p.hideWhenPassed !== false
  if (endDate && hideWhenPassed && hasEnded(endDate)) {
    return h('section', { class: 'match-banner is-ended', hidden: true, 'aria-hidden': 'true' })
  }
  const end = endDate ? endOfUtcDay(endDate) : null
  if (end) bag.needsEmbedJs = true
  const toneName = String(p.tone ?? 'neutral')
  return h('section', { class: `match-banner tone-${toneName}`, 'data-countdown': end ? end.toISOString() : undefined, 'data-hide-when-passed': end && hideWhenPassed ? 'true' : undefined }, [
    h('div', { class: 'wrap' }, [
      h('p', { class: 'match-message' }, String(p.message ?? '')),
      p.matchLine ? h('p', { class: 'match-line' }, String(p.matchLine)) : null,
      endDate ? h('p', { class: 'match-countdown' }, [h('time', { datetime: endDate, 'data-countdown-label': 'true' }, `Until ${endDate}`)]) : null,
      linkButton(asLink(p.cta), bag),
    ]),
  ])
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function swatch(kind: 'd' | 'm'): VNode {
  return h('span', { class: `th-swatch th-swatch-${kind}`, 'aria-hidden': 'true' })
}

function renderMatchThermometer(blockId: string, p: Record<string, unknown>, bag: Collector): VNode {
  bag.needsThermometerJs = true
  const currency = typeof p.currency === 'string' && p.currency.trim() ? p.currency : '$'
  const figures = thermoFigures({
    goal: num(p.goal),
    raised: num(p.raised),
    matched: num(p.matched),
    donors: num(p.donors),
    matchCap: num(p.matchCap),
    matchUsed: typeof p.matchUsed === 'number' ? p.matchUsed : null,
  })
  const label = gaugeLabel(currency, figures.total, figures.goal, figures.percent)
  const ticks = goalTicks(currency, figures.goal)
  const tube = tubeLayout(figures.percent, figures.raisedShare, figures.totalShare, ticks)
  const bar = barLayout(figures.percent, figures.raisedShare, figures.totalShare)
  const stripeId = `th-stripe-${blockId}`
  const clipId = `th-clip-${blockId}`
  const barStripeId = `th-bar-stripe-${blockId}`
  const barClipId = `th-bar-clip-${blockId}`
  const clock = countdownParts(bag.now, typeof p.endsAt === 'string' ? p.endsAt : '')
  const countdownHeading = typeof p.countdownHeading === 'string' && p.countdownHeading.trim() ? p.countdownHeading : 'Time left'
  const endLabel = typeof p.endLabel === 'string' ? p.endLabel : ''
  const matchMax = figures.matchCap > 0 ? figures.matchCap : 1
  const matchValue = figures.matchCap > 0 ? figures.matchUsed : 0

  const stripeDefs = (id: string) =>
    h('pattern', { id, width: 12, height: 12, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, [
      h('rect', { width: 12, height: 12, class: 'th-stripe-a' }),
      h('rect', { width: 6, height: 12, class: 'th-stripe-b' }),
    ])

  const tubeSvg = h('svg', { class: 'th-tube', viewBox: '0 0 150 420', role: 'img', 'aria-label': label }, [
    h('defs', [
      stripeDefs(stripeId),
      h('clipPath', { id: clipId }, [h('rect', { x: 40, y: 10, width: 40, height: 345, rx: 20 })]),
    ]),
    h('rect', { class: 'th-glass', x: 36, y: 6, width: 48, height: 350, rx: 24 }),
    h('g', { 'clip-path': `url(#${clipId})` }, [
      tube.donationsHeight > 0 ? h('rect', { class: 'th-mercury', x: 40, y: tube.yRaised, width: 40, height: tube.donationsHeight }) : null,
      tube.matchHeight > 0 ? h('rect', { x: 40, y: tube.yTotal, width: 40, height: tube.matchHeight, fill: `url(#${stripeId})` }) : null,
    ]),
    h('circle', { class: 'th-glass', cx: 60, cy: 370, r: 44 }),
    tube.donationsHeight > 0 ? h('circle', { class: 'th-mercury', cx: 60, cy: 370, r: 36 }) : null,
    tube.donationsHeight > 0 ? h('rect', { class: 'th-mercury', x: 40, y: 320, width: 40, height: 40 }) : null,
    tube.donationsHeight > 0 ? h('ellipse', { class: 'th-shine', cx: 50, cy: 356, rx: 7, ry: 11 }) : null,
    h(
      'g',
      { class: 'th-ticks' },
      tube.ticks.flatMap((tick) => [
        h('line', { x1: 84, x2: 94, y1: tick.y, y2: tick.y }),
        tick.showLabel ? h('text', { x: 100, y: r1Text(tick.y + 5) }, tick.label) : null,
      ]),
    ),
    h('g', { class: 'th-badge' }, [
      h('rect', { class: 'th-badge-bg', x: tube.badgeX, y: tube.badgeY, width: tube.badgeW, height: tube.badgeH, rx: 14 }),
      h('text', { class: 'th-badge-text', x: tube.badgeTextX, y: tube.badgeTextY, 'text-anchor': 'middle' }, `${figures.percent}%`),
    ]),
  ])

  const barSvg = h('svg', { class: 'th-bar-svg', viewBox: '0 0 320 78', 'aria-hidden': 'true', focusable: 'false' }, [
    h('defs', [
      stripeDefs(barStripeId),
      h('clipPath', { id: barClipId }, [h('rect', { x: bar.innerX, y: bar.innerY, width: bar.innerW, height: bar.innerH, rx: 19 })]),
    ]),
    h('rect', { class: 'th-glass', x: bar.trackX, y: bar.trackY, width: bar.trackW, height: bar.trackH, rx: 23 }),
    h('g', { 'clip-path': `url(#${barClipId})` }, [
      bar.raisedW > 0 ? h('rect', { class: 'th-mercury', x: bar.innerX, y: bar.innerY, width: bar.raisedW, height: bar.innerH }) : null,
      bar.matchW > 0 ? h('rect', { x: bar.innerX + bar.raisedW, y: bar.innerY, width: bar.matchW, height: bar.innerH, fill: `url(#${barStripeId})` }) : null,
    ]),
    h('g', { class: 'th-badge' }, [
      h('rect', { class: 'th-badge-bg', x: bar.badgeX, y: bar.badgeY, width: bar.badgeW, height: bar.badgeH, rx: 13 }),
      h('text', { class: 'th-badge-text', x: bar.badgeTextX, y: bar.badgeTextY, 'text-anchor': 'middle' }, `${figures.percent}%`),
    ]),
  ])

  const countdown = clock.ended
    ? h('p', { class: 'th-ended' }, ENDED_TEXT)
    : h('div', { class: 'th-cd', 'data-end': String(p.endsAt ?? ''), 'data-ended-text': ENDED_TEXT }, [
        h('div', [h('b', String(clock.days)), h('span', 'days')]),
        h('div', [h('b', pad2(clock.hours)), h('span', 'hrs')]),
        h('div', [h('b', pad2(clock.minutes)), h('span', 'min')]),
        h('div', [h('b', pad2(clock.seconds)), h('span', 'sec')]),
      ])

  return wrapSection([
    p.eyebrow ? h('p', { class: 'eyebrow' }, String(p.eyebrow)) : null,
    p.heading ? h('h2', String(p.heading)) : null,
    p.intro ? h('p', { class: 'lede' }, String(p.intro)) : null,
    h('article', { class: 'th' }, [
      h('div', { class: 'th-hd' }, [
        h('span', { class: 'th-chip' }, [h('span', { class: 'th-dot', 'aria-hidden': 'true' }), chipText(currency, figures.matchCap)]),
        h('p', { class: 'th-big' }, money(currency, figures.total)),
        h('p', { class: 'th-bigl' }, [
          'total impact (gifts + match) of ',
          h('b', money(currency, figures.goal)),
          ' goal · ',
          h('b', `${figures.percent}%`),
          ' funded',
        ]),
      ]),
      h('div', { class: 'th-gauge' }, [
        h('div', { class: 'th-tubewrap' }, [tubeSvg]),
        h('div', { class: 'th-bar', role: 'img', 'aria-label': label }, [
          barSvg,
          h(
            'div',
            { class: 'th-scale' },
            ticks.map((tick) => h('span', tick.label)),
          ),
        ]),
        h('ul', { class: 'th-legend' }, [h('li', [swatch('d'), 'Donations']), h('li', [swatch('m'), 'Matched'])]),
      ]),
      h('div', { class: 'th-info' }, [
        h('dl', { class: 'th-stats' }, [
          h('div', [h('dt', [swatch('d'), 'Raised']), h('dd', money(currency, figures.raised))]),
          h('div', [h('dt', [swatch('m'), 'Matched']), h('dd', money(currency, figures.matched))]),
          h('div', [h('dt', 'Donors'), h('dd', groupNumber(figures.donors))]),
        ]),
        h('div', { class: 'th-mf' }, [
          h('div', { class: 'th-mf-h' }, [
            h('span', 'Match fund used'),
            h('span', [h('b', money(currency, figures.matchUsed)), ` of ${money(currency, figures.matchCap)}`]),
          ]),
          h('progress', { class: 'th-mf-bar', max: matchMax, value: matchValue }, `${figures.matchCap > 0 ? Math.round((figures.matchUsed / figures.matchCap) * 100) : 0}%`),
        ]),
        h('p', { class: 'th-cd-h' }, countdownHeading),
        countdown,
        endLabel ? h('p', { class: 'th-when' }, endLabel) : null,
        linkButton(asLink(p.cta), bag, 'btn'),
        p.note ? h('p', { class: 'th-note' }, String(p.note)) : null,
      ]),
    ]),
  ], p)
}

function r1Text(n: number): number {
  return Math.round(n * 10) / 10
}

function renderStoryBeforeAfter(p: Record<string, unknown>, site: SiteRenderContext, bag: Collector): VNode {
  return wrapSection([
    p.eyebrow ? h('p', { class: 'eyebrow' }, String(p.eyebrow)) : null,
    p.heading ? h('h2', String(p.heading)) : null,
    h('div', { class: 'prose' }, renderRichText(p.content as RichTextDoc, bag)),
    h('div', { class: 'before-after' }, [
      h('figure', [pictureVNode(p.before as ImageRef | undefined, site, bag, { slot: { width: 960, height: 720 }, sizes: HALF_SIZES }), h('figcaption', String(p.beforeCaption ?? 'Before'))]),
      h('figure', [pictureVNode(p.after as ImageRef | undefined, site, bag, { slot: { width: 960, height: 720 }, sizes: HALF_SIZES }), h('figcaption', String(p.afterCaption ?? 'After'))]),
    ]),
    p.quote ? h('blockquote', { class: 'quote' }, [h('p', String(p.quote)), p.attribution ? h('footer', String(p.attribution)) : null]) : null,
    linkButton(asLink(p.cta), bag),
  ], p)
}

interface TrustItem {
  name: string
  logo?: ImageRef
  note?: string
  href?: string
  badgeHtml?: string
  group?: string
}

interface LogoItem {
  logo?: ImageRef
  href?: string
}

function logoPicture(image: ImageRef | undefined, site: SiteRenderContext, bag: Collector, greyscale: boolean): VNode | null {
  if (!image) return null
  const entry = site.media[image.media]
  const known = !!(entry?.width && entry.height)
  const cropped = !!entry?.cropRatios.includes('2:1')
  return pictureVNode(image, site, bag, {
    ...(greyscale ? { class: 'trust-logo' } : {}),
    sizes: GRID_SIZES,
    ...(known && !cropped ? {} : { slot: LOGO_SLOT }),
  })
}

function renderTimeline(blockId: string, p: Record<string, unknown>, bag: Collector): VNode {
  const layout = timelineLayoutName(p)
  const items = timelineItems(p)
  const heading = typeof p.heading === 'string' ? p.heading.trim() : ''
  const headingId = heading ? `${blockId}-heading` : undefined
  return wrapSection([
    heading ? h('h2', { id: headingId }, heading) : null,
    h(
      'ol',
      {
        class: layout === 'agenda' ? 'timeline sk-list' : 'timeline',
        ...(headingId ? { 'aria-labelledby': headingId } : {}),
      },
      items.map((item, index) => {
        const when = typeof item.when === 'string' ? item.when.trim() : ''
        const title = h('h3', item.title ?? '')
        const whenNode = when ? h('p', { class: 'eyebrow' }, when) : null
        const head = when && layout === 'agenda' ? h('div', { class: 'sk-head' }, [title, whenNode]) : null
        const text = typeof item.text === 'string' && item.text.trim() ? h('p', item.text) : null
        const mark = layout === 'agenda'
          ? null
          : h('span', { class: 'timeline-mark', 'aria-hidden': 'true' }, layout === 'steps' ? String(index + 1) : '')
        const liClass = layout === 'agenda' && index < items.length - 1 ? 'sk-rules' : undefined
        const children = [mark, head ?? whenNode, head ? null : title, text, linkButton(asLink(item.link), bag, 'btn-link')].filter((node) => node != null)
        return h('li', liClass ? { class: liClass } : {}, children)
      }),
    ),
  ], p, timelineSectionClass(layout))
}

function renderLogoCloud(blockId: string, p: Record<string, unknown>, site: SiteRenderContext, bag: Collector): VNode {
  const greyscale = p.greyscale === true
  const items = (p.logos as LogoItem[] | undefined) ?? []
  const logos = items.flatMap((item) => {
    const picture = logoPicture(item.logo, site, bag, greyscale)
    if (!picture) return []
    const href = typeof item.href === 'string' && isSafeHref(item.href) ? resolvedHref(item.href, bag) : ''
    const inner = href ? h('a', { href }, [picture]) : picture
    return [h('div', { role: 'listitem' }, [inner])]
  })
  const heading = typeof p.heading === 'string' ? p.heading.trim() : ''
  const headingId = heading ? `${blockId}-heading` : undefined
  return wrapSection([
    heading ? h('h2', { id: headingId }, heading) : null,
    h(
      'div',
      {
        class: 'cards logo-cloud',
        role: 'list',
        ...(headingId ? { 'aria-labelledby': headingId } : { 'aria-label': 'Partner and supporter logos' }),
      },
      logos,
    ),
  ], p)
}

interface QuoteItem {
  quote?: string
  name?: string
  role?: string
  photo?: ImageRef
}

function testimonialLayout(props: Record<string, unknown>): string {
  const layout = props.layout
  return layout === 'feature' || layout === 'strip' ? layout : 'cards'
}

function testimonialsNeedPrimitives(props: Record<string, unknown>): boolean {
  const items = props.items
  if (!Array.isArray(items)) return false
  return items.some((item) => !!item && typeof item === 'object' && !!(item as QuoteItem).photo)
}

function renderTestimonials(blockId: string, p: Record<string, unknown>, site: SiteRenderContext, bag: Collector): VNode {
  const layout = testimonialLayout(p)
  const items = (p.items as QuoteItem[] | undefined) ?? []
  const heading = typeof p.heading === 'string' ? p.heading.trim() : ''
  const headingId = heading ? `${blockId}-heading` : undefined
  const classes = ['cards', 'quotes']
  if (layout === 'feature') classes.push('quotes-feature')
  if (layout === 'strip') classes.push('quotes-strip')
  const quotes = items.map((item) => {
    const name = String(item.name ?? '')
    const role = typeof item.role === 'string' ? item.role.trim() : ''
    const photo = pictureVNode(item.photo, site, bag, { slot: PORTRAIT_SLOT, sizes: '4.5rem', imgClass: 'sk-avatar', altFallback: `Portrait of ${name}` })
    return h('li', { class: 'card' }, [
      h('figure', [
        ...(photo ? [photo] : []),
        h('blockquote', [h('p', String(item.quote ?? ''))]),
        h('figcaption', [
          h('span', { class: 'quote-name' }, name),
          ...(role ? [h('span', { class: 'quote-role' }, role)] : []),
        ]),
      ]),
    ])
  })
  return wrapSection([
    ...(heading ? [h('h2', { id: headingId }, heading)] : []),
    h('ul', { class: classes.join(' '), ...(headingId ? { 'aria-labelledby': headingId } : {}) }, quotes),
  ], p, ` layout-${layout}`)
}

function renderTrustStrip(p: Record<string, unknown>, site: SiteRenderContext, bag: Collector): VNode {
  const items = (p.items as TrustItem[] | undefined) ?? []
  const groups: { label: string; items: TrustItem[] }[] = []
  for (const item of items) {
    const label = item.group?.trim() ?? ''
    const last = groups[groups.length - 1]
    if (last && last.label === label) last.items.push(item)
    else groups.push({ label, items: [item] })
  }
  return wrapSection([
    p.eyebrow ? h('p', { class: 'eyebrow' }, String(p.eyebrow)) : null,
    p.heading ? h('h2', String(p.heading)) : null,
    p.intro ? h('p', { class: 'lede' }, String(p.intro)) : null,
    h(
      'div',
      { class: 'trust-groups' },
      groups.map((group) =>
        h('div', { class: 'trust-group' }, [
          group.label ? h('h3', { class: 'trust-group-label' }, group.label) : null,
          h(
            'ul',
            { class: 'trust-strip' },
            group.items.map((item) => {
              const badge = item.badgeHtml ? applyBadgeHtml(item.badgeHtml, bag) : ''
              const logo = pictureVNode(item.logo, site, bag, { class: 'trust-logo', sizes: TRUST_SIZES })
              const inner: Array<VNode | string | null> = [
                badge ? h('div', { class: 'trust-badge', innerHTML: badge }) : null,
                logo,
                h('span', { class: 'trust-name' }, item.name),
                item.note ? h('span', { class: 'trust-note' }, item.note) : null,
              ]
              const children = inner.filter(Boolean)
              return h('li', { class: 'trust-item' }, [
                item.href && !badge ? h('a', { href: resolvedHref(item.href, bag), class: 'trust-link' }, children) : children,
              ])
            }),
          ),
        ]),
      ),
    ),
  ], p)
}

function donateSymbol(config: Record<string, unknown>): string {
  const raw = config.currency
  if (typeof raw !== 'string' || raw.length < 1 || raw.length > 4 || /[\s<>]/.test(raw)) return '$'
  return raw
}

function donatePreview(symbol: string): VNode {
  const money = (amount: number) => formatMoney(symbol, String(amount))
  const chips = [50, 100, 250, 500]
  return h('div', { class: 'donate-preview' }, [
    h('div', { class: 'dp-tabs', role: 'group', 'aria-label': 'How often' }, [
      h('span', { class: 'dp-tab is-on', 'aria-current': 'true' }, 'Give once'),
      h('span', { class: 'dp-tab' }, 'Monthly'),
    ]),
    h('p', { class: 'dp-amount' }, money(50)),
    h('div', { class: 'dp-chips' }, chips.map((amount, index) => h('span', { class: index === 0 ? 'dp-chip is-on' : 'dp-chip' }, money(amount)))),
    h('p', { class: 'dp-other' }, [h('span', 'Other amount'), h('span', money(50))]),
    h('p', { class: 'dp-total' }, [h('span', 'Total'), h('b', money(50))]),
    h('button', { type: 'button', disabled: true }, 'Continue'),
  ])
}

/** A starter-kit sample: the static donation preview, or a line of text. No third-party script and no iframe. */
function renderSampleEmbed(type: string, p: Record<string, unknown>, provider: string, heading: VNode | null, anchor: string | undefined, config: Record<string, unknown> = {}): VNode {
  const donationSample = type === 'DonationEmbed' && (provider === 'virtuous' || (provider === 'virtuous_raise' && raiseFormKind(config) === 'donation'))
  if (donationSample) {
    const symbol = typeof p.currency === 'string' && p.currency.trim() && !/[\s<>]/.test(p.currency) ? p.currency.trim() : '£'
    return h('section', { class: 'donate' + backgroundClass(p), id: anchor }, [
      h('div', { class: 'wrap' }, [heading, h('p', { class: 'embed-fallback' }, 'Sample form. Replace your-form before publishing.'), donatePreview(symbol)]),
    ])
  }
  const note =
    provider === 'google_maps'
      ? 'Sample map. Replace it with the organisation map.'
      : provider === 'calendly'
        ? 'Sample booking. Replace it with your own address.'
        : 'Sample form. Replace your-form before publishing.'
  return h('section', { class: 'embed' + backgroundClass(p), id: anchor }, [h('div', { class: 'wrap' }, [heading, h('p', { class: 'embed-fallback' }, note)])])
}

function raiseStringConfig(config: Record<string, unknown>): Record<string, string> {
  const checked: Record<string, string> = {}
  for (const [key, value] of Object.entries(config)) if (typeof value === 'string') checked[key] = value
  return checked
}

function raiseIsland(formId: string, organizationId: string, donation: boolean, preview: VNode | null): VNode {
  const attrs = {
    'data-embed': 'virtuous-raise',
    'data-src': VIRTUOUS_RAISE_SCRIPT,
    'data-rd': formId,
    'data-organizationid': organizationId,
  }
  if (!donation) return h('div', attrs)
  return h('div', { class: 'donate-box', ...attrs }, [
    h('p', { class: 'donate-prefill-hint', hidden: true, 'data-donate-hint': 'true' }),
    preview,
  ])
}

function renderRaiseEmbed(type: string, p: Record<string, unknown>, embed: EmbedCatalogEntry, heading: VNode | null, anchor: string | undefined, bag: Collector): VNode {
  const lead = raiseFormKind(embed.config) === 'lead'
  const resolved = resolveEmbed('virtuous_raise', raiseStringConfig(embed.config))
  if (!resolved.ok) {
    const missing = lead || type !== 'DonationEmbed' ? 'embed' : 'donate'
    return h('section', { class: missing + backgroundClass(p), id: anchor }, [
      h('div', { class: 'wrap' }, [heading, h('p', { class: 'embed-fallback' }, 'This form is not available.')]),
    ])
  }
  bag.needsEmbedJs = true
  bag.needsVirtuousRaiseEmbed = true
  bag.scriptSrcs.add(VIRTUOUS_RAISE_SCRIPT)
  const formId = resolved.view.config.formId ?? ''
  const organizationId = resolved.view.config.organizationId ?? ''
  const preview = lead ? null : donatePreview(typeof p.currency === 'string' && p.currency.trim() && !/[\s<>]/.test(p.currency) ? p.currency.trim() : donateSymbol(embed.config))
  return h('section', { class: (lead ? 'embed' : 'donate') + backgroundClass(p), id: anchor }, [
    h('div', { class: 'wrap' }, [heading, raiseIsland(formId, organizationId, !lead, preview)]),
  ])
}

function renderEmbed(type: string, p: Record<string, unknown>, site: SiteRenderContext, bag: Collector): VNode {
  const id = String(p.embed ?? '')
  const embed = site.embeds[id]
  const heading = p.heading ? h('h2', String(p.heading)) : p.title ? h('h2', String(p.title)) : null
  const anchor = typeof p.anchor === 'string' ? p.anchor : undefined
  if (!embed) {
    return h('section', { class: (type === 'DonationEmbed' ? 'donate' : 'embed') + backgroundClass(p), id: anchor }, [
      h('div', { class: 'wrap' }, [heading, h('p', { class: 'embed-fallback' }, 'This form is not available.')]),
    ])
  }
  if (embedIsSample(embed.provider, embed.config)) return renderSampleEmbed(type, p, embed.provider, heading, anchor, embed.config)
  if (embed.provider === 'virtuous') {
    bag.needsEmbedJs = true
    bag.needsVirtuousEmbed = true
    bag.scriptSrcs.add(VIRTUOUS_SCRIPT)
    const formId = String(embed.config.formId ?? '')
    return h('section', { class: 'donate' + backgroundClass(p), id: anchor }, [
      h('div', { class: 'wrap' }, [
        heading,
        h('div', { class: 'donate-box', 'data-embed': 'virtuous', 'data-src': VIRTUOUS_SCRIPT, 'data-vform': formId }, [
          h('p', { class: 'donate-prefill-hint', hidden: true, 'data-donate-hint': 'true' }),
          donatePreview(typeof p.currency === 'string' && p.currency.trim() && !/[\s<>]/.test(p.currency) ? p.currency.trim() : donateSymbol(embed.config)),
        ]),
      ]),
    ])
  }
  if (embed.provider === 'virtuous_raise') return renderRaiseEmbed(type, p, embed, heading, anchor, bag)
  const config: Record<string, string> = {}
  for (const [key, value] of Object.entries(embed.config)) if (typeof value === 'string') config[key] = value
  const resolved = resolveEmbed(embed.provider, config, site.embedPolicy ?? {})
  const src = resolved.ok ? resolved.view.src : null
  const title = resolved.ok && resolved.view.sandbox ? embed.name.trim() : embed.name || String(p.title ?? 'Embedded content')
  if (src) for (const origin of resolved.ok ? resolved.view.frameOrigins : []) bag.frameSrcs.add(origin)
  const frame =
    src && title
      ? h('iframe', {
          class: embedIsVideo(embed.provider) ? 'embed-frame embed-frame-video' : 'embed-frame',
          src,
          title,
          loading: 'lazy',
          referrerpolicy: resolved.ok ? resolved.view.referrerPolicy : 'no-referrer',
          ...(resolved.ok && resolved.view.sandbox ? { sandbox: resolved.view.sandbox } : {}),
          ...(resolved.ok && resolved.view.allow ? { allow: resolved.view.allow } : {}),
        })
      : h('p', { class: 'embed-fallback' }, 'This embed is not available.')
  return h('section', { class: 'embed' + backgroundClass(p), id: anchor }, [h('div', { class: 'wrap' }, [heading, frame])])
}

/** The header owns the menu look (one place to choose it; Spencer, 21 Nov 2026). The brand pack's old menuStyle is
 *  only used when there is no live header. */
function menuStyleOf(site: SiteRenderContext): HeaderDoc['style'] {
  return site.header?.doc.style ?? site.brand?.menuStyle ?? 'simple'
}

function headerClass(style: HeaderDoc['style'] | undefined, appearance?: HeaderDoc['appearance'], overHero = false, jsOver = false): string {
  const base =
    style === 'centred'
      ? 'site-header site-header-centred'
      : style === 'mega'
        ? 'site-header site-header-mega'
        : style === 'hamburger'
          ? 'site-header site-header-hamburger'
          : 'site-header'
  const withLook = appearance === 'dark' ? `${base} site-header-dark` : base
  const withOver = overHero ? `${withLook} site-header-over` : withLook
  return jsOver ? `${withOver} js-over` : withOver
}

/** A small heart for Donate buttons. Decorative: the button text carries the meaning. */
function heartIcon(): VNode {
  return h('svg', { class: 'ico-heart', viewBox: '0 0 24 24', width: 16, height: 16, 'aria-hidden': 'true', focusable: 'false' }, [
    h('path', { fill: 'currentColor', d: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z' }),
  ])
}

function utilityLink(site: SiteRenderContext, bag: Collector, place?: 'bar' | 'drawer', tabIndex?: string): VNode | null {
  const utility = site.header?.doc.utility
  if (!utility) return null
  const link = resolveLink(utility.target, utility.label, site, bag)
  const className = place === 'bar' ? 'util util-bar' : place === 'drawer' ? 'util util-drawer' : 'util'
  return h('a', { class: className, href: link.href, tabindex: tabIndex }, utility.label)
}

const TILE_SIZES = '(max-width: 1023px) 45vw, 28rem'
/** Displayed logo box at a 16px root: 2.5rem tall, width capped at 14rem. Attributes stop a wide file from wrapping the bar. */
const LOGO_DISPLAY_H = 40
const LOGO_MAX_W = 224

function logoBox(width?: number | null, height?: number | null): { width: number; height: number } {
  if (!width || !height || width <= 0 || height <= 0) return { width: LOGO_MAX_W, height: LOGO_DISPLAY_H }
  const scaled = Math.round((LOGO_DISPLAY_H * width) / height)
  if (scaled <= LOGO_MAX_W) return { width: scaled, height: LOGO_DISPLAY_H }
  return { width: LOGO_MAX_W, height: Math.max(1, Math.round((LOGO_MAX_W * height) / width)) }
}

function navChevron(): VNode {
  return h('svg', { class: 'nav-chev', viewBox: '0 0 24 24', width: '14', height: '14', 'aria-hidden': 'true', focusable: 'false' }, [
    h('path', { d: 'M5 9l7 7 7-7', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
  ])
}

function navArrow(): VNode {
  return h('svg', { class: 'nav-arw', viewBox: '0 0 24 24', width: '16', height: '16', 'aria-hidden': 'true', focusable: 'false' }, [
    h('path', { d: 'M9 5l7 7-7 7', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
  ])
}

function burgerSummary(): VNode {
  return h('summary', { 'aria-label': 'Menu' }, [h('span'), h('span'), h('span')])
}

/** Banner message and a second Donate, phone drawer only. Desktop keeps the banner above the bar. */
function drawerTail(site: SiteRenderContext, bag: Collector): VNode[] {
  const nodes: VNode[] = []
  const banner = site.banner
  if (banner?.doc.enabled && banner.doc.message && banner.doc.link) {
    const link = resolveLink(banner.doc.link.target, banner.doc.link.label, site, bag)
    nodes.push(h('a', { class: 'nav-report', href: link.href }, banner.doc.message))
  }
  const cta = site.header?.doc.cta
  if (cta) {
    const headerCta = resolveLink(cta.target, cta.label, site, bag)
    const label = cta.icon === 'heart' ? [heartIcon(), h('span', headerCta.label)] : headerCta.label
    nodes.push(h('a', { class: 'cta-btn nav-donate-wide', href: headerCta.href }, label))
  }
  return nodes
}

/** One small WebP for a mega tile. Missing library photos are left out on a real publish, same as other pictures. */
function tileImage(image: ImageRef, label: string, site: SiteRenderContext, bag: Collector): VNode | null {
  const entry = site.media[image.media]
  if (!entry && site.preview) {
    return h('img', {
      src: previewPlaceholder(image.media),
      alt: placementAlt(image, undefined, label),
      width: 640,
      height: 420,
      loading: 'lazy',
      decoding: 'async',
      'data-sample-photo': '',
    })
  }
  if (!entry && site.mediaComplete) return null
  if (entry?.kind === 'video' || entry?.kind === 'document' || entry?.kind === 'font') return null
  bag.media.add(image.media)
  const alt = placementAlt(image, entry, label)
  const width = entry?.width ?? 640
  const height = entry?.height ?? 420
  if (entry?.kind === 'svg' || entry?.mime === 'image/svg+xml') {
    return h('img', { src: `/media/${image.media}.svg`, alt, width, height, loading: 'lazy', decoding: 'async' })
  }
  const widths = widthsForMedia(entry)
  const srcW = widths.find((w) => w >= 640) ?? widths[widths.length - 1] ?? 640
  return h('img', {
    src: `/media/${image.media}-${srcW}.webp`,
    srcset: widths.map((w) => `/media/${image.media}-${w}.webp ${w}w`).join(', '),
    sizes: TILE_SIZES,
    alt,
    width,
    height,
    loading: 'lazy',
    decoding: 'async',
  })
}

function menuHref(target: LinkTarget | null | undefined, label: string, site: SiteRenderContext, bag: Collector): string | null {
  if (!target) return null
  return resolveLink(target, label, site, bag).href
}

function leafLink(href: string | null, label: string, cta?: string): VNode {
  if (!href) return cta ? h('span', { class: cta }, label) : h('span', label)
  return h('a', cta ? { class: cta, href } : { href }, label)
}

function groupTitle(label: string, href: string | null): VNode {
  const kids = [label, navArrow()]
  if (!href) return h('span', { class: 'nav-group-title' }, kids)
  return h('a', { class: 'nav-group-title', href }, kids)
}

type MenuEntry = MenuDoc['items'][number]

/** Fresh vnodes each call. A vnode cannot sit in both the desktop bar and the phone menu. */
function menuItems(site: SiteRenderContext, bag: Collector): VNode[] {
  const key = site.header?.doc.menuKey ?? 'main'
  const menu = site.menus[key]
  if (!menu) return []
  const style = menuStyleOf(site)
  return menu.doc.items.map((item) => renderMenuEntry(item, style, site, bag))
}

function renderMenuEntry(item: MenuEntry, style: HeaderDoc['style'], site: SiteRenderContext, bag: Collector): VNode {
  const href = menuHref(item.target, item.label, site, bag)
  const cta = item.highlight ? 'nav-cta' : undefined
  if (!item.children.length) return leafLink(href, item.label, cta)
  const kids = [item.label, navChevron()]
  const summary = cta ? h('summary', { class: cta }, kids) : h('summary', kids)
  const textLinks = item.children.map((child) => {
    const childHref = resolveLink(child.target, child.label, site, bag).href
    return h('li', [h('a', { href: childHref }, child.label)])
  })
  const tiles = style === 'mega' ? item.children.filter((child) => child.featured).slice(0, 5) : []
  if (!tiles.length) return plainDrop(style, summary, textLinks, item.label, href)
  return megaDrop(summary, textLinks, tiles, item.label, href, site, bag)
}

function plainDrop(style: HeaderDoc['style'], summary: VNode, textLinks: VNode[], label: string, href: string | null): VNode {
  if (style !== 'mega') return h('details', [summary, h('ul', textLinks)])
  return h('details', [
    summary,
    h('div', { class: 'nav-drop' }, [
      h('div', { class: 'nav-drop-in' }, [groupTitle(label, href), h('ul', { class: 'nav-mega-panel nav-mega-links' }, textLinks)]),
    ]),
  ])
}

function megaDrop(summary: VNode, textLinks: VNode[], tiles: MenuEntry['children'], label: string, href: string | null, site: SiteRenderContext, bag: Collector): VNode {
  return h('details', [
    summary,
    h('div', { class: 'nav-drop' }, [
      h('div', { class: 'nav-drop-in nav-drop-grid' }, [
        h(
          'ul',
          { class: 'nav-mega-tiles' },
          tiles.map((child, index) => {
            const childHref = resolveLink(child.target, child.label, site, bag).href
            const img = child.image ? tileImage(child.image, child.label, site, bag) : null
            const size = index < 2 ? 'tile-lg' : 'tile-sm'
            const className = img ? `tile ${size}` : `tile ${size} tile-text`
            return h('li', [h('a', { class: className, href: childHref }, img ? [img, h('span', [child.label, navArrow()])] : [h('span', [child.label, navArrow()])])])
          }),
        ),
        h('div', { class: 'nav-drop-side' }, [groupTitle(label, href), h('ul', { class: 'nav-mega-links' }, textLinks)]),
      ]),
    ]),
  ])
}

function renderNav(site: SiteRenderContext, bag: Collector): VNode | null {
  const key = site.header?.doc.menuKey ?? 'main'
  const menu = site.menus[key]
  if (!menu) return null
  bag.siteParts.add(menu.id)
  const style = menuStyleOf(site)
  const items = menuItems(site, bag)
  if (style === 'hamburger') {
    const inMenu = utilityLink(site, bag, 'drawer')
    const searchAction = headerSearchOn(site)
    const panel = [...items, ...(inMenu ? [inMenu] : []), ...(searchAction ? [searchFormNode(searchAction, 'drawer')] : []), ...drawerTail(site, bag)]
    return h('details', { class: 'nav nav-hamburger', 'aria-label': 'Site' }, [
      burgerSummary(),
      h('div', { class: 'nav-panel' }, panel),
    ])
  }
  const utility = utilityLink(site, bag)
  return h('nav', { class: style === 'mega' ? 'nav nav-mega' : 'nav', 'aria-label': 'Site' }, utility ? [...items, utility] : items)
}

/** Phone menu for simple, centred, and mega. Hamburger already returns its one details from renderNav. */
function renderMobileNav(site: SiteRenderContext, bag: Collector): VNode | null {
  if (menuStyleOf(site) === 'hamburger') return null
  const key = site.header?.doc.menuKey ?? 'main'
  const menu = site.menus[key]
  if (!menu) return null
  const style = menuStyleOf(site)
  const items = menuItems(site, bag)
  const utility = utilityLink(site, bag)
  const searchAction = headerSearchOn(site)
  const className = style === 'mega' ? 'nav nav-hamburger nav-mega' : 'nav nav-hamburger'
  const panel = [...items, ...(utility ? [utility] : []), ...(searchAction ? [searchFormNode(searchAction, 'drawer')] : []), ...drawerTail(site, bag)]
  return h('details', { class: className, 'aria-label': 'Site' }, [
    burgerSummary(),
    h('div', { class: 'nav-panel' }, panel),
  ])
}

/** The site-relative URL a logo is served from: the SVG itself, or the widest raster rendition. */
function logoSrcPath(id: string, entry: MediaCatalogEntry): string {
  if (entry.kind === 'svg' || entry.mime === 'image/svg+xml') return `/media/${id}.svg`
  const widths = widthsForMedia(entry)
  return `/media/${id}-${widths[widths.length - 1] ?? 320}.webp`
}

function logoOrName(site: SiteRenderContext, bag: Collector, opts: { dark?: boolean } = {}): VNode | string {
  const dark = !!opts.dark
  const darkId = site.brand?.logoDarkMediaId
  const lightId = site.brand?.logoMediaId
  const id = dark && darkId ? darkId : lightId
  if (!id) return site.name
  const entry = site.media[id]
  if (!entry || entry.kind === 'video' || entry.kind === 'document' || entry.kind === 'font') return site.name
  bag.media.add(id)
  if (dark && darkId && darkId !== lightId) bag.media.add(darkId)
  if (lightId && lightId !== id) bag.media.add(lightId)
  const alt = entry.alt?.trim() || site.name
  const fallback = dark && !darkId
  const className = fallback ? 'site-logo site-logo-fallback-light' : 'site-logo'
  const box = logoBox(entry.width, entry.height)
  if (entry.kind === 'svg' || entry.mime === 'image/svg+xml') {
    return h('img', {
      class: className,
      src: logoSrcPath(id, entry),
      alt,
      width: box.width,
      height: box.height,
      decoding: 'async',
    })
  }
  const widths = widthsForMedia(entry)
  return h('img', {
    class: className,
    src: logoSrcPath(id, entry),
    srcset: widths.map((w) => `/media/${id}-${w}.webp ${w}w`).join(', '),
    sizes: '(max-width: 1023px) 134px, 224px',
    alt,
    width: box.width,
    height: box.height,
    decoding: 'async',
  })
}

/** Top-level labels only. Closed dropdowns are position absolute, so the panel markup is not needed for height,
 *  and a second details/summary would be a second menu. */
function reserveNav(site: SiteRenderContext, bag: Collector): VNode | null {
  if (menuStyleOf(site) === 'hamburger') return null
  const key = site.header?.doc.menuKey ?? 'main'
  const menu = site.menus[key]
  if (!menu) return null
  const style = menuStyleOf(site)
  const items = menu.doc.items.map((item) => reserveItem(item, site, bag))
  const utility = utilityLink(site, bag, undefined, '-1')
  return h('nav', { class: style === 'mega' ? 'nav nav-mega' : 'nav' }, utility ? [...items, utility] : items)
}

function reserveItem(item: MenuEntry, site: SiteRenderContext, bag: Collector): VNode {
  const href = menuHref(item.target, item.label, site, bag)
  if (!href) return item.highlight ? h('span', { class: 'nav-cta', tabindex: '-1' }, item.label) : h('span', { tabindex: '-1' }, item.label)
  if (item.highlight) return h('a', { class: 'nav-cta', href, tabindex: '-1' }, item.label)
  return h('a', { href, tabindex: '-1' }, item.label)
}

/** Inert copy of the closed bar. The phone panel is omitted. A span stands in for the Menu button, because that
 *  button is in the row on a phone and is the whole menu for a hamburger header. */
function reserveBar(site: SiteRenderContext, bag: Collector): VNode {
  const style = menuStyleOf(site)
  const hamburger = style === 'hamburger'
  const menuKey = site.header?.doc.menuKey ?? 'main'
  const hasMenu = !!site.menus[menuKey]
  const cta = site.header?.doc.cta
  const headerCta = cta ? resolveLink(cta.target, cta.label, site, bag) : null
  const ctaNode = headerCta
    ? h('a', { class: 'cta-btn', href: headerCta.href, tabindex: '-1' }, cta?.icon === 'heart' ? [heartIcon(), h('span', headerCta.label)] : headerCta.label)
    : null
  const standIn = hasMenu ? h('span', { class: 'reserve-menu' }, [h('span'), h('span'), h('span')]) : null
  const searchAction = headerSearchOn(site)
  const barUtility = hamburger && hasMenu ? utilityLink(site, bag, 'bar', '-1') : null
  return h(
    'div',
    {
      class: `hero-reserve ${headerClass(style, site.header?.doc.appearance, true, true)}`,
      'aria-hidden': 'true',
      inert: true,
    },
    [
      h('div', { class: 'site-header-inner' }, [
        h('a', { class: 'site-title', href: '/', tabindex: '-1' }, logoOrName(site, bag, { dark: site.header?.doc.appearance === 'dark' })),
        hamburger ? standIn : reserveNav(site, bag),
        ...(searchAction ? [searchFormNode(searchAction, 'reserve')] : []),
        barUtility,
        ctaNode,
        hamburger ? null : standIn,
      ]),
    ],
  )
}

function leadingOverHero(doc: PageDoc, overHero: boolean): boolean {
  if (!overHero) return false
  const block = doc.blocks[0]
  if (!block) return false
  if (block.type === 'VideoHero') return true
  if (block.type !== 'Hero') return false
  // Split and text are not photos. A see-through bar would sit on the type, so the header stays solid.
  return heroComposition(block.props as Record<string, unknown>) === 'cover'
}

function faviconTags(site: SiteRenderContext): string {
  const id = site.brand?.logoMediaId
  if (!id || !site.media[id]) return ''
  return `<link rel="icon" href="/favicon.png" type="image/png">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  `
}

/** The brand logo as an absolute URL for structured data. None without a site origin, the same as the page `url`. */
function brandLogoUrl(site: SiteRenderContext, bag: Collector): string | null {
  const origin = site.origin?.trim()
  const id = site.brand?.logoMediaId
  if (!origin || !id) return null
  const entry = site.media[id]
  if (!entry || entry.kind === 'video' || entry.kind === 'document' || entry.kind === 'font') return null
  bag.media.add(id)
  return publicUrl(origin, logoSrcPath(id, entry))
}

function organizationJsonLd(site: SiteRenderContext, bag: Collector): string {
  const name = (site.name ?? '').trim()
  const origin = site.origin?.trim() || null
  const url = origin ? publicUrl(origin, '/') : ''
  const logo = brandLogoUrl(site, bag) ?? ''
  if (!name && !url && !logo) return ''
  const data: Record<string, string> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
  }
  if (name) data.name = name
  if (url) data.url = url
  if (logo) data.logo = logo
  const json = JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
  return `<script type="application/ld+json">${json}</script>`
}

/** A chrome plugin only when it is loaded for this site and it fills the slot the part asked for. */
function pluginChromeRuntime(site: SiteRenderContext, pluginId: string | null | undefined, slot: 'header' | 'footer'): PluginChromeRuntime | undefined {
  if (!pluginId) return undefined
  const runtime = site.pluginChrome ? site.pluginChrome[pluginId] : getPluginChromeRuntime(pluginId)
  if (!runtime || runtime.slot !== slot) return undefined
  return runtime
}

function activeChrome(site: SiteRenderContext): PluginChromeRuntime[] {
  const header = pluginChromeRuntime(site, site.header?.doc.pluginId, 'header')
  const footer = pluginChromeRuntime(site, site.footer?.doc.pluginId, 'footer')
  const out: PluginChromeRuntime[] = []
  if (header) out.push(header)
  if (footer && footer.pluginId !== header?.pluginId) out.push(footer)
  return out
}

function addChromeOrigins(runtime: PluginChromeRuntime, site: SiteRenderContext, bag: Collector): void {
  for (const origin of runtime.csp.img) bag.imgSrcs.add(origin)
  for (const origin of runtime.csp.font) bag.fontSrcs.add(origin)
  for (const origin of runtime.csp.frame) bag.frameSrcs.add(origin)
  for (const origin of runtime.csp.connect) bag.connectSrcs.add(origin)
  if (!site.preview) for (const origin of runtime.csp.script) bag.scriptSrcs.add(origin)
}

function logoImage(site: SiteRenderContext, id: string | null | undefined): ImageRef | null {
  if (!id) return null
  const entry = site.media[id]
  if (!entry || entry.kind === 'video' || entry.kind === 'document' || entry.kind === 'font') return null
  const alt = entry.alt?.trim() || site.name
  return alt ? { media: id, alt } : { media: id }
}

interface ChromeMenuChild {
  id: string
  label: string
  href: string
  active: boolean
  featured: boolean
  image: ImageRef | null
}

interface ChromeMenuItem {
  id: string
  label: string
  href: string
  hasHref: boolean
  highlight: boolean
  active: boolean
  hasChildren: boolean
  children: ChromeMenuChild[]
}

function chromeMenuItems(menu: { id: string; doc: MenuDoc } | undefined, site: SiteRenderContext, bag: Collector): ChromeMenuItem[] {
  if (!menu) return []
  bag.siteParts.add(menu.id)
  return menu.doc.items.map((item) => {
    const href = item.target ? resolveLink(item.target, item.label, site, bag).href : ''
    const children = (item.children ?? []).map((child) => {
      const childHref = resolveLink(child.target, child.label, site, bag).href
      return {
        id: child.id,
        label: child.label,
        href: childHref,
        active: childHref === bag.pagePath,
        featured: child.featured === true,
        image: child.image ?? null,
      }
    })
    return {
      id: item.id,
      label: item.label,
      href,
      hasHref: href.length > 0,
      highlight: item.highlight === true,
      active: href === bag.pagePath || children.some((child) => child.active),
      hasChildren: children.length > 0,
      children,
    }
  })
}

function siteTagline(site: SiteRenderContext): string {
  const tagline = site.footer?.doc.tagline
  if (!tagline) return ''
  return tagline.accent ? `${tagline.lead} ${tagline.accent}` : tagline.lead
}

function chromeSite(site: SiteRenderContext): Record<string, unknown> {
  const logo = logoImage(site, site.brand?.logoMediaId)
  const darkLogo = logoImage(site, site.brand?.logoDarkMediaId)
  return {
    name: site.name,
    tagline: siteTagline(site),
    homeUrl: '/',
    origin: site.origin ?? '',
    logo,
    darkLogo,
    hasLogo: !!(logo || darkLogo),
  }
}

function chromePage(doc: PageDoc, bag: Collector): Record<string, unknown> {
  return { path: bag.pagePath, title: doc.seo.title?.trim() || doc.title, isHome: bag.pagePath === '/' }
}

function chromeMenus(site: SiteRenderContext, bag: Collector, header: HeaderDoc | undefined, footer: FooterDoc | undefined) {
  const menu = (key: string | null | undefined) => (key ? chromeMenuItems(site.menus[key], site, bag) : [])
  return {
    primary: chromeMenuItems(site.menus[header?.menuKey ?? 'main'], site, bag),
    utility: menu(header?.utilityMenuKey),
    links: menu(footer?.linksMenuKey),
    legal: menu(footer?.legalMenuKey),
    extra: (footer?.extraMenus ?? []).map((entry) => ({
      key: entry.key,
      title: entry.title ?? '',
      items: chromeMenuItems(site.menus[entry.key], site, bag),
    })),
  }
}

function chromeAction(link: { label: string; href: string } | null, icon: string | undefined) {
  if (!link) return null
  return { label: link.label, href: link.href, icon: icon ?? '' }
}

function chromeHeaderFields(site: SiteRenderContext, bag: Collector, header: HeaderDoc | undefined, overHero: boolean) {
  const cta = header?.cta ? resolveLink(header.cta.target, header.cta.label, site, bag) : null
  const utility = header?.utility ? resolveLink(header.utility.target, header.utility.label, site, bag) : null
  return {
    style: header?.style ?? 'simple',
    appearance: header?.appearance ?? 'light',
    overHero,
    search: headerSearchOn(site) !== null,
    menuKey: header?.menuKey ?? 'main',
    utilityMenuKey: header?.utilityMenuKey ?? '',
    cta: chromeAction(cta, header?.cta?.icon),
    utility: chromeAction(utility, header?.utility?.icon),
  }
}

function blank(value: string | null | undefined): string {
  return value ?? ''
}

function chromeContact(footer: FooterDoc | undefined) {
  return {
    email: blank(footer?.contact?.email),
    phone: blank(footer?.contact?.phone),
    address: blank(footer?.contact?.address),
  }
}

function chromeSocial(footer: FooterDoc | undefined) {
  return (footer?.social ?? []).map((item) => ({
    network: item.network,
    url: item.url,
    label: SOCIAL_LABELS[item.network] ?? item.network,
  }))
}

function chromeFooterFields(footer: FooterDoc | undefined) {
  return {
    appearance: footer?.appearance ?? 'light',
    layout: footer?.layout ?? 'simple',
    charityNumber: blank(footer?.charityNumber),
    contactTitle: blank(footer?.contactTitle),
    linksTitle: blank(footer?.linksTitle),
    legalText: blank(footer?.legalText),
    tagline: footer?.tagline ?? null,
    contact: chromeContact(footer),
    social: chromeSocial(footer),
    text: footer?.text ?? null,
  }
}

/** Values a chrome template may read. Paths match chromeContextFields. */
function buildChromeContext(doc: PageDoc, site: SiteRenderContext, bag: Collector, runtime: PluginChromeRuntime): Record<string, unknown> {
  const header = site.header?.doc
  const footer = site.footer?.doc
  const context: Record<string, unknown> = {
    site: chromeSite(site),
    page: chromePage(doc, bag),
    menus: chromeMenus(site, bag, header, footer),
    settings: runtime.settings,
  }
  if (runtime.slot === 'header') context.header = chromeHeaderFields(site, bag, header, !!header?.overHero || runtime.overHero)
  else context.footer = chromeFooterFields(footer)
  return context
}

function stampChrome(vnode: VNode, pluginId: string): VNode {
  if (typeof vnode.type === 'string') return cloneVNode(vnode, { 'data-chrome-plugin': pluginId })
  return h('div', { 'data-chrome-plugin': pluginId }, [vnode])
}

function renderChromePart(runtime: PluginChromeRuntime, doc: PageDoc, site: SiteRenderContext, bag: Collector): VNode {
  addChromeOrigins(runtime, site, bag)
  const drawn = runtime.render(
    {
      props: buildChromeContext(doc, site, bag, runtime),
      computed: {},
      settings: runtime.settings,
      sectionId: `chrome-${runtime.slot}`,
      blockSlug: `sbc-${runtime.pluginId}`,
    },
    pluginHooks(site, bag),
  )
  const part = runtime.slot === 'header' ? 'SiteHeader' : 'SiteFooter'
  return withPartGlass(part, site, bag, stampChrome(drawn, runtime.pluginId)) ?? stampChrome(drawn, runtime.pluginId)
}

function renderShell(doc: PageDoc, site: SiteRenderContext, bag: Collector): VNode {
  const banner = site.banner
  if (banner) {
    bag.siteParts.add(banner.id)
  }
  const showBanner = banner && banner.doc.enabled && banner.doc.message
  const header = site.header
  if (header) bag.siteParts.add(header.id)
  const footer = site.footer
  if (footer) bag.siteParts.add(footer.id)

  const activeHeaderChrome = pluginChromeRuntime(site, header?.doc.pluginId, 'header')
  const activeFooterChrome = pluginChromeRuntime(site, footer?.doc.pluginId, 'footer')
  const bannerLink = showBanner && banner.doc.link ? resolveLink(banner.doc.link.target, banner.doc.link.label, site, bag) : null
  const headerCta = header?.doc.cta ? resolveLink(header.doc.cta.target, header.doc.cta.label, site, bag) : null
  const overHero = !!header?.doc.overHero || !!activeHeaderChrome?.overHero
  if (overHero) bag.needsHeaderJs = true
  const seeThrough = leadingOverHero(doc, overHero)
  const reserveForFirst = !activeHeaderChrome && seeThrough && doc.blocks[0] && !heroCarouselActive(doc.blocks[0]) ? reserveBar(site, bag) : null
  let firstHero = true
  const menuKey = site.header?.doc.menuKey ?? 'main'
  // Two copies, one hidden by UTILITY_CSS: the drawer below 1024, the bar from 1024 up.
  const barUtility = menuStyleOf(site) === 'hamburger' && site.menus[menuKey] ? utilityLink(site, bag, 'bar') : null
  const mobileNav = renderMobileNav(site, bag)
  const searchAction = headerSearchOn(site)

  const headerNode = activeHeaderChrome
    ? renderChromePart(activeHeaderChrome, doc, site, bag)
    : withPartGlass('SiteHeader', site, bag, h('header', { class: headerClass(menuStyleOf(site), site.header?.doc.appearance, overHero, seeThrough) }, [
        h('div', { class: 'site-header-inner' }, [
          h('a', { class: 'site-title', href: '/' }, logoOrName(site, bag, { dark: site.header?.doc.appearance === 'dark' })),
          renderNav(site, bag),
          ...(searchAction ? [searchFormNode(searchAction, 'bar')] : []),
          ...(barUtility ? [barUtility] : []),
          headerCta
            ? h('a', { class: 'cta-btn', href: headerCta.href }, header?.doc.cta?.icon === 'heart' ? [heartIcon(), h('span', headerCta.label)] : headerCta.label)
            : null,
          ...(mobileNav ? [mobileNav] : []),
        ]),
      ]))
  const mainNode = h(
    'main',
    { id: 'main' },
    doc.blocks.map((block, index) => {
      const eager = firstHero && (block.type === 'Hero' || block.type === 'VideoHero')
      if (block.type === 'Hero' || block.type === 'VideoHero') firstHero = false
      const reserve = index === 0 ? reserveForFirst : null
      const drawn = () => renderBlock(block as StoredBlock, site, bag, eager, reserve)
      const vnode = site.preview ? previewBlock(block as StoredBlock, () => drawn() ?? missingPluginNote()) : drawn()
      if (!vnode) return null
      return withSectionCss(block as StoredBlock, withTypeCss(block as StoredBlock, site, withGlass(block as StoredBlock, site, bag, vnode)))
    }),
  )
  const framed = seeThrough ? h('div', { class: 'over-frame' }, [headerNode, mainNode]) : [headerNode, mainNode]

  return h('div', [
    h('a', { class: 'skip', href: '#main' }, 'Skip to content'),
    showBanner
      ? h('div', { class: `banner banner-${banner.doc.tone}`, role: banner.doc.tone === 'urgent' ? 'alert' : 'status' }, [
          banner.doc.message,
          bannerLink ? [' ', h('a', { href: bannerLink.href }, bannerLink.label)] : null,
        ])
      : null,
    ...(Array.isArray(framed) ? framed : [framed]),
    activeFooterChrome ? renderChromePart(activeFooterChrome, doc, site, bag) : withPartGlass('SiteFooter', site, bag, renderFooter(site, bag, footer)),
  ])
}

const SOCIAL_LABELS: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', x: 'X', linkedin: 'LinkedIn', youtube: 'YouTube', tiktok: 'TikTok', bluesky: 'Bluesky', threads: 'Threads' }

/** Simple line icons drawn for this theme. Decorative: the link carries an aria-label. */
function socialIcon(network: string): VNode {
  const stroke = { fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
  const children: VNode[] =
    network === 'facebook'
      ? [h('path', { ...stroke, d: 'M14 8h2V5h-2.2C11.6 5 10.5 6.3 10.5 8.2V10H8.5v3h2v7h3v-7H16l.5-3h-3V8.6c0-.4.2-.6.5-.6z' })]
      : network === 'instagram'
        ? [h('rect', { ...stroke, x: 4, y: 4, width: 16, height: 16, rx: 4.5 }), h('circle', { ...stroke, cx: 12, cy: 12, r: 3.5 }), h('circle', { cx: 16.8, cy: 7.2, r: 1, fill: 'currentColor' })]
        : network === 'youtube'
          ? [h('rect', { ...stroke, x: 3, y: 6, width: 18, height: 12, rx: 3.5 }), h('path', { d: 'M10.5 9.5v5l4-2.5z', fill: 'currentColor' })]
          : network === 'x'
            ? [h('path', { ...stroke, d: 'M5 5l14 14M19 5L5 19' })]
            : network === 'linkedin'
              ? [h('path', { ...stroke, d: 'M6.5 10v7M6.5 6.5v.01M10.5 17v-7M10.5 13c0-2 1.4-3 3-3s3 1 3 3v4' })]
              : [h('circle', { ...stroke, cx: 12, cy: 12, r: 8 })]
  return h('svg', { class: 'ico-social', viewBox: '0 0 24 24', width: 18, height: 18, 'aria-hidden': 'true', focusable: 'false' }, children)
}

function footerItemLink(item: MenuEntry, site: SiteRenderContext, bag: Collector, arrow: boolean): VNode {
  if (!item.target) return h('span', item.label)
  const href = resolveLink(item.target, item.label, site, bag).href
  return h('a', { href }, arrow ? [item.label, arrowIcon()] : item.label)
}

function arrowIcon(): VNode {
  return h('svg', { class: 'ico-arrow', viewBox: '0 0 24 24', width: 14, height: 14, 'aria-hidden': 'true', focusable: 'false' }, [
    h('path', { d: 'M9 5l7 7-7 7', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
  ])
}

/** The richer footer: brand and tagline, a contact column, a links column with social icons, and a base line. */
function renderFooterColumns(site: SiteRenderContext, bag: Collector, doc: FooterDoc): VNode {
  const links = doc.linksMenuKey ? site.menus[doc.linksMenuKey] : null
  if (links) bag.siteParts.add(links.id)
  const legal = doc.legalMenuKey ? site.menus[doc.legalMenuKey] : null
  if (legal) bag.siteParts.add(legal.id)
  const contact = doc.contact
  const hasContact = !!(contact.email || contact.phone)
  return h('footer', { class: doc.appearance === 'dark' ? 'site-footer site-footer-cols site-footer-dark' : 'site-footer site-footer-cols' }, [
    h('div', { class: 'ft-wrap' }, [
      h('div', { class: 'ft-grid' }, [
        h('div', { class: 'ft-brand' }, [
          h('a', { class: 'ft-logo', href: '/' }, logoOrName(site, bag)),
          doc.tagline ? h('p', { class: 'ft-tag' }, [doc.tagline.lead, doc.tagline.accent ? [' ', h('em', doc.tagline.accent)] : null]) : null,
          doc.text ? h('div', { class: 'ft-about prose' }, renderRichText(doc.text, bag)) : null,
        ]),
        hasContact
          ? h('div', { class: 'ft-col' }, [
              h('h3', doc.contactTitle ?? 'Get in touch'),
              h('address', [
                contact.email ? h('div', [h('a', { href: `mailto:${contact.email}` }, contact.email)]) : null,
                contact.phone ? h('div', [h('a', { href: `tel:${contact.phone.replace(/ /g, '')}` }, contact.phone)]) : null,
              ]),
            ])
          : null,
        h('div', { class: 'ft-col' }, [
          links ? h('h3', doc.linksTitle ?? 'Find out more') : null,
          links
            ? h(
                'nav',
                { class: 'ft-links', 'aria-label': doc.linksTitle ?? 'Footer' },
                links.doc.items.map((item) => footerItemLink(item, site, bag, true)),
              )
            : null,
          doc.social.length
            ? h(
                'div',
                { class: 'footer-social ft-social' },
                doc.social.map((x) => h('a', { href: resolvedHref(x.url, bag), rel: 'me noopener', 'aria-label': SOCIAL_LABELS[x.network] ?? x.network }, [socialIcon(x.network)])),
              )
            : null,
        ]),
      ]),
      h('div', { class: 'ft-base' }, [
        contact.address ? h('p', contact.address) : h('p'),
        h('div', { class: 'ft-legal' }, [
          doc.legalText || doc.charityNumber || !legal
            ? h('p', [
                doc.legalText ?? null,
                doc.charityNumber ? `${doc.legalText ? ' ' : ''}Charity number ${doc.charityNumber}.` : null,
              ])
            : null,
          legal
            ? h(
                'nav',
                { 'aria-label': 'Legal' },
                legal.doc.items.map((item) => footerItemLink(item, site, bag, false)),
              )
            : null,
        ]),
      ]),
    ]),
  ])
}

function renderFooter(site: SiteRenderContext, bag: Collector, footer: SiteRenderContext['footer']): VNode {
  const doc = footer?.doc
  if (doc && doc.layout === 'columns') return renderFooterColumns(site, bag, doc)
  const legal = doc?.legalMenuKey ? site.menus[doc.legalMenuKey] : null
  if (legal) bag.siteParts.add(legal.id)
  return h('footer', { class: site.footer?.doc.appearance === 'dark' ? 'site-footer site-footer-dark' : 'site-footer' }, [
    h('div', { class: 'site-footer-inner' }, [
      doc?.text ? h('div', { class: 'prose' }, renderRichText(doc.text, bag)) : null,
      doc?.contact && (doc.contact.email || doc.contact.phone || doc.contact.address)
        ? h('address', [
            doc.contact.email ? h('div', [h('a', { href: `mailto:${doc.contact.email}` }, doc.contact.email)]) : null,
            doc.contact.phone ? h('div', [h('a', { href: `tel:${doc.contact.phone.replace(/ /g, '')}` }, doc.contact.phone)]) : null,
            doc.contact.address ? h('div', doc.contact.address) : null,
          ])
        : null,
      doc?.social.length
        ? h(
            'div',
            { class: 'footer-social' },
            doc.social.map((s) => {
              return h('a', { href: resolvedHref(s.url, bag), rel: 'me noopener' }, s.network)
            }),
          )
        : null,
      legal
        ? h(
            'nav',
            { 'aria-label': 'Legal' },
            legal.doc.items.map((item) => footerItemLink(item, site, bag, false)),
          )
        : null,
      doc?.charityNumber ? h('p', `Charity number ${doc.charityNumber}`) : null,
    ]),
  ])
}

function collectCustomHtml(html: string, bag: Collector) {
  const found = customHtmlSources(html)
  for (const o of found.scripts) bag.scriptSrcs.add(o)
  for (const o of found.frames) bag.frameSrcs.add(o)
  for (const o of found.images) bag.imgSrcs.add(o)
  for (const o of [...found.styles, ...found.styleHashes]) bag.styleSrcs.add(o)
  for (const hash of found.scriptHashes) bag.scriptHashes.add(hash)
}

export function buildCsp(bag: Collector, tracking: SiteSettings['tracking'], css: string = THEME_CSS): string {
  const scripts = new Set<string>(["'self'", ...bag.scriptHashes])
  const styles = new Set<string>(["'self'", styleHash(css), ...bag.styleSrcs])
  const frames = new Set<string>(bag.frameSrcs)
  const connect = new Set<string>(["'self'", ...bag.connectSrcs])
  const images = new Set<string>(["'self'", 'data:', ...bag.imgSrcs])
  const fonts = new Set<string>(bag.fontSrcs)
  if (bag.needsVirtuousEmbed) {
    for (const origin of VIRTUOUS_SCRIPT_ORIGINS) scripts.add(origin)
    for (const origin of VIRTUOUS_STYLE_ORIGINS) styles.add(origin)
    for (const origin of VIRTUOUS_CONNECT_ORIGINS) connect.add(origin)
    for (const origin of VIRTUOUS_FRAME_ORIGINS) frames.add(origin)
    for (const origin of VIRTUOUS_FONT_ORIGINS) fonts.add(origin)
  }
  if (bag.needsVirtuousRaiseEmbed) {
    // Raise injects style tags whose content varies per form. A hash would disable 'unsafe-inline'.
    styles.delete(styleHash(css))
    styles.add("'unsafe-inline'")
    for (const origin of VIRTUOUS_RAISE_SCRIPT_ORIGINS) scripts.add(origin)
    for (const origin of VIRTUOUS_RAISE_STYLE_ORIGINS) styles.add(origin)
    for (const origin of VIRTUOUS_RAISE_CONNECT_ORIGINS) connect.add(origin)
    for (const origin of VIRTUOUS_RAISE_FRAME_ORIGINS) frames.add(origin)
    for (const origin of VIRTUOUS_RAISE_FONT_ORIGINS) fonts.add(origin)
    for (const origin of VIRTUOUS_RAISE_IMG_ORIGINS) images.add(origin)
  }
  for (const src of bag.scriptSrcs) {
    try {
      const u = new URL(src)
      const origin = `${u.protocol}//${u.host}`
      scripts.add(origin)
      connect.add(origin)
    } catch {
      /* ignore */
    }
  }
  if (tracking.gtm || tracking.ga4) {
    scripts.add('https://www.googletagmanager.com')
    connect.add('https://www.googletagmanager.com')
    connect.add('https://www.google-analytics.com')
  }
  if (tracking.ga4) scripts.add('https://www.google-analytics.com')
  if (tracking.plausible) {
    scripts.add('https://plausible.io')
    connect.add('https://plausible.io')
  }
  if (tracking.cookiebot) {
    scripts.add('https://consent.cookiebot.com')
    frames.add('https://consent.cookiebot.com')
  }
  // Cloudflare Web Analytics: script from static.cloudflareinsights.com; beacon to cloudflareinsights.com (manual) or 'self' /cdn-cgi/rum (auto-inject). 'self' is already in connect-src.
  if (tracking.cloudflareWebAnalytics) {
    scripts.add('https://static.cloudflareinsights.com')
    connect.add('https://cloudflareinsights.com')
  }
  for (const extra of tracking.scripts ?? []) {
    const hosts = trackingScriptHosts(extra)
    for (const origin of hosts.scriptSrc) scripts.add(origin)
    for (const origin of hosts.connectSrc) connect.add(origin)
    for (const origin of hosts.imgSrc) images.add(origin)
  }
  const parts = [
    `default-src 'self'`,
    `script-src ${[...scripts].join(' ')}`,
    `style-src ${[...styles].join(' ')}`,
    `img-src ${[...images].join(' ')}`,
    fonts.size ? `font-src 'self' ${[...fonts].join(' ')}` : `font-src 'self'`,
    `connect-src ${[...connect].join(' ')}`,
    `frame-src ${frames.size ? [...frames].join(' ') : "'none'"}`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `object-src 'none'`,
  ]
  return parts.join('; ') + ';'
}

/** Browsers ignore frame-ancestors in a meta CSP and log a warning. Use this form for the HTTP header and for csp.map. */
export function cspWithFrameAncestors(csp: string): string {
  if (/(?:^|;)\s*frame-ancestors\b/i.test(csp)) return csp
  return csp.replace(/;?\s*$/, '') + "; frame-ancestors 'none';"
}

function trackingNeedsScript(tracking: SiteSettings['tracking']): boolean {
  return !!(tracking.ga4 || tracking.gtm || tracking.plausible || tracking.cookiebot || tracking.scripts?.length)
}

export const CONSENT_STORAGE_KEY = 'skewstone-consent'
const CONSENT_DEFAULT_TEXT = 'We would like to use analytics cookies to see how this site is used. Is that OK?'

/** Statements for analytics.js. They run inside that file's function, which binds `w` and `d`. */
function presetBoot(script: Extract<TrackingScript, { preset: string }>): string {
  if (script.preset === 'matomo') {
    const origin = new URL(script.baseUrl).origin
    return `(function(){var _paq=w._paq=w._paq||[];_paq.push(["setTrackerUrl",${JSON.stringify(`${origin}/matomo.php`)}]);_paq.push(["setSiteId",${JSON.stringify(script.siteId)}]);_paq.push(["trackPageView"]);_paq.push(["enableLinkTracking"]);var g=d.createElement("script");g.async=true;g.src=${JSON.stringify(`${origin}/matomo.js`)};d.head.appendChild(g);})();`
  }
  if (script.preset === 'umami') {
    const origin = new URL(script.baseUrl).origin
    return `var u=d.createElement("script");u.defer=true;u.setAttribute("data-website-id",${JSON.stringify(script.websiteId)});u.src=${JSON.stringify(`${origin}/script.js`)};d.head.appendChild(u);`
  }
  return `var f=d.createElement("script");f.defer=true;f.setAttribute("data-site",${JSON.stringify(script.siteId)});f.src=${JSON.stringify(`${FATHOM_SCRIPT_ORIGIN}/script.js`)};d.head.appendChild(f);`
}

/**
 * The public analytics.js. Google Consent Mode v2 defaults to denied before any Google tag (ADR 0011).
 * With the built-in banner, Google tags wait for Accept unless tagsBeforeConsent is on. The choice is kept in localStorage.
 */
export function renderAnalyticsJs(tracking: SiteSettings['tracking']): string | null {
  if (!trackingNeedsScript(tracking)) return null
  const google = trackingUsesGoogle(tracking)
  const extras = tracking.scripts ?? []
  const gated = extras.filter((script) => ('preset' in script ? script.preset === 'matomo' : script.consent !== 'necessary'))
  const needsConsent = trackingNeedsConsent(tracking)
  const consentOn = needsConsent && (tracking.consent ?? 'banner') === 'banner'
  const banner = builtInConsentBanner(tracking)
  const lines: string[] = ['(function(){', 'var w=window,d=document;w.dataLayer=w.dataLayer||[];function gtag(){w.dataLayer.push(arguments);}w.gtag=w.gtag||gtag;']
  if (consentOn) {
    lines.push(
      'var DENIED={ad_storage:"denied",ad_user_data:"denied",ad_personalization:"denied",analytics_storage:"denied"};',
      'var GRANTED={ad_storage:"granted",ad_user_data:"granted",ad_personalization:"granted",analytics_storage:"granted"};',
      'gtag("consent","default",Object.assign({wait_for_update:500},DENIED));',
    )
  }
  const tags: string[] = []
  if (tracking.gtm) {
    tags.push(
      `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({"gtm.start":Date.now(),event:"gtm.js"});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!="dataLayer"?"&l="+l:"";j.async=true;j.src="https://www.googletagmanager.com/gtm.js?id="+i+dl;f.parentNode.insertBefore(j,f);})(window,document,"script","dataLayer",${JSON.stringify(tracking.gtm)});`,
    )
  } else if (tracking.ga4) {
    tags.push(
      `var g=d.createElement("script");g.async=true;g.src="https://www.googletagmanager.com/gtag/js?id="+${JSON.stringify(tracking.ga4)};d.head.appendChild(g);gtag("js",new Date());gtag("config",${JSON.stringify(tracking.ga4)});`,
    )
  }
  const addScript = (src: string) => `(function(){var x=d.createElement("script");x.async=true;x.src=${JSON.stringify(src)};d.head.appendChild(x);})();`
  const boot = (script: TrackingScript) => ('preset' in script ? presetBoot(script) : addScript(script.src))
  if (needsConsent) {
    lines.push(`var googleLoaded=false;function loadGoogle(){if(googleLoaded)return;googleLoaded=true;${tags.join('')}}`)
    lines.push(`var tagsLoaded=false;function loadTags(){if(tagsLoaded)return;tagsLoaded=true;loadGoogle();${gated.map((script) => boot(script)).join('')}}`)
  }
  for (const extra of extras) if ('src' in extra && extra.consent === 'necessary') lines.push(addScript(extra.src))
  if (tracking.cookiebot) {
    lines.push(
      `var s=d.createElement("script");s.id="Cookiebot";s.src="https://consent.cookiebot.com/uc.js";s.setAttribute("data-cbid",${JSON.stringify(tracking.cookiebot)});s.async=true;d.head.appendChild(s);`,
    )
  }
  if (needsConsent && !consentOn) lines.push('loadTags();')
  else if (google && tracking.tagsBeforeConsent) lines.push('loadGoogle();')
  if (consentOn && tracking.cookiebot) {
    // Cookiebot is the banner. Its own Consent Mode update covers granted state; this loads the tags when statistics are accepted.
    lines.push('function cb(){var c=w.Cookiebot&&w.Cookiebot.consent;if(c&&c.statistics){gtag("consent","update",GRANTED);loadTags();}}w.addEventListener("CookiebotOnConsentReady",cb);w.addEventListener("CookiebotOnAccept",cb);')
  }
  if (banner) {
    lines.push(
      `var K=${JSON.stringify(CONSENT_STORAGE_KEY)},TEXT=${JSON.stringify(tracking.bannerText?.trim() || CONSENT_DEFAULT_TEXT)},box=null;`,
      'function get(){try{return localStorage.getItem(K)}catch(e){return null}}',
      'function apply(v){if(v==="granted"){gtag("consent","update",GRANTED);loadTags();}else{gtag("consent","update",DENIED);}}',
      'function hide(){if(box)box.hidden=true;}',
      'function btn(label,v){var b=d.createElement("button");b.type="button";b.textContent=label;b.setAttribute("data-consent",v);b.addEventListener("click",function(){set(v);});return b;}',
      'function show(){if(!box){box=d.createElement("div");box.className="sk-consent";box.setAttribute("role","dialog");box.setAttribute("aria-label","Cookie consent");var p=d.createElement("p");p.textContent=TEXT;var r=d.createElement("div");r.className="sk-consent-actions";r.appendChild(btn("Reject","denied"));r.appendChild(btn("Accept","granted"));box.appendChild(p);box.appendChild(r);d.body.appendChild(box);}box.hidden=false;}',
      'function set(v){try{localStorage.setItem(K,v)}catch(e){}apply(v);hide();}',
      'w.skewstoneConsent={get:get,set:set,open:show};',
      'var saved=get();if(saved==="granted"||saved==="denied")apply(saved);else show();',
      'var f=d.querySelector("footer");if(f){var l=d.createElement("button");l.type="button";l.className="sk-consent-link";l.textContent="Cookie settings";l.addEventListener("click",show);var lp=d.createElement("p");lp.className="sk-consent-footer";lp.appendChild(l);f.appendChild(lp);}',
    )
  }
  if (tracking.plausible) {
    lines.push(
      `var p=d.createElement("script");p.defer=true;p.setAttribute("data-domain",${JSON.stringify(tracking.plausible)});p.src="https://plausible.io/js/script.js";d.head.appendChild(p);`,
    )
  }
  for (const script of extras) if ('preset' in script && script.preset !== 'matomo') lines.push(presetBoot(script))
  lines.push('})();')
  return lines.join('\n') + '\n'
}

/** Styles for the built-in consent banner. Only added to a page when the banner is on, so other pages stay byte-identical. */
export const CONSENT_CSS =
  '.sk-consent{position:fixed;left:1rem;right:1rem;bottom:1rem;z-index:1000;max-width:34rem;margin:0 auto;padding:1rem 1.25rem;background:#fff;color:#111;border:1px solid #d4d4d8;border-radius:.75rem;box-shadow:0 8px 30px rgba(0,0,0,.18);font:inherit;line-height:1.5}' +
  '.sk-consent[hidden]{display:none}.sk-consent p{margin:0 0 .75rem}.sk-consent-actions{display:flex;gap:.5rem;justify-content:flex-end;flex-wrap:wrap}' +
  '.sk-consent button{font:inherit;padding:.5rem 1rem;border-radius:.5rem;border:1px solid #111;background:#fff;color:#111;cursor:pointer}.sk-consent button[data-consent=granted]{background:#111;color:#fff}' +
  '.sk-consent button:focus-visible,.sk-consent-link:focus-visible{outline:3px solid #2563eb;outline-offset:2px}' +
  '.sk-consent-footer{margin:.5rem 0 0;text-align:center}.sk-consent-link{font:inherit;font-size:.875rem;background:none;border:0;padding:0;color:inherit;text-decoration:underline;cursor:pointer}'

function headerWantsOverHero(site: SiteRenderContext): boolean {
  const plugin = pluginChromeRuntime(site, site.header?.doc.pluginId, 'header')
  return !!site.header?.doc.overHero || !!plugin?.overHero
}

/** CSS for optional shell parts. Empty when every option is left at its default, so the style tag stays byte-identical. */
export function shellOptionCss(site: SiteRenderContext): string {
  let extra = ''
  const columns = site.footer?.doc.layout === 'columns'
  const overHero = headerWantsOverHero(site)
  if (site.header?.doc.cta?.icon === 'heart') extra += HEART_CSS
  if (site.header?.doc.utility) extra += UTILITY_CSS
  if (headerSearchOn(site)) extra += SEARCH_CHROME_CSS
  if (columns) extra += FOOTER_COLUMNS_CSS
  if (overHero) extra += OVER_HERO_CSS
  const banner = site.banner
  if (banner && banner.doc.enabled && banner.doc.message && banner.doc.tone === 'accent') extra += BANNER_ACCENT_CSS
  if (menuHasTiles(site)) extra += TILE_CSS
  if (menuHasHighlight(site)) extra += NAV_CTA_CSS
  extra += brandChromeCss(site.brand?.tokens, { columns, overHero })
  return extra
}

function menuHasHighlight(site: SiteRenderContext): boolean {
  const menu = site.menus[site.header?.doc.menuKey ?? 'main']
  return !!menu?.doc.items.some((item) => item.highlight === true)
}

function menuHasTiles(site: SiteRenderContext): boolean {
  if (menuStyleOf(site) !== 'mega') return false
  const menu = site.menus[site.header?.doc.menuKey ?? 'main']
  return !!menu?.doc.items.some((item) => item.children.some((child) => child.featured))
}


function emitScopedChromeCss(runtime: PluginChromeRuntime): string {
  let css = ''
  if (runtime.css) css += sanitizeCss(runtime.css, { scope: 'chrome', chromePluginId: runtime.pluginId, mode: 'emit' })
  if (runtime.siteCss) css += sanitizeCss(runtime.siteCss, { scope: 'chrome', chromePluginId: runtime.pluginId, mode: 'emit' })
  return css
}

function emitPluginCss(doc: PageDoc, site: SiteRenderContext): string {
  let css = ''
  const seen = new Set<string>()
  for (const block of blocksOnPage(doc.blocks)) {
    if (seen.has(block.type)) continue
    const runtime = pluginBlockRuntime(site, block.type)
    if (!runtime?.css && !runtime?.siteCss) continue
    seen.add(block.type)
    if (runtime.css) css += sanitizeCss(runtime.css, { scope: 'plugin', pluginType: block.type, mode: 'emit' })
    if (runtime.siteCss) css += sanitizeCss(runtime.siteCss, { scope: 'plugin', pluginType: block.type, mode: 'emit' })
  }
  for (const runtime of activeChrome(site)) css += emitScopedChromeCss(runtime)
  if (Buffer.byteLength(css, 'utf8') > PLUGIN_CSS_PAGE_MAX_BYTES) throw new CssRejected(1, 1, "This page's plugin CSS is over the limit.")
  return css
}

function headText(value: string, settings: Record<string, unknown>): string {
  const name = headSettingName(value)
  if (!name) return value
  const raw = settings[name]
  return typeof raw === 'string' ? raw : ''
}

/** One defer tag per plugin on the page, in manifest order. Empty when the page has no plugin scripts, so the HTML stays the same. */
function pluginScriptTags(doc: PageDoc, site: SiteRenderContext): string {
  const tags: string[] = []
  const seen = new Set<string>()
  for (const block of blocksOnPage(doc.blocks)) {
    const runtime = pluginBlockRuntime(site, block.type)
    if (!runtime || seen.has(runtime.pluginId)) continue
    seen.add(runtime.pluginId)
    for (const src of runtime.scripts ?? []) tags.push(`<script src="${escapeHtml(src)}" defer></script>`)
  }
  if (!site.preview) {
    for (const runtime of activeChrome(site)) {
      if (seen.has(runtime.pluginId)) continue
      seen.add(runtime.pluginId)
      for (const src of runtime.scripts) tags.push(`<script src="${escapeHtml(src)}" defer></script>`)
    }
  }
  return tags.length ? '\n  ' + tags.join('\n  ') : ''
}

function emitHeadTags(tags: PluginBlockRuntime['head'] | PluginChromeRuntime['head'], settings: Record<string, unknown>, csp: PluginChromeRuntime['csp'], site: SiteRenderContext): string {
  let html = ''
  for (const tag of tags) {
    if (tag.tag === 'meta') {
      const content = escapeHtml(headText(tag.content, settings))
      if (tag.name) html += `<meta name="${escapeHtml(tag.name)}" content="${content}">\n  `
      else if (tag.property) html += `<meta property="${escapeHtml(tag.property)}" content="${content}">\n  `
    } else {
      const href = headText(tag.href, settings)
      // Preconnect and alternate are not covered by the page policy, so an address outside this plugin's declared origins is left out.
      if (!headLinkAllowed(href, cspOriginList(csp), site.origin)) continue
      const rel = tag.rel === 'preconnect' ? 'preconnect' : 'alternate'
      html += `<link rel="${rel}" href="${escapeHtml(href)}">\n  `
    }
  }
  return html
}

function emitPluginHead(doc: PageDoc, site: SiteRenderContext): string {
  let html = ''
  const seen = new Set<string>()
  for (const block of blocksOnPage(doc.blocks)) {
    const runtime = pluginBlockRuntime(site, block.type)
    if (!runtime || seen.has(runtime.pluginId)) continue
    seen.add(runtime.pluginId)
    html += emitHeadTags(runtime.head, runtime.settings, { img: runtime.csp.img, frame: runtime.csp.frame, script: runtime.csp.script ?? [], connect: runtime.csp.connect, font: runtime.csp.font }, site)
  }
  for (const runtime of activeChrome(site)) {
    if (seen.has(runtime.pluginId)) continue
    seen.add(runtime.pluginId)
    html += emitHeadTags(runtime.head, runtime.settings, runtime.csp, site)
  }
  return html
}

export async function renderPageHtml(input: {
  doc: PageDoc
  pageId: string
  versionId: string
  path: string
  site: SiteRenderContext
  /** Clock for a server-rendered countdown. Defaults to the real time. Goldens pass a fixed instant. */
  now?: Date
}): Promise<RenderedPage> {
  const bag = newCollector(input.site, input.now ?? new Date())
  bag.pagePath = input.path
  input.site.renderingPageId = input.pageId
  const { doc, site } = input
  const onPage = blocksOnPage(doc.blocks)
  const carouselCss = onPage.some((block) => heroCarouselActive(block as StoredBlock)) ? HERO_CAROUSEL_CSS : ''
  const videoHeroCss = onPage.some((block) => videoHeroPlays(block as StoredBlock)) ? HERO_VIDEO_CSS : ''
  const thermometerCss = onPage.some((block) => block.type === 'MatchThermometer') ? THERMOMETER_CSS : ''
  const pickerCss = onPage.some((block) => block.type === 'ImpactTiers' && block.props.layout === 'picker') ? PICKER_CSS : ''
  const donateCss = onPage.some((block) => block.type === 'DonationEmbed') ? DONATE_PREVIEW_CSS : ''
  const rhythmCss = onPage.some((block) => block.props.background === 'card' || block.props.background === 'warm') ? RHYTHM_CSS : ''
  const contactCss = onPage.some((block) => block.type === 'ContactDetails') ? CONTACT_CSS : ''
  const spaceCss = onPage.some((block) => block.type === 'Divider' || block.type === 'Spacer' || block.type === 'Columns') ? SPACE_CSS : ''
  const buttonRowCss = onPage.some((block) => block.type === 'ButtonGroup') ? BUTTON_ROW_CSS : ''
  const quoteCss = containsBlockquote(doc) || containsBlockquote(site.footer?.doc) ? PROSE_QUOTE_CSS : ''
  const logoCloudCss = onPage.some((block) => block.type === 'LogoCloud') ? LOGO_CLOUD_CSS : ''
  const heroLayoutCss = onPage.some((block) => block.type === 'Hero' && heroComposition(block.props as Record<string, unknown>) !== 'cover') ? HERO_LAYOUT_CSS : ''
  const heroCoverCss = onPage.some((block) => coverHeroCopy(block as StoredBlock)) ? HERO_COVER_CSS : ''
  const heroOptionsCss = onPage.some((block) => block.type === 'Hero' && heroUsesOptionSheet(block.props as Record<string, unknown>)) ? HERO_OPTIONS_CSS : ''
  const primitivesCss = onPage.some((block) => ((block.type === 'CardGrid' || block.type === 'PageList') && cardGridUsesPrimitives(block.type === 'PageList' ? pageListMeasured(block as StoredBlock, site, input.pageId, bag.now) : block.props as Record<string, unknown>)) || (block.type === 'Team' && teamUsesPrimitives(block.props as Record<string, unknown>)) || (block.type === 'Testimonials' && testimonialsNeedPrimitives(block.props as Record<string, unknown>)) || (block.type === 'Timeline' && timelineUsesPrimitives(block.props as Record<string, unknown>)) || (block.type === 'CallToAction' && ctaUsesPrimitives(block.props as Record<string, unknown>)) || (block.type === 'Gallery' && galleryUsesPrimitives(block.props as Record<string, unknown>)) || (block.type === 'TextAndImage' && textImageStyleName(block.props as Record<string, unknown>) === 'overlap') || (block.type === 'FAQ' && faqUsesColumns(block.props as Record<string, unknown>)) || (block.type === 'Pricing' && pricingUsesPrimitives(block.props as Record<string, unknown>))) ? SK_PRIMITIVES_CSS : ''
  const cardLayoutCss = onPage.some((block) => (block.type === 'CardGrid' || block.type === 'PageList') && cardGridUsesLayoutSheet(block.type === 'PageList' ? pageListMeasured(block as StoredBlock, site, input.pageId, bag.now) : block.props as Record<string, unknown>)) ? CARD_LAYOUT_CSS : ''
  const darkCss = onPage.some((block) => block.props.background === 'dark') ? darkSectionCss(site.brand?.tokens ?? DEFAULT_THEME_TOKENS) : ''
  const statsLayoutCss = onPage.some((block) => block.type === 'Stats' && statsUsesLayoutSheet(block.props as Record<string, unknown>)) ? STATS_LAYOUT_CSS : ''
  const teamCss = onPage.some((block) => block.type === 'Team') ? TEAM_CSS : ''
  const testimonialsCss = onPage.some((block) => block.type === 'Testimonials') ? TESTIMONIALS_CSS : ''
  const timelineCss = onPage.some((block) => block.type === 'Timeline') ? TIMELINE_CSS : ''
  const ctaLayoutCss = onPage.some((block) => block.type === 'CallToAction' && ctaUsesLayoutSheet(block.props as Record<string, unknown>)) ? CTA_LAYOUT_CSS : ''
  const galleryLayoutCss = onPage.some((block) => block.type === 'Gallery' && galleryUsesLayoutSheet(block.props as Record<string, unknown>)) ? GALLERY_LAYOUT_CSS : ''
  const textImageCss = onPage.some((block) => block.type === 'TextAndImage' && textImageUsesStyleSheet(block.props as Record<string, unknown>)) ? TEXT_IMAGE_STYLE_CSS : ''
  const faqColumnsCss = onPage.some((block) => block.type === 'FAQ' && faqUsesColumns(block.props as Record<string, unknown>)) ? FAQ_COLUMNS_CSS : ''
  const pricingCss = onPage.some((block) => block.type === 'Pricing') ? PRICING_CSS : ''
  const columnsCss = onPage.some((block) => block.type === 'Columns') ? COLUMNS_CSS : ''
  const searchCss = onPage.some((block) => block.type === 'Search') ? SEARCH_CSS : ''
  const pluginCss = emitPluginCss(doc, site) + emitComponentCss(doc, site)
  const heroSizeCss = onPage.some((block) => block.type === 'Hero' && sizedHeroCss(block.props as Record<string, unknown>)) ? HERO_SIZE_CSS : ''
  const app = createSSRApp(
    defineComponent({
      name: 'PublishedPage',
      setup: () => () => renderShell(doc, site, bag),
    }),
  )
  const body = await renderToString(app)
  // Built after the body so the photos actually drawn decide the focal-point rules.
  const css = (site.themeCss ?? THEME_CSS) + shellOptionCss(site) + carouselCss + videoHeroCss + thermometerCss + pickerCss + donateCss + rhythmCss + contactCss + spaceCss + buttonRowCss + quoteCss + logoCloudCss + emitThemeCss(site.brand) + heroLayoutCss + heroCoverCss + heroOptionsCss + primitivesCss + cardLayoutCss + darkCss + statsLayoutCss + teamCss + testimonialsCss + timelineCss + ctaLayoutCss + galleryLayoutCss + textImageCss + faqColumnsCss + pricingCss + columnsCss + searchCss + (bag.needsGlassJs ? GLASS_STEP_ASIDE_CSS : '') + heroSizeCss + emitSiteCss(site.brand) + pluginCss + [...bag.glassPlugins].map((type) => GLASS_PLUGIN_STEP_ASIDE_CSS[type] ?? '').join('') + onPage.map((block) => emitSectionCss(block, site)).join('') + focalCss(bag) + (builtInConsentBanner(site.tracking) ? CONSENT_CSS : '')
  if (css.toLowerCase().includes('</')) throw new CssRejected(1, 1, 'The generated CSS was rejected.')
  if (Buffer.byteLength(css, 'utf8') > STYLE_MAX_BYTES) throw new CssRejected(1, 1, `This page CSS is over the ${STYLE_MAX_BYTES.toLocaleString('en-GB')} byte limit.`)
  const headHtml = !site.preview && site.customCode?.headHtml?.trim() ? site.customCode.headHtml : ''
  if (headHtml) collectCustomHtml(headHtml, bag)
  const csp = buildCsp(bag, site.tracking, css)
  const pageTitle = doc.seo.title?.trim() || doc.title
  const title = applyTitlePattern(site.titlePattern, pageTitle, site.name)
  const description = doc.seo.description?.trim() || ''
  const noindex = doc.seo.noindex || !site.allowIndexing
  const canonical = doc.seo.canonical || (site.origin ? publicUrl(site.origin, input.path) : '')
  const feedPath = input.path === '/' ? '/feed.xml' : `${input.path}/feed.xml`
  const feedHref = (site.feedHrefs ?? []).includes(feedPath) ? publicUrl(site.origin, feedPath) : ''
  const wantedImage = doc.seo.image || site.defaultSocialImage
  const imageEntry = wantedImage ? site.media[wantedImage] : undefined
  // Leave out a share image that is not in the library, and use a width that exists for narrow photos.
  const imageId = wantedImage && (imageEntry || !site.mediaComplete) ? wantedImage : null
  if (imageId) bag.media.add(imageId)
  const ogWidths = imageEntry ? widthsForMedia(imageEntry) : [1280]
  const ogW = ogWidths.includes(1280) ? 1280 : ogWidths[ogWidths.length - 1]!
  const ogImage = imageId ? publicUrl(site.origin, `/media/${imageId}-${ogW}.webp`) : ''
  const analytics = trackingNeedsScript(site.tracking)
  const preload = doc.blocks[0]?.type === 'Hero' || doc.blocks[0]?.type === 'VideoHero' ? firstHeroPreload(doc.blocks[0] as StoredBlock, site) : ''
  const jsonLd = input.path === '/' ? organizationJsonLd(site, bag) : ''
  const pluginHead = emitPluginHead(doc, site)
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="${escapeHtml(csp)}">
  <title>${escapeHtml(title)}</title>
  ${faviconTags(site)}${description ? `<meta name="description" content="${escapeHtml(description)}">` : ''}
  ${noindex ? '<meta name="robots" content="noindex, nofollow">' : ''}
  ${canonical ? `<link rel="canonical" href="${escapeHtml(canonical)}">` : ''}${feedHref ? `\n  <link rel="alternate" type="application/rss+xml" href="${escapeHtml(feedHref)}">` : ''}
  ${ogImage ? `<meta property="og:image" content="${escapeHtml(ogImage)}">` : ''}
  <meta property="og:title" content="${escapeHtml(title)}">
  ${description ? `<meta property="og:description" content="${escapeHtml(description)}">\n  ` : ''}<meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}">
  ${jsonLd ? `${jsonLd}\n  ` : ''}${pluginHead}<style>${css}</style>
  ${headHtml ? headHtml + '\n  ' : ''}${preload}
</head>
<body>
  ${body}
  ${bag.needsEmbedJs ? '<script type="module" src="/embed.js"></script>' : ''}
  ${analytics ? '<script src="/analytics.js" defer></script>' : ''}${bag.needsHeaderJs ? '\n  <script src="/header.js" defer></script>' : ''}${bag.needsSearchJs ? '\n  <script src="/search.js" defer></script>' : ''}${bag.needsHeroJs ? '\n  <script src="/hero.js" defer></script>' : ''}${bag.needsThermometerJs ? '\n  <script src="/thermometer.js" defer></script>' : ''}${bag.needsGlassJs ? '\n  <script type="module" src="/glass.js"></script>' : ''}${pluginScriptTags(doc, site)}
</body>
</html>
`
  return {
    html,
    csp,
    cacheTags: [`page-${input.pageId}`, 'shell'],
    deps: {
      pageId: input.pageId,
      versionId: input.versionId,
      path: input.path,
      bundleId: BUNDLE_ID,
      siteParts: [...bag.siteParts],
      media: [...bag.media],
      links: [...bag.links],
      linkedPageIds: [...bag.linkedPageIds],
    },
  }
}

/** The photo the first hero actually draws, and the sizes that picture uses. Text has none. */
function heroLeadPicture(block: StoredBlock): { image: ImageRef | undefined; sizes: string } | null {
  const props = block.props as Record<string, unknown>
  if (block.type === 'VideoHero') return { image: props.poster as ImageRef | undefined, sizes: HERO_SIZES }
  if (block.type !== 'Hero') return null
  const composition = heroComposition(props)
  if (composition === 'text') return null
  if (composition === 'split') return { image: props.image as ImageRef | undefined, sizes: HALF_SIZES }
  if (props.mode === 'video' || (props.mode === 'video-carousel' && !heroCarouselActive(block))) {
    return { image: (props.poster as ImageRef | undefined) ?? (props.image as ImageRef | undefined), sizes: HERO_SIZES }
  }
  if (heroCarouselActive(block)) {
    const first = heroSlides(props)[0]
    const image = (first?.image as ImageRef | undefined) ?? (props.poster as ImageRef | undefined) ?? (props.image as ImageRef | undefined)
    return { image, sizes: HERO_SIZES }
  }
  return { image: props.image as ImageRef | undefined, sizes: HERO_SIZES }
}

function firstHeroPreload(block: StoredBlock, site: SiteRenderContext): string {
  const lead = heroLeadPicture(block)
  if (!lead?.image) return ''
  const image = lead.image
  const entry = site.media[image.media]
  // Same skips as pictureVNode: a missing file, a document, or an SVG is not an AVIF <source>.
  if (!entry && (site.mediaComplete || site.preview)) return ''
  if (entry?.kind === 'document' || entry?.kind === 'font') return ''
  if (entry?.kind === 'svg' || entry?.mime === 'image/svg+xml') return ''
  const sources = rasterSources(image, entry, HERO_SLOT)
  return `<link rel="preload" as="image" type="image/avif" imagesrcset="${escapeHtml(sources.avif)}" imagesizes="${escapeHtml(lead.sizes)}">`
}

/** Public origin for sitemaps, robots and canonical URLs. Falls back to PUBLIC_HOST when the site has no primary domain yet. */
export function siteOrigin(primaryDomain: string | null | undefined, publicHost = process.env.PUBLIC_HOST): string | null {
  const domain = primaryDomain?.trim()
  if (domain) return canonicalHttpsOrigin(domain)
  const host = publicHost?.trim()
  if (host && host !== '_') return canonicalHttpsOrigin(host)
  return null
}

/**
 * Lowercase host, no trailing dot, no default port. The URL parser keeps a trailing dot and lowercases the host,
 * so the dot is removed first and the result is `url.origin`.
 */
function canonicalHttpsOrigin(host: string): string {
  const bare = host.replace(/\.+$/, '')
  try {
    const url = new URL(`https://${bare}`)
    if (url.username || url.password || url.search || url.hash) return `https://${host}`
    if (url.pathname !== '/' && url.pathname !== '') return `https://${host}`
    return url.origin
  } catch {
    return `https://${host}`
  }
}

/**
 * Title of the version the manifest points at. The pages row title is the draft, rewritten on every save.
 * A missing version, or the preview stand-in `ver_preview`, falls back to the published path.
 */
function publishedPageTitle(ctx: ServiceCtx, versionId: string, fallback: string): string {
  if (!versionId || versionId === 'ver_preview') return fallback
  try {
    const title = loadPageDoc(ctx, versionId).title.trim()
    return title || fallback
  } catch {
    // A missing or unreadable version must not stop the rest of the release.
    return fallback
  }
}

/** Load the site shell, live pages, media and embeds needed to render a release. */
export function searchTargetOf(ctx: ServiceCtx, manifest: ReleaseManifest): string | null {
  const row = ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, ctx.siteId)).get()
  if (!row || !readSettings(row.settings).search.enabled) return null
  const found: { path: string; blocks: unknown }[] = []
  for (const entry of Object.values(manifest.pages)) {
    try {
      found.push({ path: entry.path, blocks: loadPageDoc(ctx, entry.versionId).blocks })
    } catch {
      // A version that cannot be read is not a results page.
    }
  }
  return searchTargetPath(found)
}

export function loadSiteRenderContext(ctx: ServiceCtx, manifest: ReleaseManifest, previous?: ReleaseManifest | null): SiteRenderContext {
  const siteRow = ctx.db.select().from(sites).where(eq(sites.id, ctx.siteId)).get()!
  const settings = readSettings(siteRow.settings)
  const origin = publicOriginOf(ctx)
  const pagesById: SiteRenderContext['pagesById'] = {}
  for (const [id, entry] of Object.entries(manifest.pages)) {
    pagesById[id] = { path: entry.path, title: publishedPageTitle(ctx, entry.versionId, entry.path) }
  }
  const pathAliases = pathAliasesFor(ctx, manifest, previous)

  const header = loadPart<HeaderDoc>(ctx, manifest, 'header')
  const footer = loadPart<FooterDoc>(ctx, manifest, 'footer')
  const banner = loadPart<BannerDoc>(ctx, manifest, 'banner')
  const menus: SiteRenderContext['menus'] = {}
  for (const [id, versionId] of Object.entries(manifest.siteParts)) {
    const part = ctx.db.select().from(siteParts).where(eq(siteParts.id, id)).get()
    if (!part || part.kind !== 'menu') continue
    const raw = ctx.db.select({ doc: versions.doc }).from(versions).where(eq(versions.id, versionId)).get()?.doc
    const parsed = migrateSitePartDoc('menu', raw) as MenuDoc
    menus[part.key] = { id, doc: parsed }
  }

  const mediaRows = ctx.db.select().from(media).where(eq(media.siteId, ctx.siteId)).all()
  const cropRows = ctx.db.select().from(mediaCrops).where(eq(mediaCrops.siteId, ctx.siteId)).all()
  const cropsByMedia = new Map<string, string[]>()
  const cropWidthsByMedia = new Map<string, Record<string, number>>()
  // Renditions are named by ratio only, so the newest approved crop for a ratio is the one on disk ('all' first).
  const ordered = [...cropRows].sort((a, b) => (a.breakpoint === 'all' ? 1 : 0) - (b.breakpoint === 'all' ? 1 : 0) || String(a.approvedAt).localeCompare(String(b.approvedAt)))
  for (const crop of ordered) {
    const list = cropsByMedia.get(crop.mediaId) ?? []
    list.push(crop.ratio)
    cropsByMedia.set(crop.mediaId, list)
    cropWidthsByMedia.set(crop.mediaId, { ...cropWidthsByMedia.get(crop.mediaId), [crop.ratio]: crop.width })
  }
  const mediaCatalog: Record<string, MediaCatalogEntry> = {}
  for (const row of mediaRows) {
    mediaCatalog[row.id] = {
      id: row.id,
      width: row.width,
      height: row.height,
      alt: row.alt,
      decorative: row.decorative,
      status: row.status,
      kind: row.kind,
      mime: row.mime,
      cropRatios: [...new Set(cropsByMedia.get(row.id) ?? [])],
      cropWidths: cropWidthsByMedia.get(row.id) ?? {},
      focalX: row.focalX,
      focalY: row.focalY,
    }
  }

  const embedCatalog: Record<string, EmbedCatalogEntry> = {}
  for (const row of ctx.db.select().from(embeds).where(and(eq(embeds.siteId, ctx.siteId), isNull(embeds.archivedAt))).all()) {
    embedCatalog[row.id] = { id: row.id, provider: row.provider, name: row.name, config: row.config }
  }

  let brand: BrandDoc | null = null
  if (manifest.brandVersionId) {
    const raw = ctx.db.select({ doc: versions.doc }).from(versions).where(eq(versions.id, manifest.brandVersionId)).get()?.doc
    const parsed = validateBrandDoc(migrateBrandDoc(raw))
    if (parsed.ok) brand = parsed.doc
  }
  const themeCss = brand ? themeCssFromTokens(brand.tokens, brand.fonts, brand.shape) : undefined

  return {
    name: siteRow.name,
    origin,
    titlePattern: settings.titlePattern,
    allowIndexing: settings.seo.allowIndexing,
    robotsTxt: settings.seo.robotsTxt,
    defaultSocialImage: settings.seo.defaultSocialImage,
    tracking: settings.tracking,
    ...(settings.choices.customCode ? { customCode: { headHtml: settings.choices.headHtml ?? null } } : {}),
    header,
    footer,
    banner,
    brand,
    themeCss,
    menus,
    pagesById,
    timeZone: settings.timezone,
    feedHrefs: folderFeedHrefs(Object.values(pagesById).map((page) => page.path)),
    pathAliases,
    media: mediaCatalog,
    mediaComplete: true,
    embeds: embedCatalog,
    embedPolicy: readEmbedChoices(settings.choices),
    pluginBlocks: pluginRuntimesFor(ctx.siteId),
    pluginChrome: pluginChromeRuntimesFor(ctx.siteId),
    componentCss: manifest.componentCss ?? {},
    glass: glassRenderConfig(settings.glass?.enabled === true, manifest.componentGlass ?? {}),
    ...(settings.search.enabled ? { search: { enabled: true as const, targetPath: searchTargetOf(ctx, manifest) } } : {}),
  }
}

/** The kill switch (ADR 0027): SITEBUILDER_GLASS=off renders no hooks for any site at the next rebuild. */
export function glassRenderConfig(enabled: boolean, types: Record<string, ComponentGlass>): GlassRenderConfig | undefined {
  if (!enabled || process.env.SITEBUILDER_GLASS === 'off') return undefined
  return { enabled: true, types }
}

function loadPart<T>(ctx: ServiceCtx, manifest: ReleaseManifest, kind: SitePartKind): { id: string; doc: T } | null {
  const part = ctx.db.select().from(siteParts).where(eq(siteParts.siteId, ctx.siteId)).all().find((p) => p.kind === kind)
  if (!part) return null
  const versionId = manifest.siteParts[part.id]
  if (!versionId) return null
  const raw = ctx.db.select({ doc: versions.doc }).from(versions).where(eq(versions.id, versionId)).get()?.doc
  return { id: part.id, doc: migrateSitePartDoc(kind, raw) as T }
}

/**
 * Published pages for a Page list.
 * The page type is the one stored on the release when that page was published.
 * A release from before that field falls back to the page row.
 */
export function loadPageListCatalog(ctx: ServiceCtx, manifest: ReleaseManifest): PageListEntry[] {
  const entries: PageListEntry[] = []
  for (const [id, entry] of Object.entries(manifest.pages)) {
    if (!entry.versionId || entry.versionId === 'ver_preview') continue
    let doc: PageDoc
    try {
      doc = loadPageDoc(ctx, entry.versionId)
    } catch {
      continue
    }
    const template = entry.pageType ?? ctx.db.select({ template: pages.template }).from(pages).where(eq(pages.id, id)).get()?.template ?? ''
    entries.push({
      id,
      path: entry.path,
      pageType: template,
      title: doc.title,
      description: doc.seo.description,
      imageId: doc.seo.image,
      date: doc.listing.date,
      tags: doc.listing.tags,
      hideFromLists: doc.listing.hideFromLists,
      noindex: doc.seo.noindex,
    })
  }
  return entries
}

export function attachPageCatalog(ctx: ServiceCtx, manifest: ReleaseManifest, site: SiteRenderContext, blocks: readonly StoredBlock[]) {
  if (site.pageCatalog) return
  if (!blocksOnPage(blocks).some((block) => block.type === 'PageList')) return
  site.pageCatalog = loadPageListCatalog(ctx, manifest)
}

export function loadPageDoc(ctx: ServiceCtx, versionId: string): PageDoc {
  const row = ctx.db.select().from(versions).where(eq(versions.id, versionId)).get()
  if (!row) throw new Error(`Version ${versionId} is missing; cannot render the release.`)
  return migratePageDoc(row.doc, ctx.registry)
}

export async function renderManifestPage(ctx: ServiceCtx, manifest: ReleaseManifest, pageId: string, site?: SiteRenderContext): Promise<RenderedPage> {
  const entry = manifest.pages[pageId]
  if (!entry) throw new Error(`Page ${pageId} is not in this release.`)
  const doc = loadPageDoc(ctx, entry.versionId)
  const renderSite = site ?? loadSiteRenderContext(ctx, manifest)
  attachPageCatalog(ctx, manifest, renderSite, doc.blocks)
  return renderPageHtml({ doc, pageId, versionId: entry.versionId, path: entry.path, site: renderSite, now: ctx.now() })
}

/** Live pages whose published document contains a Page list, including one nested in Columns. */
export function pageListPageIds(ctx: ServiceCtx, manifest: ReleaseManifest): string[] {
  const ids: string[] = []
  for (const [id, entry] of Object.entries(manifest.pages)) {
    if (!entry.versionId || entry.versionId === 'ver_preview') continue
    try {
      const doc = loadPageDoc(ctx, entry.versionId)
      if (blocksOnPage(doc.blocks).some((block) => block.type === 'PageList')) ids.push(id)
    } catch {
      continue
    }
  }
  return ids
}

function listClock(site: SiteRenderContext, now: Date) {
  return { instant: now, timeZone: site.timeZone || 'UTC' }
}

export function sitemapXml(site: SiteRenderContext, manifest: ReleaseManifest, docs: Record<string, PageDoc>): string {
  if (!site.allowIndexing) {
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>\n`
  }
  const urls: string[] = []
  for (const [id, entry] of Object.entries(manifest.pages)) {
    const doc = docs[id]
    if (doc?.seo.noindex) continue
    const loc = escapeHtml(publicUrl(site.origin, entry.path))
    urls.push(`  <url><loc>${loc}</loc></url>`)
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`
}

export function robotsTxt(site: SiteRenderContext): string {
  return renderRobotsTxt({ allowIndexing: site.allowIndexing, origin: site.origin, custom: site.robotsTxt })
}

/**
 * One nginx map include. `urlValues` (redirect targets) percent-encodes `$` to `%24`.
 * Other values (CSP, cache tags, status codes) are dropped when they contain `$`.
 * A newline or control character in a key or value drops that entry. Never throws:
 * an old bad row must not stop a publish.
 */
export function nginxMapLines(entries: { uri: string; value: string }[], options?: { urlValues?: boolean }): string {
  const urlValues = options?.urlValues === true
  const lines: string[] = []
  for (const entry of entries) {
    if (hasLineBreakOrControl(entry.uri)) {
      logDroppedMapEntry(entry.uri, 'unsafe_key')
      continue
    }
    const uri = entry.uri.replaceAll('$', '%24')
    let value = entry.value
    if (urlValues) {
      if (hasLineBreakOrControl(value)) {
        logDroppedMapEntry(entry.uri, 'unsafe_value')
        continue
      }
      value = value.replaceAll('$', '%24')
    } else if (value.includes('$') || hasLineBreakOrControl(value)) {
      logDroppedMapEntry(entry.uri, 'unsafe_value')
      continue
    }
    for (const u of uniqueUris(uri)) lines.push(`${nginxQuote(u)} ${nginxQuote(value)};`)
  }
  return lines.length ? `${lines.join('\n')}\n` : ''
}

function hasLineBreakOrControl(value: string): boolean {
  for (const ch of value) {
    const c = ch.codePointAt(0)!
    if (c < 0x20 || c === 0x7f || (c >= 0x80 && c <= 0x9f) || c === 0x2028 || c === 0x2029) return true
  }
  return false
}

function logDroppedMapEntry(uri: string, reason: 'unsafe_key' | 'unsafe_value'): void {
  console.error(JSON.stringify({ level: 'error', msg: 'nginx_map_dropped', reason, uri }))
}

function uniqueUris(path: string): string[] {
  if (path === '/') return ['/', '/index.html']
  const clean = path.replace(/\/+$/, '')
  return [clean, `${clean}/`, `${clean}/index.html`]
}

function nginxQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

export function redirectsMap(rows: { fromPath: string; toPath: string; statusCode: number }[]): { uri: string; status: string } {
  const dest = rows.map((r) => ({ uri: r.fromPath, value: r.toPath }))
  const status = rows.map((r) => ({ uri: r.fromPath, value: String(r.statusCode) }))
  return { uri: nginxMapLines(dest, { urlValues: true }), status: nginxMapLines(status) }
}


function pathAliasesFor(ctx: ServiceCtx, manifest: ReleaseManifest, previous?: ReleaseManifest | null): Map<string, string> {
  const aliases = new Map<string, string>()
  const liveByPath = new Map(Object.entries(manifest.pages).map(([id, entry]) => [entry.path, id]))
  if (previous) {
    for (const [id, prev] of Object.entries(previous.pages)) {
      if (manifest.pages[id] && prev.path !== manifest.pages[id]!.path) aliases.set(prev.path, id)
    }
  }
  for (const [from, id] of aliasesFromRedirects(
    ctx.db.select({ fromPath: redirects.fromPath, toPath: redirects.toPath }).from(redirects).where(eq(redirects.siteId, ctx.siteId)).all(),
    liveByPath,
  )) {
    if (!aliases.has(from)) aliases.set(from, id)
  }
  return aliases
}
