// Site kits: the format checks, and Riverside and Lumenvale still publish the markup in the fixtures.
// Stylesheet bytes are not part of that comparison. See tests/kits/stabilize-html.ts.
import { mkdirSync, readdirSync, readFileSync, readlinkSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { loadMigrationsFromDir } from '../../server/db/migrations-fs'
import { testRenderPlugin } from '../../server/services/plugins/render-check'
import type { PluginBlockRuntime } from '../../server/services/plugins/runtime'
import { renderPageHtml, type SiteRenderContext } from '../../server/services/render'
import { STARTER_TEMPLATES } from '../../server/services/seed-data'
import { provisionFromKit } from '../../server/services/multisite/site-templates'
import { v2SitePaths } from '../../server/services/multisite/site-paths'
import { SitePool } from '../../server/services/site-pool'
import { SiteRuntime } from '../../server/services/site-runtime'
import { importClassicSite } from '../../server/services/multisite/phase1'
import { brandContrastChecks, validateBrandDoc } from '../../shared/brand'
import { createDefaultRegistry, type BlockRegistry } from '../../shared/blocks/registry'
import { STYLE_MAX_BYTES } from '../../shared/css/limits'
import { embedIsSample } from '../../shared/embeds'
import { SITE_KITS, siteKitSchema, type SiteKit } from '../../shared/kits'
import { kitPlaceholderProblems } from '../../shared/kits/sample-content'
import { expandKitPages } from '../../shared/kits/expand'
import { resolveKitValue } from '../../shared/kits/resolve'
import { blockDefinitions } from '../../shared/plugins/manifest'
import { packSource } from '../../shared/plugins/repo'
import { validatePageDoc, type PageDoc } from '../../shared/page'
import { validateSitePartDoc } from '../../shared/site-parts'
import { withLibraryBlockUpdates, type TemplateRules } from '../../shared/templates'
import { themeCssFromTokens } from '../../shared/theme-css'
import { textDoc } from '../../shared/kits/text'
import { kitFixtureNow } from './fixture-clock'
import { stabilizeHtml } from './stabilize-html'
import { singleSiteFixture, type SiteFixture } from '../multisite/fixture'

const repo = join(dirname(fileURLToPath(import.meta.url)), '../..')
const official = join(repo, 'plugins/official')

let registry: BlockRegistry
let pluginBlocks: Record<string, PluginBlockRuntime>

beforeAll(async () => {
  const names = readdirSync(official).filter((name) => statSync(join(official, name)).isDirectory()).sort()
  const defs = []
  pluginBlocks = {}
  for (const name of names) {
    const packed = packSource(join(official, name))
    defs.push(...blockDefinitions(packed.manifest, 'official'))
    const drawn = await testRenderPlugin({ manifest: packed.manifest, files: packed.files })
    expect(drawn.ok, name).toBe(true)
    if (!drawn.ok) continue
    for (const block of drawn.blocks) pluginBlocks[block.storedType] = block
  }
  registry = createDefaultRegistry(defs)
}, 120_000)

function numberedId(prefix: 'med' | 'emb', n: number): string {
  return `${prefix}_${String(n).padStart(26, '0')}`
}

function rulesFor(kit: SiteKit, pageType: string): TemplateRules {
  const base = STARTER_TEMPLATES[pageType]
  if (!base) throw new Error(`There is no "${pageType}" page type.`)
  const extra = kit.content.pageTypes?.find((entry) => entry.key === pageType)?.extraBlocks ?? []
  return withLibraryBlockUpdates(extra.length ? { ...base, allowedBlocks: [...base.allowedBlocks, ...extra] } : base)
}

function materialize(kit: SiteKit) {
  const media = new Map(kit.content.media.map((entry, index) => [entry.key, numberedId('med', index + 1)]))
  const embed = new Map((kit.content.embeds ?? []).map((entry, index) => [entry.key, numberedId('emb', index + 1)]))
  const pages = expandKitPages(kit, kitFixtureNow())
  const pageIds = new Map(pages.map((page, index) => [page.key, `pg_${String(index + 1).padStart(8, '0')}`]))
  const docs = pages.map((page) => {
    const sections = resolveKitValue(page.sections, media, embed) as { type: string; props: Record<string, unknown> }[]
    const doc: PageDoc = {
      schemaVersion: 1,
      title: page.title,
      seo: { title: null, description: page.seo.description, image: null, canonical: null, noindex: false },
      listing: { date: null, tags: [], hideFromLists: false },
      blocks: sections.map((section, index) => {
        const def = registry.get(section.type)
        if (!def) throw new Error(`${page.path} uses ${section.type}, which is not in the registry.`)
        return { id: `b_${String(index + 1).padStart(8, '0')}`, type: section.type, v: def.version, props: section.props }
      }),
    }
    return { page, doc }
  })
  return { media, embed, pages, pageIds, docs }
}

function shell(kit: SiteKit, pageIds: Map<string, string>) {
  const link = (item: { label: string; page: string; icon?: 'heart' }) => ({
    label: item.label,
    target: { type: 'page' as const, pageId: pageIds.get(item.page) ?? '' },
    ...(item.icon ? { icon: item.icon } : {}),
  })
  const header = validateSitePartDoc('header', {
    schemaVersion: 1,
    style: kit.look.header.style,
    menuKey: kit.look.header.menuKey,
    cta: kit.look.header.cta ? link(kit.look.header.cta) : null,
    utility: kit.look.header.utility ? link(kit.look.header.utility) : null,
    appearance: kit.look.header.appearance,
    overHero: kit.look.header.overHero,
  })
  const footer = kit.look.footer
  const footerDoc = validateSitePartDoc('footer', {
    schemaVersion: 1,
    text: textDoc(footer.paragraphs),
    contact: footer.contact,
    social: footer.social,
    legalMenuKey: footer.legalMenuKey,
    charityNumber: footer.charityNumber,
    appearance: footer.appearance,
    layout: footer.layout,
    tagline: footer.tagline,
    contactTitle: footer.contactTitle,
    linksTitle: footer.linksTitle,
    linksMenuKey: footer.linksMenuKey,
    legalText: footer.legalText,
  })
  const banner = kit.content.banner
  const bannerDoc = banner
    ? validateSitePartDoc('banner', {
        schemaVersion: 1,
        enabled: banner.enabled,
        message: banner.message,
        link: banner.link ? { label: banner.link.label, target: { type: 'url', url: 'https://demo-admin.skewstone.com/' } } : null,
        tone: banner.tone,
      })
    : { ok: true as const, doc: null }
  const menu = validateSitePartDoc('menu', {
    schemaVersion: 1,
    items: (kit.content.menus.main ?? []).map((item, index) => ({
      id: `b_menu${String(index + 1).padStart(4, '0')}`,
      label: item.label,
      target: { type: 'page' as const, pageId: pageIds.get(item.page) ?? '' },
      children: [],
    })),
  })
  return { header, footer: footerDoc, banner: bannerDoc, menu }
}

describe.each(Object.entries(SITE_KITS))('%s kit', (key, kit) => {
  it('is plain data and parses', () => {
    expect(JSON.parse(JSON.stringify(kit))).toEqual(kit)
    expect(siteKitSchema.parse(kit)).toEqual(kit)
    expect(kit.version).toBe(1)
    if (key === 'lumenvale') {
      const ledgerLook = SITE_KITS.ledger.look
      expect(kit.look.brand.tokens).toEqual(ledgerLook.brand.tokens)
      expect(kit.look.brand.fonts).toEqual(ledgerLook.brand.fonts)
      expect(kit.look.brand.shape).toEqual(ledgerLook.brand.shape)
      expect(kit.look.brand.theme).toBe(ledgerLook.brand.theme)
      expect(kit.look.brand.menuStyle).toBe(ledgerLook.brand.menuStyle)
      expect(kit.look.brand.customCss).toBe(ledgerLook.brand.customCss)
      expect(kit.look.defaults).toEqual(ledgerLook.defaults)
      expect(kit.look.header.cta).toEqual({ label: 'Contact us', page: 'contact' })
      expect(kit.look.header.overHero).toBe(true)
      expect(kit.look.footer.appearance).toBe('dark')
      expect(kit.look.footer.contact.email).toBe('hello@lumenvale.example')
    }
    if (key === 'riverside') {
      expect(kit.look.brand).toEqual(SITE_KITS.haven.look.brand)
      expect(kit.look.defaults).toEqual(SITE_KITS.haven.look.defaults)
      expect(kit.look.header.cta?.page).toBe('give-food')
      expect(kit.look.footer.contact.email).toBe('hello@riverside-pantry.example')
    }
    if (key === 'gather') {
      expect(kit.look.defaults).toEqual({
        Hero: { layout: 'split', tone: 'accent' },
        Stats: { layout: 'band' },
        Gallery: { layout: 'mosaic' },
        Timeline: { layout: 'agenda' },
      })
    }
    for (const entry of kit.content.media) {
      if (!entry.file) continue
      const file = join(repo, entry.file)
      expect(statSync(file).isFile(), entry.file).toBe(true)
      if (key === 'ledger' && entry.file.endsWith('.webp')) expect(statSync(file).size, entry.file).toBeLessThanOrEqual(120 * 1024)
    }
    for (const page of kit.content.pages) expect(STARTER_TEMPLATES[page.pageType], page.pageType).toBeTruthy()
    if (kit.key === 'atelier') {
      expect(kit.look.defaults).toEqual({
        Hero: { layout: 'text' },
        CardGrid: { layout: 'overlay', columns: '2' },
        Gallery: { layout: 'columns' },
        CallToAction: { layout: 'split' },
        Testimonials: { layout: 'strip' },
      })
      expect(kit.content.pages.map((page) => page.path)).toEqual(['/', '/work', '/work/sample', '/studio', '/contact'])
    }
    if (kit.key === 'haven' || kit.key === 'atelier' || kit.key === 'gather') {
      const photos = kit.content.media.filter((entry) => entry.file?.endsWith('.webp'))
      expect(photos.length).toBeGreaterThanOrEqual(6)
      expect(photos.length).toBeLessThanOrEqual(8)
      for (const entry of photos) {
        expect(statSync(join(repo, entry.file!)).size, entry.file).toBeLessThanOrEqual(120_000)
        expect(entry.credit, entry.key).toContain('Unsplash')
        expect(entry.credit, entry.key).toContain('https://unsplash.com/license')
      }
    }
  })

  it('draws placeholder figures, prices, quotes and names from the shared list', () => {
    expect(kitPlaceholderProblems(kit)).toEqual([])
    expect(JSON.stringify(kit), 'starter figures use — or £—, which warn, and not TBC, which blocks a publish').not.toMatch(/\bTBC\b/)
  })

  it('passes the block, brand and shell checks, and every page renders under the cap', async () => {
    const { media, docs, pageIds } = materialize(kit)
    const parts = shell(kit, pageIds)
    expect(parts.header.ok, JSON.stringify(parts.header.ok ? '' : parts.header.issues)).toBe(true)
    expect(parts.footer.ok, JSON.stringify(parts.footer.ok ? '' : parts.footer.issues)).toBe(true)
    expect(parts.menu.ok, JSON.stringify(parts.menu.ok ? '' : parts.menu.issues)).toBe(true)
    if (kit.content.banner) expect(parts.banner.ok, JSON.stringify(parts.banner.ok ? '' : parts.banner.issues)).toBe(true)
    if (!parts.header.ok || !parts.footer.ok || !parts.menu.ok || !parts.banner.ok) return

    const logoId = media.get(kit.look.brand.logo.slice(1)) ?? ''
    const look = kit.look.brand
    const brand = validateBrandDoc({
      schemaVersion: 1,
      tokens: look.tokens,
      ...(look.fonts ? { fonts: look.fonts } : {}),
      ...(look.shape ? { shape: look.shape } : {}),
      ...(look.customCss ? { customCss: look.customCss } : {}),
      theme: look.theme,
      menuStyle: look.menuStyle,
      logoMediaId: logoId,
    })
    expect(brand.ok, JSON.stringify(brand.ok ? '' : brand.issues)).toBe(true)
    if (!brand.ok) return
    expect(brandContrastChecks(brand.doc).warnings).toEqual([])
    for (const [type, defaults] of Object.entries(kit.look.defaults)) {
      const def = registry.get(type)
      expect(def, type).toBeTruthy()
      if (!def) continue
      const shape = def.props.shape as Record<string, unknown>
      for (const field of Object.keys(defaults)) expect(field in shape, `${type}.${field}`).toBe(true)
      const parsed = def.props.safeParse({ ...(def.sample as Record<string, unknown>), ...defaults })
      expect(parsed.success, `${type} ${JSON.stringify(parsed.success ? '' : parsed.error.issues)}`).toBe(true)
    }

    const mediaCatalog: SiteRenderContext['media'] = {}
    for (const [picture, id] of media) {
      const entry = kit.content.media.find((item) => item.key === picture)
      mediaCatalog[id] = {
        id,
        width: entry?.artwork?.width ?? 1600,
        height: entry?.artwork?.height ?? 900,
        alt: entry?.alt ?? null,
        decorative: false,
        status: 'ready',
        kind: 'image',
        mime: 'image/webp',
        cropRatios: [],
        focalX: entry?.focal?.x ?? null,
        focalY: entry?.focal?.y ?? null,
      }
    }
    const site: SiteRenderContext = {
      name: kit.label,
      origin: `https://${key}.skewstone.example`,
      titlePattern: '{page} | {site}',
      allowIndexing: false,
      defaultSocialImage: null,
      tracking: { ga4: null, gtm: null, plausible: null, cookiebot: null },
      header: { id: 'sp_header', doc: parts.header.doc },
      footer: { id: 'sp_footer', doc: parts.footer.doc },
      banner: parts.banner.doc ? { id: 'sp_banner', doc: parts.banner.doc } : null,
      brand: brand.doc,
      themeCss: themeCssFromTokens(brand.doc.tokens, brand.doc.fonts, brand.doc.shape),
      menus: { main: { id: 'sp_menu', doc: parts.menu.doc } },
      pagesById: Object.fromEntries(docs.map(({ page }) => [pageIds.get(page.key) ?? '', { path: page.path, title: page.title }])),
      media: mediaCatalog,
      mediaComplete: true,
      embeds: Object.fromEntries((kit.content.embeds ?? []).map((entry) => {
        const id = numberedId('emb', (kit.content.embeds ?? []).indexOf(entry) + 1)
        return [id, { id, provider: entry.provider, name: entry.name, config: entry.config }]
      })),
      pluginBlocks,
    }

    for (const { page, doc } of docs) {
      const valid = validatePageDoc(doc, registry, rulesFor(kit, page.pageType), { enforceRequired: true })
      expect(valid.ok, `${page.path} ${JSON.stringify(valid.ok ? '' : valid.issues)}`).toBe(true)
      if (!valid.ok) continue
      const rendered = await renderPageHtml({ doc: valid.doc, pageId: pageIds.get(page.key) ?? 'pg_00000001', versionId: 'ver_00000000000000000000000001', path: page.path, site, now: kitFixtureNow() })
      const style = rendered.html.match(/<style>([\s\S]*?)<\/style>/)
      expect(style?.[1], page.path).toBeTruthy()
      expect(Buffer.byteLength(style?.[1] ?? '', 'utf8'), page.path).toBeLessThanOrEqual(STYLE_MAX_BYTES)
      const embeds = kit.content.embeds ?? []
      if (embeds.length > 0 && embeds.every((entry) => embedIsSample(entry.provider, entry.config))) {
        expect(rendered.html, page.path).not.toContain('cdn.virtuoussoftware.com')
        expect(rendered.html, page.path).not.toContain('tally.so')
        expect(rendered.html, page.path).not.toContain('google.com/maps')
        expect(rendered.html, page.path).not.toContain('calendly.com')
        expect(rendered.html, page.path).not.toContain('<iframe')
      }
    }
  })
})

function htmlFiles(dir: string): string[] {
  const out: string[] = []
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.name.endsWith('.html')) out.push(relative(dir, path))
    }
  }
  walk(dir)
  return out.sort()
}

describe('ported kits publish the same pages', () => {
  let target: SiteFixture
  let install: SiteFixture['install']
  let pool: SitePool

  beforeEach(() => {
    target = singleSiteFixture()
    install = target.install
    importClassicSite(target.handle.sqlite, install)
    const legacy = new SiteRuntime(target.ctx.siteId, { root: target.dir, db: target.path, media: join(target.dir, 'media') }, target.handle, createDefaultRegistry())
    pool = new SitePool({ cap: 8, dataRoot: target.dir, migrations: loadMigrationsFromDir, install, opened: () => legacy })
  })

  afterEach(() => {
    pool.closeAll()
    install.close()
    target.close()
  })

  it.each(['riverside', 'lumenvale'] as const)('%s matches the fixture markup', async (template) => {
    const { siteId } = await provisionFromKit(install, pool, target.dir, {
      kit: template,
      slug: template,
      adminIdentityId: target.people.admin.id,
      rootDomain: 'skewstone.example',
    }, { now: kitFixtureNow })
    const paths = v2SitePaths(target.dir, siteId)
    const release = join(paths.root, readlinkSync(join(paths.root, 'current')))
    const expectedDir = join(repo, 'tests/fixtures/kits', template)
    const actual = htmlFiles(release)
    expect(actual).toEqual(htmlFiles(expectedDir))
    for (const file of actual) {
      const html = readFileSync(join(release, file), 'utf8')
      const style = html.match(/<style>([\s\S]*?)<\/style>/)
      expect(style?.[1], file).toBeTruthy()
      expect(Buffer.byteLength(style?.[1] ?? '', 'utf8'), file).toBeLessThanOrEqual(STYLE_MAX_BYTES)
      const stabilized = stabilizeHtml(html)
      if (process.env.UPDATE_KIT_FIXTURES === '1') {
        const dest = join(expectedDir, file)
        mkdirSync(dirname(dest), { recursive: true })
        writeFileSync(dest, stabilized)
      }
      expect(stabilized, file).toBe(readFileSync(join(expectedDir, file), 'utf8'))
    }
  }, 400_000)
})
