// Builder previews drawn by the real publish renderer (Spencer, 21 Nov 2026): the editor canvas, the approval
// preview and a draft photograph show the HTML a release would hold. When the brand or a site part has a draft
// that is not live yet, the preview uses that draft, so it can be checked before it is published. The HTML is
// adjusted only so it works inside the builder: photos and the page scripts come from signed-in builder routes,
// analytics and third-party scripts are left out, and sections carry their block id for click to select.
import type { BrandDoc } from '../../shared/brand'
import { CssRejected, cssIssueMessage } from '../../shared/css/sanitize'
import { emptyPageDoc, migratePageDoc, type PageDoc } from '../../shared/page'
import { validateSitePartDoc, type BannerDoc, type FooterDoc, type HeaderDoc, type MenuDoc } from '../../shared/site-parts'
import { themeCssFromTokens } from '../../shared/theme-css'
import { EMBED_JS, HEADER_JS, HERO_JS, THERMOMETER_JS } from '../theme/default'
import type { ServiceCtx } from './context'
import { AppError, notFound } from './errors'
import { unpublishedBrand } from './brand'
import { EMPTY_MANIFEST, currentRelease } from './publish'
import { checkComponentCss, checkComponentDefaults, readComponentCss, readComponentDefaults } from './components'
import { useMultisite } from './multisite/state'
import { getPage } from './pages'
import { attachPageCatalog, loadPageDoc, loadSiteRenderContext, renderPageHtml, type SiteRenderContext } from './render'
import { requireSitePart, unpublishedSitePartVersions } from './site-parts'

export const PREVIEW_MEDIA_PREFIX = '/api/v1/preview/media/'
export const PREVIEW_ASSET_PREFIX = '/api/v1/preview/assets/'

/**
 * Where a preview's photos come from. On a multisite install every site, site #1 included, is addressed by its slug
 * (/api/v1/s/<slug>/…), so the photo route reads that site's media folder. A single-site install keeps the plain path.
 */
export function previewMediaPrefix(ctx: ServiceCtx): string {
  const ms = useMultisite()
  if (!ms) return PREVIEW_MEDIA_PREFIX
  const row = ms.install.prepare('SELECT slug FROM sites WHERE id = ?').get(ctx.siteId) as { slug: string } | undefined
  return row && /^[a-z0-9-]{1,48}$/.test(row.slug) ? `/api/v1/s/${row.slug}/preview/media/` : PREVIEW_MEDIA_PREFIX
}
export const PREVIEW_ASSETS = ['embed.js', 'header.js', 'hero.js', 'thermometer.js'] as const

const PREVIEW_ASSET_FILES: Record<(typeof PREVIEW_ASSETS)[number], string> = {
  'embed.js': EMBED_JS,
  'header.js': HEADER_JS,
  'hero.js': HERO_JS,
  'thermometer.js': THERMOMETER_JS,
}

/** Body of a builder preview script. The asset route and the unit tests share this map. */
export function previewAssetBody(name: string): string | undefined {
  if (name !== 'embed.js' && name !== 'header.js' && name !== 'hero.js' && name !== 'thermometer.js') return undefined
  return PREVIEW_ASSET_FILES[name]
}

function applyBrand(site: SiteRenderContext, brand: BrandDoc) {
  site.brand = brand
  site.themeCss = themeCssFromTokens(brand.tokens, brand.fonts, brand.shape)
}

/** Publish throws on bad CSS. A draft preview shows the line and column instead of failing the editor. */
async function renderPreviewPage(input: Parameters<typeof renderPageHtml>[0]) {
  try {
    return await renderPageHtml(input)
  } catch (error) {
    if (error instanceof CssRejected) throw new AppError('validation_failed', cssIssueMessage(error))
    throw error
  }
}

/** Draft pages and site parts from one change, laid over the last release so the preview matches a publish of that change. */
export interface ChangePreviewOverlay {
  pages: Record<string, { versionId: string; path: string }>
  siteParts: Record<string, string>
}

export interface DraftPreviewRender {
  html: string
  /** The brand draft differs from the published brand. */
  draftBrand: boolean
  /** Unpublished site parts drawn on this page, in a stable order. */
  draftSiteParts: string[]
}

export interface LivePreviewRender {
  html: string | null
  published: boolean
  draftBrand: false
  draftSiteParts: false
}

/**
 * Draw the currently published version of a page for an in-builder srcdoc frame. Published static sites send
 * X-Frame-Options: DENY, so Publisher Mode renders the published version here with published brand and site parts only.
 */
export async function renderLivePreview(ctx: ServiceCtx, pageId: string): Promise<LivePreviewRender> {
  const { page } = getPage(ctx, pageId)
  if (!page.publishedVersionId) {
    return { html: null, published: false, draftBrand: false, draftSiteParts: false }
  }
  const doc = loadPageDoc(ctx, page.publishedVersionId)
  const manifest = structuredClone(currentRelease(ctx)?.manifest ?? EMPTY_MANIFEST)
  const path = manifest.pages[page.id]?.path ?? page.path
  manifest.pages[page.id] = { ...(manifest.pages[page.id] ?? {}), versionId: page.publishedVersionId, path }
  const site = loadSiteRenderContext(ctx, manifest)
  attachPageCatalog(ctx, manifest, site, doc.blocks)
  site.preview = true
  site.componentCss = readComponentCss(ctx)
  site.tracking = { ga4: null, gtm: null, plausible: null, cookiebot: null }
  const rendered = await renderPreviewPage({ doc, pageId: page.id, versionId: page.publishedVersionId, path, site })
  return {
    html: previewHtml(rendered.html, rendered.csp, previewMediaPrefix(ctx)),
    published: true,
    draftBrand: false,
    draftSiteParts: false,
  }
}

export async function renderDraftPreview(ctx: ServiceCtx, raw: unknown, opts: { pageId?: string; path?: string; brand?: BrandDoc; overlay?: ChangePreviewOverlay } = {}): Promise<DraftPreviewRender> {
  const doc: PageDoc = migratePageDoc(raw, ctx.registry)
  const manifest = structuredClone(currentRelease(ctx)?.manifest ?? EMPTY_MANIFEST)
  const drafts = unpublishedSitePartVersions(ctx)
  for (const part of drafts) manifest.siteParts[part.id] = part.versionId
  // A change is published together. Its other page drafts count as live, and its versions replace the drafts above.
  if (opts.overlay) {
    for (const [id, entry] of Object.entries(opts.overlay.pages)) {
      const pageType = manifest.pages[id]?.pageType
      manifest.pages[id] = { versionId: entry.versionId, path: entry.path, ...(pageType ? { pageType } : {}) }
    }
    for (const [id, versionId] of Object.entries(opts.overlay.siteParts)) manifest.siteParts[id] = versionId
  }
  const path = opts.path || '/preview'
  const pageId = opts.pageId || 'pg_preview'
  // The page itself counts as live here, so links to it and "you are here" in menus work as they will.
  // The document drawn is the draft passed in, the same as a preview that is not part of a change.
  manifest.pages[pageId] = { versionId: 'ver_preview', path }
  const site = loadSiteRenderContext(ctx, manifest)
  attachPageCatalog(ctx, manifest, site, doc.blocks)
  // A passed brand wins (a brand photograph). Otherwise the unpublished brand, when there is one.
  const draftBrand = unpublishedBrand(ctx)
  if (opts.brand) applyBrand(site, opts.brand)
  else if (draftBrand) applyBrand(site, draftBrand)
  site.preview = true
  site.componentCss = readComponentCss(ctx)
  site.tracking = { ga4: null, gtm: null, plausible: null, cookiebot: null }
  const rendered = await renderPreviewPage({ doc, pageId, versionId: 'ver_preview', path, site })
  return {
    html: previewHtml(rendered.html, rendered.csp, previewMediaPrefix(ctx)),
    draftBrand: draftBrand !== null,
    draftSiteParts: drafts.map((part) => part.name),
  }
}

/**
 * Live preview for the section-type editor: one section of the type, with unsaved CSS and defaults laid over the saved
 * ones, drawn by the real renderer. Bad CSS or defaults come back as validation_failed with where the problem is.
 */
export async function renderComponentPreview(ctx: ServiceCtx, input: { type: string; css?: string; defaults?: Record<string, unknown> }) {
  const def = ctx.registry.get(input.type)
  if (!def) throw notFound('That section type')
  const componentCss = readComponentCss(ctx)
  if (input.css !== undefined) {
    const css = checkComponentCss(input.type, input.css)
    if (css) componentCss[input.type] = css
    else delete componentCss[input.type]
  }
  const defaults = input.defaults === undefined ? (readComponentDefaults(ctx)[input.type] ?? {}) : checkComponentDefaults(ctx, input.type, input.defaults)
  const doc = emptyPageDoc(def.label)
  doc.blocks.push({ id: 'b_typepreview', type: def.type, v: def.version, props: { ...structuredClone(def.sample as Record<string, unknown>), ...defaults } } as PageDoc['blocks'][number])
  const manifest = structuredClone(currentRelease(ctx)?.manifest ?? EMPTY_MANIFEST)
  manifest.pages.pg_preview = { versionId: 'ver_preview', path: '/preview' }
  const site = loadSiteRenderContext(ctx, manifest)
  attachPageCatalog(ctx, manifest, site, doc.blocks)
  site.preview = true
  site.componentCss = componentCss
  site.tracking = { ga4: null, gtm: null, plausible: null, cookiebot: null }
  const rendered = await renderPreviewPage({ doc, pageId: 'pg_preview', versionId: 'ver_preview', path: '/preview', site })
  return { html: previewHtml(rendered.html, rendered.csp, previewMediaPrefix(ctx)) }
}

/** Where a menu shows on the site, so its preview can say so (and show an unused menu in the header). */
export type MenuUse = 'header' | 'footer' | 'legal' | 'utility' | 'footer-extra' | 'unused'

function menuUseOf(key: string, header?: HeaderDoc, footer?: FooterDoc): MenuUse {
  if (header?.menuKey === key) return 'header'
  if (header?.utilityMenuKey === key) return 'utility'
  if (footer?.linksMenuKey === key) return 'footer'
  if (footer?.legalMenuKey === key) return 'legal'
  if (footer?.extraMenus?.some((row) => row.key === key)) return 'footer-extra'
  return 'unused'
}

/**
 * A live page drawn with draft site parts swapped in: the header screen (header and top strip together), a menu or
 * the footer. Everything else is as published. Pages default to the home page, then the first live page.
 */
export async function renderSitePartPreview(ctx: ServiceCtx, input: { parts: { partId: string; doc: unknown }[]; pageId?: string }) {
  const manifest = structuredClone(currentRelease(ctx)?.manifest ?? EMPTY_MANIFEST)
  const overrides = input.parts.map(({ partId, doc }) => {
    const part = requireSitePart(ctx, partId)
    const valid = validateSitePartDoc(part.kind, doc)
    if (!valid.ok) throw new AppError('validation_failed', valid.issues[0]?.message ?? 'This can not be drawn yet.', valid.issues)
    return { part, doc: valid.doc }
  })

  const live = Object.entries(manifest.pages)
  const chosen = (input.pageId && manifest.pages[input.pageId] ? input.pageId : null) ?? live.find(([, e]) => e.path === '/')?.[0] ?? live[0]?.[0] ?? null
  let pageId = 'pg_preview'
  let path = '/preview'
  let doc: PageDoc
  if (chosen) {
    pageId = chosen
    path = manifest.pages[chosen]!.path
    doc = loadPageDoc(ctx, manifest.pages[chosen]!.versionId)
  } else {
    doc = emptyPageDoc('Preview')
    manifest.pages[pageId] = { versionId: 'ver_preview', path }
  }

  const site = loadSiteRenderContext(ctx, manifest)
  attachPageCatalog(ctx, manifest, site, doc.blocks)
  site.preview = true
  site.componentCss = readComponentCss(ctx)
  site.tracking = { ga4: null, gtm: null, plausible: null, cookiebot: null }
  let menuUse: MenuUse | undefined
  for (const { part, doc: partDoc } of overrides) {
    if (part.kind === 'header') site.header = { id: part.id, doc: partDoc as HeaderDoc }
    else if (part.kind === 'footer') site.footer = { id: part.id, doc: partDoc as FooterDoc }
    else if (part.kind === 'banner') site.banner = { id: part.id, doc: partDoc as BannerDoc }
    else site.menus[part.key] = { id: part.id, doc: partDoc as MenuDoc }
  }
  const menu = overrides.find((o) => o.part.kind === 'menu')
  if (menu) {
    const key = menu.part.key
    menuUse = menuUseOf(key, site.header?.doc, site.footer?.doc)
    // A menu nothing uses yet is shown in the header, so there is something to look at.
    if (menuUse === 'unused' && site.header) site.header = { ...site.header, doc: { ...site.header.doc, menuKey: key } }
  }
  const rendered = await renderPreviewPage({ doc, pageId, versionId: 'ver_preview', path, site })
  return { html: previewHtml(rendered.html, rendered.csp, previewMediaPrefix(ctx)), page: chosen ? { id: chosen, path } : null, menuUse }
}

/** Point photos and scripts at builder routes and tighten the CSP for use inside the builder. */
export function previewHtml(html: string, csp: string, mediaPrefix = PREVIEW_MEDIA_PREFIX): string {
  const policy = previewCsp(csp)
  return html
    .replace(/(["'(\s,])\/media\//g, `$1${mediaPrefix}`)
    .replace(/src="\/(embed|header|hero|thermometer)\.js"/g, (_m, name: string) => `src="${PREVIEW_ASSET_PREFIX}${name}.js"`)
    .replace(/<script src="\/analytics\.js"[^>]*><\/script>/g, '')
    .replace(/<script src="\/search\.js"[^>]*><\/script>/g, '')
    // Plugin scripts stay out: this page shares the builder's origin, and the script's origins would be able to read it.
    .replace(/<script src="\/plugins\/[a-z][a-z0-9-]{1,31}\/[^"]+\.js" defer><\/script>/g, '')
    .replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/, `<meta http-equiv="Content-Security-Policy" content="${policy.replace(/"/g, '&quot;')}">`)
}

/** Only the builder's own scripts run in a preview, it talks to nothing, and it frames nothing. */
export function previewCsp(csp: string): string {
  const out = csp
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .filter((d) => !/^(script-src|style-src|connect-src|frame-src|frame-ancestors|form-action)\b/.test(d))
  // Inline styles let the builder outline the selected and changed sections. Scripts stay limited to the builder's own.
  out.push(`script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `connect-src 'none'`, `frame-src 'none'`, `form-action 'none'`)
  return out.join('; ') + ';'
}
