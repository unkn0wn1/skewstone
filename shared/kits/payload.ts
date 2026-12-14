// Turn a kit into the short list and the write-op payloads a caller sends.
// This module does not read files and does not write. @key stays until the caller supplies ids.
import { defaultBrandDoc } from '../brand'
import { expandKitPages, type KitPage } from './expand'
import type { SiteKit } from './schema'

/**
 * The list reply, JSON, must stay under this. It is what an agent keeps in context.
 * 4,211 is that reply once Riverside's summary carries Haven's fonts and shape
 * and Lumenvale's summary carries Ledger's.
 */
export const LIST_SITE_KITS_MAX_BYTES = 4211

/**
 * One get_site_kit reply, JSON, for either part. Pictures are a manifest, not file bytes.
 * 16 KB does not fit Riverside's create_pages bodies (about 18 KB). 20 KB still rejects a reply that carries the files.
 */
export const GET_SITE_KIT_MAX_BYTES = 20 * 1024

/** create_pages accepts at most this many pages. Shared here so a kit batch cannot drift from that cap. */
export const KIT_PAGE_BATCH = 12

const PAGE_REF = /^[a-z0-9_-]{1,30}$/

export interface KitSummary {
  key: string
  label: string
  summary: string
  preview: { theme: string; ink: string; paper: string; accent: string; accentInk: string }
  fonts: { body: string; heading: string | null; hosted: string[] }
  shape: Record<string, string> | null
}

export function listSiteKits(kits: readonly SiteKit[]): { kits: KitSummary[]; note: string } {
  return {
    kits: kits.map(summarise),
    note: 'Nothing here changes the site. Call get_site_kit with a key.',
  }
}

function summarise(kit: SiteKit): KitSummary {
  const brand = kit.look.brand
  const stock = defaultBrandDoc().fonts
  const fonts = brand.fonts
  return {
    key: kit.key,
    label: kit.label,
    summary: kit.summary,
    preview: {
      theme: brand.theme,
      ink: brand.tokens.ink,
      paper: brand.tokens.paper,
      accent: brand.tokens.accent,
      accentInk: brand.tokens.accentInk,
    },
    fonts: {
      body: fonts?.body ?? stock.body,
      heading: fonts?.heading ?? null,
      hosted: fonts?.hosted ?? [],
    },
    shape: brand.shape ?? null,
  }
}

export interface KitUploadNeed {
  key: string
}

export interface KitLookPayload {
  key: string
  label: string
  part: 'look'
  ready: boolean
  unresolved: { media: string[]; embeds: string[] }
  edit_brand: { set: Record<string, unknown>; unset?: string[] }
  set_header: Record<string, unknown>
  set_footer: Record<string, unknown>
  component_styles: { type: string; defaults: Record<string, unknown> }[]
  mediaKeys: string[]
  note: string
}

export function kitLook(kit: SiteKit, mediaIds: ReadonlyMap<string, string>, built: Date): KitLookPayload {
  const missingMedia = new Set<string>()
  const missingEmbeds = new Set<string>()
  const brand = kit.look.brand
  const logo = substitute(brand.logo, mediaIds, missingMedia)
  const stock = defaultBrandDoc().fonts
  const fonts = brand.fonts ?? { body: stock.body, heading: stock.heading, hosted: stock.hosted ?? [] }
  const set: Record<string, unknown> = {
    tokens: brand.tokens,
    fonts,
    theme: brand.theme,
    menuStyle: brand.menuStyle,
    logoMediaId: logo,
  }
  const unset: string[] = []
  if (brand.customCss) set.customCss = brand.customCss
  else unset.push('customCss')
  if (brand.shape) set.shape = brand.shape
  else unset.push('shape')
  const pages = expandKitPages(kit, built)
  const header = kit.look.header
  const footer = kit.look.footer
  const unresolved = { media: [...missingMedia], embeds: [...missingEmbeds] }
  return {
    key: kit.key,
    label: kit.label,
    part: 'look',
    ready: unresolved.media.length === 0 && unresolved.embeds.length === 0,
    unresolved,
    edit_brand: { set, ...(unset.length ? { unset } : {}) },
    set_header: {
      style: header.style,
      appearance: header.appearance,
      over_hero: header.overHero,
      menu_key: header.menuKey,
      button: headerLink(header.cta, pages),
      utility: headerLink(header.utility, pages),
    },
    set_footer: {
      text_markdown: footer.paragraphs.join('\n\n'),
      contact: footer.contact,
      social: footer.social,
      layout: footer.layout,
      appearance: footer.appearance,
      tagline: footer.tagline ? { lead: footer.tagline.lead, ...(footer.tagline.accent ? { accent: footer.tagline.accent } : {}) } : null,
      contact_title: footer.contactTitle,
      links_title: footer.linksTitle,
      links_menu_key: footer.linksMenuKey,
      legal_menu_key: footer.legalMenuKey,
      legal_text: footer.legalText,
      charity_number: footer.charityNumber,
    },
    component_styles: Object.entries(kit.look.defaults)
      .filter(([, defaults]) => Object.keys(defaults).length > 0)
      .map(([type, defaults]) => ({ type, defaults })),
    mediaKeys: [...missingMedia],
    note: 'This call writes nothing. uploads is a manifest (key, filename, alt, focal, credit, bytes) and does not include the file. import_kit_media stores those pictures and returns media_ids. Call get_site_kit again with media_ids. credit is not stored on the file. Do not send edit_brand, set_header or set_footer while unresolved.media is not empty. Apply the header and footer only when asked. component_styles is one set_component_style per type, defaults only, and existing sections keep their props.',
  }
}

function headerLink(link: { label: string; page: string; icon?: 'heart' } | null, pages: KitPage[]): Record<string, unknown> | null {
  if (!link) return null
  const page = pages.find((entry) => entry.key === link.page)
  if (!page) throw new Error(`The header points at a page that is not in the kit (${link.page}).`)
  return { label: link.label, url: page.path, ...(link.icon ? { icon: link.icon } : {}) }
}

export interface KitPagesPayload {
  key: string
  label: string
  part: 'pages'
  ready: boolean
  unresolved: { media: string[]; embeds: string[] }
  embeds: { key: string; provider: string; name: string; config: Record<string, string> }[]
  choices: { key: string; title: string; path: string }[]
  pages: { pages: Record<string, unknown>[] }[]
  plugins: 'official' | null
  /** Extra section types to allow on these page types before create_pages. */
  page_types: { key: string; extra_blocks: string[] }[]
  mediaKeys: string[]
  note: string
}

export function kitPages(kit: SiteKit, mediaIds: ReadonlyMap<string, string>, embedIds: ReadonlyMap<string, string>, built: Date, pageKey?: string): KitPagesPayload | null {
  const all = expandKitPages(kit, built)
  const chosen = pageKey ? all.filter((page) => page.key === pageKey) : all
  if (pageKey && !chosen.length) return null
  const missingMedia = new Set<string>()
  const missingEmbeds = new Set<string>()
  const resolved = chosen.map((page) => ({
    page,
    sections: applyIds(page.sections, mediaIds, embedIds, missingMedia, missingEmbeds) as { type: string; props: Record<string, unknown> }[],
  }))
  for (const entry of resolved) {
    if (entry.sections.length > 30) throw new Error(`The page "${entry.page.title}" has ${entry.sections.length} sections. create_pages allows 30.`)
  }
  const batches: { pages: Record<string, unknown>[] }[] = []
  let batch: Record<string, unknown>[] = []
  let batchRefs = new Set<string>()
  for (const entry of resolved) {
    if (batch.length === KIT_PAGE_BATCH) {
      batches.push({ pages: batch })
      batch = []
      batchRefs = new Set()
    }
    batch.push(createPageRow(entry.page, entry.sections, all, batchRefs))
    if (PAGE_REF.test(entry.page.key)) batchRefs.add(entry.page.key)
  }
  if (batch.length) batches.push({ pages: batch })
  const embeds = (kit.content.embeds ?? [])
    .filter((embed) => missingEmbeds.has(embed.key))
    .map((embed) => ({ key: embed.key, provider: embed.provider, name: embed.name, config: embed.config }))
  const needsPlugins = resolved.some((entry) => entry.sections.some((section) => section.type.includes('/')))
  const usedTypes = new Set(chosen.map((page) => page.pageType))
  const unresolved = { media: [...missingMedia], embeds: [...missingEmbeds] }
  return {
    key: kit.key,
    label: kit.label,
    part: 'pages',
    ready: unresolved.media.length === 0 && unresolved.embeds.length === 0,
    unresolved,
    embeds,
    choices: chosen.map((page) => ({ key: page.key, title: page.title, path: page.path })),
    pages: batches,
    plugins: needsPlugins ? (kit.content.plugins ?? null) : null,
    page_types: (kit.content.pageTypes ?? []).filter((entry) => usedTypes.has(entry.key)).map((entry) => ({ key: entry.key, extra_blocks: entry.extraBlocks })),
    mediaKeys: [...missingMedia],
    note: 'This call writes nothing. uploads is a manifest and does not include the file. import_kit_media stores those pictures. Register each embeds entry with create_embed, then call again with media_ids and embed_ids. Send each pages item to create_pages, in order. A single page_key uses parent_path when the parent is not in that call. plugins "official" means install those plugins first. page_types lists extra section types to add with update_page_type and publish_page_type before create_pages. Page descriptions are not included: create_pages does not set them.',
  }
}

function createPageRow(page: KitPage, sections: { type: string; props: Record<string, unknown> }[], all: KitPage[], batchRefs: ReadonlySet<string>): Record<string, unknown> {
  const slug = page.path === '/' ? '' : (page.path.split('/').filter(Boolean).pop() ?? '')
  const row: Record<string, unknown> = { title: page.title, page_type: page.pageType, slug, sections }
  if (PAGE_REF.test(page.key)) row.ref = page.key
  if (page.parent) {
    const parent = all.find((entry) => entry.key === page.parent)
    const parentRef = parent && PAGE_REF.test(parent.key) ? parent.key : undefined
    if (parentRef && batchRefs.has(parentRef)) row.parent_ref = parentRef
    else if (parent) row.parent_path = parent.path
  }
  return row
}

function substitute(ref: string, table: ReadonlyMap<string, string>, missing: Set<string>): string {
  if (!ref.startsWith('@')) return ref
  const id = table.get(ref.slice(1))
  if (id) return id
  missing.add(ref.slice(1))
  return ref
}

function applyIds(value: unknown, media: ReadonlyMap<string, string>, embed: ReadonlyMap<string, string>, missingMedia: Set<string>, missingEmbeds: Set<string>): unknown {
  if (Array.isArray(value)) return value.map((item) => applyIds(item, media, embed, missingMedia, missingEmbeds))
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [field, child] of Object.entries(value as Record<string, unknown>)) {
    const kind = field === 'embed' ? 'embed' : field === 'media' || field === 'logoMediaId' ? 'media' : null
    if (kind && typeof child === 'string' && child.startsWith('@')) {
      const key = child.slice(1)
      const id = (kind === 'embed' ? embed : media).get(key)
      if (id) out[field] = id
      else {
        out[field] = child
        ;(kind === 'embed' ? missingEmbeds : missingMedia).add(key)
      }
    } else out[field] = applyIds(child, media, embed, missingMedia, missingEmbeds)
  }
  return out
}
