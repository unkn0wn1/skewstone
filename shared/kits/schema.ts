// A site kit is plain data: the look and the starter pages, with no functions.
// Version 1. Media and embeds are named with @key and resolved when a site is created.
import { z } from 'zod'

/**
 * Stand-in words a kit may use. The sample-content check flags a section that still contains one.
 * A new kit uses these phrases. `—` is a whole figure (Ledger's number stand-in). A dash inside a sentence is not this phrase.
 */
export const KIT_PLACEHOLDERS = ['TBC', '£\u2014', '\u2014', 'Sample quote', 'Name Surname'] as const
import { HEADER_STYLES } from '../site-parts'
import { THEME_KEYS } from '../themes'

const hex = z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, { message: 'Use a hex colour, like #b5471d.' })
const key = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'Use a short key, like office or give-food.' })
const ref = z.string().regex(/^@[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'Use a @key, like @office.' })
const path = z.string().regex(/^\/$|^\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/, { message: 'Use a site path, like / or /about.' })

const tokens = z
  .object({
    ink: hex,
    paper: hex,
    muted: hex,
    accent: hex,
    accentInk: hex,
    line: hex,
    band: hex,
    urgent: hex,
    celebrate: hex,
    highlight: hex,
  })
  .strict()

const media = z
  .object({
    key,
    alt: z.string().trim().min(1).max(250),
    /** Who made the picture, and the licence. Stays on the entry; it is not uploaded. */
    credit: z.string().trim().min(1).max(400),
    filename: z.string().trim().min(1).max(120),
    focal: z.object({ x: z.number().int().min(0), y: z.number().int().min(0) }).strict().optional(),
    /** Path from the repository root, for a file already in the tree. */
    file: z
      .string()
      .regex(/^[a-z0-9./_-]+$/)
      .refine((value) => !value.split('/').includes('..'), { message: 'Stay inside the repository.' })
      .optional(),
    /** Abstract art drawn at apply time. Lumenvale's pictures are this, not files. */
    artwork: z
      .object({
        palette: z.tuple([hex, hex, hex]),
        seed: z.number().int(),
        width: z.number().int().min(1).max(4000).optional(),
        height: z.number().int().min(1).max(4000).optional(),
      })
      .strict()
      .optional(),
    svg: z.string().trim().min(1).max(8000).optional(),
  })
  .strict()
  .superRefine((entry, ctx) => {
    const sources = [entry.file, entry.artwork, entry.svg].filter((value) => value !== undefined)
    if (sources.length !== 1) ctx.addIssue({ code: 'custom', message: 'A picture is a file, generated artwork, or an SVG logo.' })
  })

const section = z.object({ type: z.string().trim().min(1).max(60), props: z.record(z.string(), z.unknown()) }).strict()

const page = z
  .object({
    key,
    path,
    title: z.string().trim().min(1).max(120),
    pageType: z.string().trim().min(1).max(40),
    parent: key.optional(),
    seo: z.object({ description: z.string().trim().min(1).max(160) }).strict(),
    sections: z.array(section).min(1).max(100),
  })
  .strict()

const ctaLink = z.object({ label: z.string().trim().min(1).max(40), page: key, icon: z.enum(['heart']).optional() }).strict()
const utilityLink = z.object({ label: z.string().trim().min(1).max(60), page: key, icon: z.enum(['heart']).optional() }).strict()

const newsPost = z
  .object({
    key,
    title: z.string().trim().min(1).max(120),
    daysAgo: z.number().int().min(0).max(3650),
    summary: z.string().trim().min(1).max(160),
    body: z.array(z.string().trim().min(1)).min(1).max(20),
    image: ref,
  })
  .strict()

export const siteKitSchema = z
  .object({
    key,
    version: z.literal(1),
    label: z.string().trim().min(1).max(80),
    summary: z.string().trim().min(1).max(240),
    look: z
      .object({
        brand: z
          .object({
            tokens,
            fonts: z
              .object({
                body: z.string().trim().min(1).max(160),
                heading: z.string().trim().min(1).max(160).nullable(),
                hosted: z.array(z.string().trim().min(1).max(40)).max(3).optional(),
              })
              .strict()
              .optional(),
            shape: z.record(z.string(), z.string()).optional(),
            theme: z.enum(THEME_KEYS),
            menuStyle: z.enum(HEADER_STYLES),
            customCss: z.string().max(32_768).optional(),
            logo: ref,
          })
          .strict(),
        header: z
          .object({
            style: z.enum(HEADER_STYLES),
            appearance: z.enum(['light', 'dark']),
            overHero: z.boolean(),
            menuKey: key,
            cta: ctaLink.nullable(),
            utility: utilityLink.nullable(),
          })
          .strict(),
        footer: z
          .object({
            paragraphs: z.array(z.string().trim().min(1)).max(6),
            contact: z
              .object({
                email: z.string().trim().min(1).max(80),
                phone: z.string().trim().max(30),
                address: z.string().trim().max(200),
              })
              .strict(),
            social: z.array(z.object({ network: z.string().min(1), url: z.string().min(1) }).strict()).max(8),
            legalMenuKey: key.nullable(),
            charityNumber: z.string().trim().max(40).nullable(),
            appearance: z.enum(['light', 'dark']),
            layout: z.enum(['simple', 'columns']),
            tagline: z.object({ lead: z.string().trim().min(1).max(60), accent: z.string().trim().max(60) }).strict().nullable(),
            contactTitle: z.string().trim().max(40).nullable(),
            linksTitle: z.string().trim().max(40).nullable(),
            linksMenuKey: key.nullable(),
            legalText: z.string().trim().max(200).nullable(),
          })
          .strict(),
        /** Per-type defaults for new sections. Empty when the kit does not set any. */
        defaults: z.record(z.string(), z.record(z.string(), z.unknown())),
      })
      .strict(),
    content: z
      .object({
        settings: z
          .object({
            seo: z.object({ allowIndexing: z.boolean(), robotsTxt: z.string().max(4000) }).strict(),
          })
          .strict()
          .optional(),
        /** Install every official plugin before the pages are built. */
        plugins: z.literal('official').optional(),
        pageTypes: z.array(z.object({ key, extraBlocks: z.array(z.string().trim().min(1).max(60)).min(1) }).strict()).optional(),
        embeds: z
          .array(
            z
              .object({
                key,
                provider: z.string().trim().min(1).max(40),
                name: z.string().trim().min(1).max(100),
                config: z.record(z.string(), z.string()),
              })
              .strict(),
          )
          .optional(),
        media: z.array(media).min(1),
        menus: z.record(key, z.array(z.object({ label: z.string().trim().min(1).max(80), page: key }).strict()).min(1).max(12)),
        banner: z
          .object({
            enabled: z.boolean(),
            message: z.string().trim().min(1).max(160),
            link: z.object({ label: z.string().trim().min(1).max(30), url: z.string().trim().min(1).max(200) }).strict().nullable(),
            tone: z.enum(['info', 'urgent', 'celebrate', 'accent']),
          })
          .strict()
          .optional(),
        /**
         * Posts whose dates are counted back from the day the site is built.
         * A section whose `cards` is `{ source: 'news', limit? }` is filled from these.
         * One article page is added after `article.parent` for each post.
         */
        news: z
          .object({
            cardLinkLabel: z.string().trim().min(1).max(40),
            article: z
              .object({
                pageType: z.string().trim().min(1).max(40),
                parent: key,
                closing: z
                  .object({
                    heading: z.string().trim().min(1).max(80),
                    label: z.string().trim().min(1).max(40),
                    href: path,
                    tone: z.enum(['primary', 'neutral', 'accent']),
                  })
                  .strict(),
              })
              .strict(),
            posts: z.array(newsPost).min(1).max(24),
          })
          .strict()
          .optional(),
        pages: z.array(page).min(1).max(30),
      })
      .strict(),
  })
  .strict()
  .superRefine((kit, ctx) => {
    const unique = (values: string[], at: (string | number)[], label: string) => {
      const seen = new Set<string>()
      values.forEach((value, index) => {
        if (seen.has(value)) ctx.addIssue({ code: 'custom', path: [...at, index], message: `Two ${label} use "${value}".` })
        seen.add(value)
      })
    }
    unique(kit.content.media.map((entry) => entry.key), ['content', 'media'], 'pictures')
    unique(kit.content.pages.map((entry) => entry.key), ['content', 'pages'], 'pages')
    unique(kit.content.pages.map((entry) => entry.path), ['content', 'pages'], 'paths')
    unique((kit.content.embeds ?? []).map((entry) => entry.key), ['content', 'embeds'], 'embeds')
    unique((kit.content.news?.posts ?? []).map((entry) => entry.key), ['content', 'news', 'posts'], 'posts')

    const mediaKeys = new Set(kit.content.media.map((entry) => entry.key))
    const embedKeys = new Set((kit.content.embeds ?? []).map((entry) => entry.key))
    const pageKeys = new Set(kit.content.pages.map((entry) => entry.key))
    for (const post of kit.content.news?.posts ?? []) {
      if (pageKeys.has(post.key)) ctx.addIssue({ code: 'custom', path: ['content', 'news', 'posts'], message: `The post "${post.key}" uses a page's key.` })
      pageKeys.add(post.key)
    }
    const wantMedia = (refValue: string, at: (string | number)[]) => {
      if (!mediaKeys.has(refValue.slice(1))) ctx.addIssue({ code: 'custom', path: at, message: `There is no picture called ${refValue}.` })
    }
    wantMedia(kit.look.brand.logo, ['look', 'brand', 'logo'])
    if (!kit.content.pages.some((entry) => entry.path === '/')) ctx.addIssue({ code: 'custom', path: ['content', 'pages'], message: 'A kit needs a home page at /.' })

    const news = kit.content.news
    if (news && !kit.content.pages.some((entry) => entry.key === news.article.parent)) {
      ctx.addIssue({ code: 'custom', path: ['content', 'news', 'article', 'parent'], message: 'The news articles need a parent page.' })
    }
    for (const post of news?.posts ?? []) wantMedia(post.image, ['content', 'news', 'posts'])

    for (const [menuKey, items] of Object.entries(kit.content.menus)) {
      if (menuKey !== 'main') ctx.addIssue({ code: 'custom', path: ['content', 'menus'], message: 'This version has one menu, called main.' })
      items.forEach((item, index) => {
        if (!pageKeys.has(item.page)) ctx.addIssue({ code: 'custom', path: ['content', 'menus', menuKey, index, 'page'], message: `There is no page called ${item.page}.` })
      })
    }
    for (const slot of ['cta', 'utility'] as const) {
      const item = kit.look.header[slot]
      if (item && !pageKeys.has(item.page)) ctx.addIssue({ code: 'custom', path: ['look', 'header', slot, 'page'], message: `There is no page called ${item.page}.` })
    }
    for (const entry of kit.content.pages) {
      if (entry.parent && !pageKeys.has(entry.parent)) ctx.addIssue({ code: 'custom', path: ['content', 'pages'], message: `There is no parent page called ${entry.parent}.` })
    }
    if (kit.content.banner?.link && kit.content.banner.link.url.startsWith('@') && kit.content.banner.link.url !== '@adminUrl') {
      ctx.addIssue({ code: 'custom', path: ['content', 'banner', 'link', 'url'], message: 'A banner link is a URL, or @adminUrl.' })
    }

    const walk = (value: unknown, at: (string | number)[]) => {
      if (Array.isArray(value)) {
        value.forEach((item, index) => walk(item, [...at, index]))
        return
      }
      if (!value || typeof value !== 'object') return
      for (const [field, child] of Object.entries(value as Record<string, unknown>)) {
        if (field === 'cards' && child && typeof child === 'object' && !Array.isArray(child)) {
          const marker = child as { source?: unknown; limit?: unknown }
          const fields = Object.keys(child as object)
          if (marker.source !== 'news' || fields.some((name) => name !== 'source' && name !== 'limit')) {
            ctx.addIssue({ code: 'custom', path: [...at, field], message: 'News cards are { source: "news" } with an optional limit.' })
          } else if (!news) ctx.addIssue({ code: 'custom', path: [...at, field], message: 'These cards need news posts.' })
          else if (marker.limit !== undefined && (!Number.isInteger(marker.limit) || (marker.limit as number) < 1)) {
            ctx.addIssue({ code: 'custom', path: [...at, field, 'limit'], message: 'The limit is a positive whole number.' })
          }
          continue
        }
        if ((field === 'media' || field === 'embed') && typeof child === 'string') {
          if (!child.startsWith('@')) ctx.addIssue({ code: 'custom', path: [...at, field], message: 'Use a @key, resolved when the site is created.' })
          else if (field === 'media') wantMedia(child, [...at, field])
          else if (!embedKeys.has(child.slice(1))) ctx.addIssue({ code: 'custom', path: [...at, field], message: `There is no embed called ${child}.` })
          continue
        }
        walk(child, [...at, field])
      }
    }
    kit.content.pages.forEach((entry, index) => walk(entry.sections, ['content', 'pages', index, 'sections']))
  })

export type SiteKit = z.infer<typeof siteKitSchema>
