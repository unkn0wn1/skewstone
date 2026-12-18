// Create a site's pages, brand and shell from a kit. The kit is the only copy of the words and the pictures.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import { appRoot } from '../../../shared/app-root'
import { defaultBrandDoc } from '../../../shared/brand'
import type { FieldIssue } from '../../../shared/issues'
import { expandKitPages } from '../../../shared/kits/expand'
import { resolveKitValue } from '../../../shared/kits/resolve'
import type { SiteKit } from '../../../shared/kits/schema'
import { richTextFromParagraphs } from '../../../shared/richtext'
import { pages } from '../../db/schema'
import { editBrand, getBrand } from '../brand'
import { saveComponentSettings } from '../components'
import type { ActingAs, ServiceCtx } from '../context'
import { AppError } from '../errors'
import { runJobsOnce, type JobHandlers } from '../jobs'
import { artworkSvg } from '../kit-artwork'
import { createMediaRenditionsHandler, updateMedia, uploadMedia } from '../media'
import { applyPageOps, createPage } from '../pages'
import { applyPluginRegistry } from '../plugins/load'
import { installPluginArchive } from '../plugins/install'
import { createPublishHandler } from '../publish'
import { createFileReleaseWriter } from '../release'
import { publishBrand, publishPage, publishSitePart } from '../publish-now'
import { STARTER_TEMPLATES } from '../seed-data'
import { updateSettings } from '../settings'
import { createEmbed } from '../site'
import { createSitePart, editSitePart, listSiteParts } from '../site-parts'
import { createTemplate } from '../templates'
import { newId } from '../../../shared/ids'

const JOBS: Record<string, { tries: number; message: string }> = {
  riverside: { tries: 40, message: 'Demo golden jobs did not finish.' },
  lumenvale: { tries: 60, message: 'Lumenvale jobs did not finish.' },
}

async function drain(ctx: ServiceCtx, handlers: JobHandlers, tries: number, message: string) {
  for (let i = 0; i < tries; i++) {
    if (!(await runJobsOnce(ctx, handlers))) return
  }
  throw new Error(message)
}

async function installOfficialPlugins(ctx: ServiceCtx, actor: ActingAs) {
  const repoDir = process.env.SITEBUILDER_PLUGIN_REPO_DIR
  if (repoDir) {
    const indexPath = join(repoDir, 'index.json')
    if (!existsSync(indexPath)) throw new Error(`No plugin repository index at ${indexPath}.`)
    const index = JSON.parse(readFileSync(indexPath, 'utf8')) as { plugins: { id: string; archive: string; signature: string }[] }
    if (!index.plugins?.length) throw new Error('The plugin repository index has no packages.')
    for (const entry of index.plugins) {
      const result = await installPluginArchive(ctx, actor, readFileSync(join(repoDir, entry.archive)), readFileSync(join(repoDir, entry.signature)))
      if (result.status !== 'enabled') throw new Error(`Plugin ${entry.id} installed as ${result.status}, expected enabled.`)
    }
  } else {
    const { packSource } = await import('../../../shared/plugins/repo')
    const official = join(appRoot(), 'plugins/official')
    const names = readdirSync(official).filter((name) => statSync(join(official, name)).isDirectory()).sort()
    if (!names.length) throw new Error('No official plugin sources found.')
    for (const name of names) {
      const packed = packSource(join(official, name))
      const result = await installPluginArchive(ctx, actor, packed.archive, null)
      if (result.status !== 'enabled') throw new Error(`Plugin ${name} installed as ${result.status}, expected enabled.`)
    }
  }
  ctx.registry = await applyPluginRegistry(ctx)
}

function publishPart(ctx: ServiceCtx, actor: ActingAs, key: string, doc: unknown) {
  const part = listSiteParts(ctx).find((row) => row.key === key)
  if (!part) throw new Error(`Missing site part ${key}.`)
  editSitePart(ctx, actor, part.id, 0, doc)
  publishSitePart(ctx, actor, part.id, { note: 'Demo snapshot' })
}

function slugFromPath(path: string): string {
  if (path === '/') return ''
  const parts = path.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? ''
}

/** A kit page left as a draft because a blocking check stopped the publish. The checks are the same ones Publish shows. */
export interface HeldKitPage {
  pageId: string
  path: string
  title: string
  checks: FieldIssue[]
}

export interface ApplyKitOptions {
  mediaDir: string
  siteRoot: string
  /**
   * The public demo's builder address. A kit's banner says the site is the public demo, so it is published only when
   * this is set, and its `@adminUrl` link points here.
   */
  adminUrl?: string
  buildDate?: Date
  /**
   * Default true. False applies the look only: brand, site parts and per-type defaults.
   * No pages. A menu item that would point at a missing page is left out, and a menu with none left is not published.
   */
  content?: boolean
  /**
   * When a page fails a blocking check, leave it as a draft and publish the rest.
   * Site creation sets this. The quality snapshot does not: a kit page that fails the gate fails the snapshot.
   * This does not publish past the check.
   */
  holdBlocking?: boolean
}

/** Blocking publish checks, or null when this error is not one. */
function blockingChecks(error: unknown): FieldIssue[] | null {
  if (!(error instanceof AppError) || error.code !== 'validation_failed') return null
  if (error.fields?.length) return error.fields.map((field) => ({ path: field.path, message: field.message }))
  return [{ path: 'page', message: error.message }]
}

/** Fill a fresh site from a kit and publish it. */
export async function applyKit(kit: SiteKit, ctx: ServiceCtx, actor: ActingAs, opts: ApplyKitOptions): Promise<{ drafts: HeldKitPage[] }> {
  const { mediaDir, siteRoot, adminUrl } = opts
  const includeContent = opts.content !== false
  const built = opts.buildDate ?? ctx.now()
  const jobs = JOBS[kit.key] ?? { tries: 60, message: 'Kit jobs did not finish.' }
  if (includeContent && kit.content.settings) updateSettings(ctx, actor, kit.content.settings)
  const parts = [
    ['header', 'header', 'Header', true],
    ['footer', 'footer', 'Footer', true],
    ['menu', 'main', 'Main menu', true],
    ['banner', 'banner', 'Banner', false],
  ] as const
  for (const [kind, key, label, live] of parts) createSitePart(ctx, kind, key, label, actor, { live })

  const embedIds = new Map<string, string>()
  if (includeContent) {
    for (const embed of kit.content.embeds ?? []) {
      const created = createEmbed(ctx, actor, { provider: embed.provider, name: embed.name, config: embed.config })
      embedIds.set(embed.key, created.id)
    }
  }

  const handlers: JobHandlers = {
    publish: createPublishHandler(createFileReleaseWriter(siteRoot, { mediaDir })),
    media_renditions: createMediaRenditionsHandler(mediaDir),
  }
  const logoKey = kit.look.brand.logo.slice(1)
  const mediaEntries = includeContent ? kit.content.media : kit.content.media.filter((entry) => entry.key === logoKey)
  const mediaIds = new Map<string, string>()
  for (const entry of mediaEntries) {
    let data: Buffer
    if (entry.file) {
      const path = join(appRoot(), entry.file)
      if (!existsSync(path)) throw new Error(`Missing demo photo ${entry.file} (app root ${appRoot()}).`)
      data = readFileSync(path)
    } else if (entry.artwork) {
      const svg = artworkSvg(entry.artwork.palette, entry.artwork.seed, entry.artwork.width, entry.artwork.height)
      data = await sharp(Buffer.from(svg)).webp({ quality: 82 }).toBuffer()
    } else {
      data = await sharp(Buffer.from(entry.svg ?? '')).png().toBuffer()
    }
    const uploaded = await uploadMedia(ctx, actor, { filename: entry.filename, data, mediaDir })
    updateMedia(ctx, actor, uploaded.media.id, { alt: entry.alt })
    mediaIds.set(entry.key, uploaded.media.id)
  }
  await drain(ctx, handlers, jobs.tries, jobs.message)
  for (const entry of mediaEntries) {
    if (!entry.focal) continue
    updateMedia(ctx, actor, mediaIds.get(entry.key)!, { focalX: entry.focal.x, focalY: entry.focal.y })
  }
  if (includeContent && kit.content.plugins === 'official') await installOfficialPlugins(ctx, actor)

  if (includeContent) {
    const extras = new Map((kit.content.pageTypes ?? []).map((entry) => [entry.key, entry.extraBlocks]))
    for (const [key, rules] of Object.entries(STARTER_TEMPLATES)) {
      const extra = extras.get(key) ?? []
      createTemplate(ctx, key, extra.length ? { ...rules, allowedBlocks: [...rules.allowedBlocks, ...extra] } : rules, actor.id)
    }
  }
  for (const [type, defaults] of Object.entries(kit.look.defaults)) {
    if (Object.keys(defaults).length) saveComponentSettings(ctx, actor, type, { defaults })
  }

  const pageIds = new Map<string, string>()
  const drafts: HeldKitPage[] = []
  if (includeContent) {
    for (const spec of expandKitPages(kit, built)) {
      const { page } = createPage(ctx, actor, {
        title: spec.title,
        template: spec.pageType,
        slug: slugFromPath(spec.path),
        parentId: spec.parent ? pageIds.get(spec.parent)! : null,
      })
      pageIds.set(spec.key, page.id)
      const props = resolveKitValue(spec.sections, mediaIds, embedIds) as { type: string; props: Record<string, unknown> }[]
      const edited = applyPageOps(ctx, actor, page.id, page.draftRevision, [
        ...props.map((block) => ({ op: 'add_block' as const, block })),
        { op: 'set_seo' as const, description: spec.seo.description },
      ])
      if (edited.revision === page.draftRevision) throw new Error(`No blocks were added to ${spec.title}.`)
      try {
        publishPage(ctx, actor, page.id, { note: 'Demo snapshot' })
      } catch (error) {
        const checks = blockingChecks(error)
        if (opts.holdBlocking && checks) {
          drafts.push({ pageId: page.id, path: spec.path, title: spec.title, checks })
          continue
        }
        if (checks) {
          const detail = checks.map((check) => `${check.path}: ${check.message}`).join('; ')
          throw new AppError('validation_failed', `${spec.title} (${spec.path}) was not published. ${detail}`, checks)
        }
        throw error
      }
    }
    const home = ctx.db.select({ title: pages.title }).from(pages).where(eq(pages.slug, '')).get()
    if (!home) throw new Error(`The ${kit.label} site has no home page.`)
  }

  const publishedMenus = new Set<string>()
  for (const [menuKey, items] of Object.entries(kit.content.menus)) {
    const linked = []
    for (const item of items) {
      const pageId = pageIds.get(item.page)
      if (!pageId) continue
      linked.push({ id: newId('block'), label: item.label, target: { type: 'page' as const, pageId }, children: [] as [] })
    }
    if (!linked.length) continue
    publishedMenus.add(menuKey)
    publishPart(ctx, actor, menuKey, { schemaVersion: 1, items: linked })
  }
  const targetOf = (item: { label: string; page: string; icon?: 'heart' }) => {
    const pageId = pageIds.get(item.page)
    if (!pageId) return null
    return {
      label: item.label,
      target: { type: 'page' as const, pageId },
      ...(item.icon ? { icon: item.icon } : {}),
    }
  }
  const keepMenu = (key: string | null) => (key && (publishedMenus.has(key) || includeContent) ? key : null)
  publishPart(ctx, actor, 'header', {
    schemaVersion: 1,
    style: kit.look.header.style,
    menuKey: kit.look.header.menuKey,
    cta: kit.look.header.cta ? targetOf(kit.look.header.cta) : null,
    utility: kit.look.header.utility ? targetOf(kit.look.header.utility) : null,
    appearance: kit.look.header.appearance,
    overHero: kit.look.header.overHero,
  })
  const footer = kit.look.footer
  publishPart(ctx, actor, 'footer', {
    schemaVersion: 1,
    text: richTextFromParagraphs(footer.paragraphs),
    contact: footer.contact,
    social: footer.social,
    legalMenuKey: keepMenu(footer.legalMenuKey),
    charityNumber: footer.charityNumber,
    appearance: footer.appearance,
    layout: footer.layout,
    tagline: footer.tagline,
    contactTitle: footer.contactTitle,
    linksTitle: footer.linksTitle,
    linksMenuKey: keepMenu(footer.linksMenuKey),
    legalText: footer.legalText,
  })
  const banner = kit.content.banner
  if (includeContent && banner && adminUrl) {
    const url = banner.link?.url === '@adminUrl' ? adminUrl : banner.link?.url
    publishPart(ctx, actor, 'banner', {
      schemaVersion: 1,
      enabled: banner.enabled,
      message: banner.message,
      link: banner.link && url ? { label: banner.link.label, target: { type: 'url' as const, url } } : null,
      tone: banner.tone,
    })
  }

  const logoId = mediaIds.get(kit.look.brand.logo.slice(1))
  if (!logoId) throw new Error(`Missing logo ${kit.look.brand.logo}.`)
  const brand = getBrand(ctx)
  const look = kit.look.brand
  editBrand(ctx, actor, brand.revision, {
    ...defaultBrandDoc(),
    tokens: look.tokens,
    ...(look.fonts ? { fonts: look.fonts } : {}),
    ...(look.shape ? { shape: look.shape } : {}),
    ...(look.customCss ? { customCss: look.customCss } : {}),
    theme: look.theme,
    menuStyle: look.menuStyle,
    logoMediaId: logoId,
  })
  publishBrand(ctx, actor, { note: 'Demo snapshot' })
  await drain(ctx, handlers, jobs.tries, jobs.message)
  return { drafts }
}
