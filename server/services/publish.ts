// Publishing and rollback. The filesystem renderer and symlink switch are behind ReleaseWriter
// (a no-op in tests that only care about the database). See ADR 0004, ADR 0005 and docs/08-hosting.md#publishing.
import { primaryHostOf } from './site-host'
import { and, desc, eq, inArray, isNotNull, ne } from 'drizzle-orm'
import { newId } from '../../shared/ids'
import { can } from '../../shared/roles'
import { brandPacks, jobs, pages, pluginSettings, plugins, redirects, releases, reviews, siteParts, sites, templates, versions, type PinnedPluginSettings, type ReleaseManifest } from '../db/schema'
import { applyPluginRegistry, effectiveBundleId } from './plugins/load'
import { aliasesFromRedirects, collectLinkedPageIds, pageIdByPath, pathAliases } from '../../shared/internal-links'
import { migratePageDoc } from '../../shared/page'
import { migrateSitePartDoc } from '../../shared/site-parts'
import { audit } from './audit'
import { inTx, iso, viaOf, type ActingAs, type ServiceCtx } from './context'
import { AppError, forbidden, notFound } from './errors'
import { enqueueJob, type Job, type JobHandler } from './jobs'
import { listPublishJobs, markJobsDone, markJobsFailed, markJobsMerged, setJobPayload } from '../repos/publish-jobs'
import { notify, usersWithRoles } from './notify'
import { isReviewPublishPayload } from './publish-status'
import { requirePage } from './pages'
import { restingState } from '../../shared/workflow'
import { loadReviewTarget, requireReview, setTargetState } from './reviews'
import { getOrCreateBrand, readBrandDoc } from './brand'
import { readTemplateDoc, requireTemplate } from './templates'
import { assertMayStartSitePartWrite, assertMayUnpublishSitePart } from './policy/site-part-write'
import { requireSitePart } from './site-parts'
import { restoreComponentCss, restoreComponentGlass, stampComponentCss } from './components'
import { readSettings } from '../../shared/settings'
import { searchTargetOf } from './render'
import { runningAppVersion } from './app-version'
import { noteSitePublished } from './site-published'
import { pageListPageIds } from './render'

export interface WriteReleaseInput {
  ctx: ServiceCtx
  releaseId: string
  previousReleaseId: string | null
  manifest: ReleaseManifest
  changedPageIds: string[]
  changedSitePartIds: string[]
  removedPaths: string[]
}

export interface ReleaseWriter {
  /** Render the changed pages into a new release folder (hard-link copy of the previous one). */
  writeRelease(input: WriteReleaseInput): Promise<void> | void
  /** Point `current` at a release folder. */
  switchCurrent(releaseId: string): Promise<void> | void
  /** Rewrite sitemap, robots and redirects after the database pointers are updated. */
  refreshMaps?(ctx: ServiceCtx, releaseId: string): Promise<void> | void
}

export const noopReleaseWriter: ReleaseWriter = {
  writeRelease() {},
  switchCurrent() {},
}

export const EMPTY_MANIFEST: ReleaseManifest = { pages: {}, siteParts: {}, templates: {}, brandVersionId: null, theme: 'default', bundleId: 'dev' }

export function currentRelease(ctx: ServiceCtx) {
  return ctx.db
    .select()
    .from(releases)
    .where(and(eq(releases.siteId, ctx.siteId), eq(releases.state, 'live')))
    .orderBy(desc(releases.createdAt))
    .get()
}

export function listReleases(ctx: ServiceCtx) {
  return ctx.db.select().from(releases).where(eq(releases.siteId, ctx.siteId)).orderBy(desc(releases.createdAt)).limit(50).all()
}

interface PublishPayload {
  reviewId?: string
  /** Other review publishes merged into this job. Each change still publishes once. */
  reviewIds?: string[]
  /** Job ids absorbed into this run. Completed with this job. */
  mergedJobIds?: string[]
  unpublishPageId?: string
  unpublishSitePartId?: string
  redirectTo?: string | null
  /** settings: a settings save. plugins: enable, disable, upgrade, uninstall, owner approval, or plugin settings. components: section CSS. request: rebuild_site. upgrade: the running app version changed. */
  rebuild?: 'settings' | 'plugins' | 'components' | 'request' | 'upgrade'
  /** The app version an upgrade rebuild stamps on the new release. Other rebuilds stamp the version that runs the job. */
  renderedWith?: string
  /** Live page ids recorded when a plugin rebuild was queued. The worker re-reads live pages when it runs. */
  pageIds?: string[]
}

/** The publish job. One at a time (publish lane). */
export function createPublishHandler(writer: ReleaseWriter = noopReleaseWriter): JobHandler {
  return {
    async run(ctx, job) {
      const payload = job.payload as PublishPayload
      // A settings save, a plugin change, section CSS, or rebuild_site re-renders the live site. It is not a review or an unpublish.
      if (isSiteRebuild(payload.rebuild)) {
        if (!currentRelease(ctx)) return {}
        const result = await rebuildPublishedSite(ctx, writer, 'system', payload.renderedWith)
        audit(ctx, 'system', 'site.rebuilt', { type: 'site', id: ctx.siteId }, rebuiltDetails(payload))
        return { releaseId: result.releaseId }
      }
      const prev = currentRelease(ctx)
      const manifest: ReleaseManifest = structuredClone(prev?.manifest ?? EMPTY_MANIFEST)
      const releaseId = newId('release', ctx.now().getTime())
      let review: ReturnType<typeof requireReview> | null = null
      let changedPageIds: string[] = []
      const changedSitePartIds: string[] = []
      const removedPaths: string[] = []
      let purgeTags: string[] | null = null
      const previousManifest = prev?.manifest ?? EMPTY_MANIFEST

      const merged = payload.reviewId || payload.reviewIds?.length ? takeQueuedReviewPublishes(ctx, job) : { reviews: [] as ReturnType<typeof requireReview>[], jobIds: [] as string[] }
      const batchReviews = merged.reviews
      if (batchReviews.length) {
        const applied = applyReviewBatch(ctx, batchReviews, manifest, previousManifest)
        review = batchReviews[0]!
        changedPageIds = applied.changedPageIds
        changedSitePartIds.push(...applied.changedSitePartIds)
        removedPaths.push(...applied.removedPaths)
        purgeTags = applied.purgeTags
        payload.reviewIds = batchReviews.map((row) => row.id)
        payload.mergedJobIds = merged.jobIds
        setJobPayload(ctx.db, job.id, payload as unknown as Record<string, unknown>)
      } else if (payload.unpublishPageId) {
        const entry = manifest.pages[payload.unpublishPageId]
        if (entry) removedPaths.push(entry.path)
        const inbound = pagesLinkingTo(ctx, previousManifest, payload.unpublishPageId)
        delete manifest.pages[payload.unpublishPageId]
        changedPageIds = uniqueIds([payload.unpublishPageId, ...inbound.pageIds])
        purgeTags = inbound.viaShell ? ['shell'] : uniqueIds([payload.unpublishPageId, ...inbound.pageIds]).map((id) => `page-${id}`)
        const listed = includeListPages(ctx, manifest, changedPageIds, purgeTags)
        changedPageIds = listed.ids
        purgeTags = listed.tags
      } else if (payload.unpublishSitePartId) {
        delete manifest.siteParts[payload.unpublishSitePartId]
        changedSitePartIds.push(payload.unpublishSitePartId)
        changedPageIds = Object.keys(manifest.pages)
        purgeTags = ['shell']
      } else {
        throw new Error('Publish job has nothing to do.')
      }

      // Parts made live at setup (the starter menu and footer) join the first release, and any later one that lacks them.
      const missingParts = ctx.db
        .select({ id: siteParts.id, versionId: siteParts.publishedVersionId })
        .from(siteParts)
        .where(and(eq(siteParts.siteId, ctx.siteId), isNotNull(siteParts.publishedVersionId)))
        .all()
        .filter((p) => !manifest.siteParts[p.id] && p.id !== payload.unpublishSitePartId)
      if (missingParts.length) {
        for (const p of missingParts) manifest.siteParts[p.id] = p.versionId!
        changedSitePartIds.push(...missingParts.map((p) => p.id))
        changedPageIds = uniqueIds([...changedPageIds, ...Object.keys(manifest.pages)])
        purgeTags = ['shell']
      }

      stampTemplates(ctx, manifest, batchReviews.filter((row) => row.targetType === 'template').map((row) => ({ id: row.targetId, versionId: row.versionId })))
      stampLinkedPageIds(ctx, manifest, previousManifest)
      // Compare only pluginBundleId. Absence means no plugins. Do not compare bundleId (historical value 'dev').
      const bundleChanged = syncPluginBundleId(ctx, manifest)
      const settingsChanged = stampPluginSettings(ctx, manifest)
      const glassChanged = stampGlassToggle(ctx, manifest)
      if (stampComponentCss(ctx, manifest) || settingsChanged || bundleChanged || glassChanged) {
        changedPageIds = uniqueIds([...changedPageIds, ...Object.keys(manifest.pages)])
        purgeTags = ['shell']
      }
      if (searchTargetOf(ctx, previousManifest) !== searchTargetOf(ctx, manifest)) {
        changedPageIds = uniqueIds([...changedPageIds, ...Object.keys(manifest.pages)])
        purgeTags = ['shell']
      }

      manifest.renderedWith = runningAppVersion()
      ctx.db
        .insert(releases)
        .values({ id: releaseId, siteId: ctx.siteId, kind: 'publish', state: 'building', manifest, createdBy: job.createdBy ?? 'system', reviewId: review?.id ?? null, selfApproved: review?.selfApproved ?? false, createdAt: iso(ctx) })
        .run()
      try {
        await writer.writeRelease({ ctx, releaseId, previousReleaseId: prev?.id ?? null, manifest, changedPageIds, changedSitePartIds, removedPaths })
        await writer.switchCurrent(releaseId)
      } catch (error) {
        ctx.db.update(releases).set({ state: 'failed', error: error instanceof Error ? error.message : String(error), finishedAt: iso(ctx) }).where(eq(releases.id, releaseId)).run()
        throw error
      }

      inTx(ctx, () => {
        if (prev) ctx.db.update(releases).set({ state: 'superseded' }).where(eq(releases.id, prev.id)).run()
        ctx.db.update(releases).set({ state: 'live', finishedAt: iso(ctx) }).where(eq(releases.id, releaseId)).run()
        if (payload.unpublishSitePartId) {
          const part = requireSitePart(ctx, payload.unpublishSitePartId)
          ctx.db
            .update(siteParts)
            .set({ publishedVersionId: null, workflowState: 'unpublished', wasUnpublished: true, updatedAt: iso(ctx) })
            .where(eq(siteParts.id, part.id))
            .run()
          audit(ctx, 'system', 'site_part.unpublished', { type: 'site_part', id: part.id }, { releaseId })
          enqueuePurge(ctx, ['shell'])
          return
        }
        if (batchReviews.length) {
          finishReviewBatch(ctx, batchReviews, releaseId, purgeTags)
          if (payload.mergedJobIds?.length) markJobsDone(ctx.db, payload.mergedJobIds, { releaseId, mergedInto: job.id }, iso(ctx))
          return
        }
        const pageId = payload.unpublishPageId!
        const page = requirePage(ctx, pageId)
        ctx.db
          .update(pages)
          .set({ publishedVersionId: null, publishedPath: null, workflowState: 'unpublished', wasUnpublished: true, updatedAt: iso(ctx) })
          .where(eq(pages.id, pageId))
          .run()
        if (payload.redirectTo && page.publishedPath) addRedirect(ctx, page.publishedPath, payload.redirectTo, 'unpublish')
        audit(ctx, 'system', 'page.unpublished', { type: 'page', id: pageId }, { releaseId })
        enqueuePurge(ctx, purgeTags ?? [`page-${pageId}`])
      })
      noteSitePublished(ctx)
      // Maps were written during writeRelease; refresh so slug-change and unpublish redirects are included.
      try {
        await writer.refreshMaps?.(ctx, releaseId)
      } catch (error) {
        console.error(JSON.stringify({ level: 'error', msg: 'release.refreshMaps', releaseId, error: String(error) }))
      }
      return { releaseId }
    },

    onFinalFailure(ctx, job: Job, error) {
      const payload = job.payload as PublishPayload
      const message = error instanceof Error ? error.message : String(error)
      inTx(ctx, () => {
        if (isSiteRebuild(payload.rebuild)) {
          notify(ctx, usersWithRoles(ctx, ['admin']), 'publish_failed', `Publishing failed: ${message}`, { type: 'site', id: ctx.siteId })
        } else if (payload.reviewId || payload.reviewIds?.length) {
          failReviewBatch(ctx, payload, message)
        } else if (payload.unpublishPageId) {
          ctx.db.update(pages).set({ workflowState: 'published', updatedAt: iso(ctx) }).where(eq(pages.id, payload.unpublishPageId)).run()
        } else if (payload.unpublishSitePartId) {
          ctx.db.update(siteParts).set({ workflowState: 'published', updatedAt: iso(ctx) }).where(eq(siteParts.id, payload.unpublishSitePartId)).run()
        }
        audit(ctx, 'system', 'publish.failed', undefined, { jobId: job.id, error: message })
      })
    },
  }
}

function addRedirect(ctx: ServiceCtx, fromPath: string, toPath: string, source: 'manual' | 'slug_change' | 'unpublish') {
  const existing = ctx.db.select().from(redirects).where(and(eq(redirects.siteId, ctx.siteId), eq(redirects.fromPath, fromPath))).get()
  if (existing) ctx.db.update(redirects).set({ toPath, source }).where(eq(redirects.id, existing.id)).run()
  else ctx.db.insert(redirects).values({ id: newId('redirect', ctx.now().getTime()), siteId: ctx.siteId, fromPath, toPath, statusCode: 301, source, createdAt: iso(ctx) }).run()
}

/** Take a page offline. Same right as editing it; a person, the assistant and an agent token are all held to it. */
export function unpublishPage(ctx: ServiceCtx, actor: ActingAs, pageId: string, redirectTo?: string | null, basis?: string) {
  if (!can(actor, 'page.unpublish')) throw forbidden()
  return enqueueUnpublish(ctx, actor, pageId, redirectTo ?? null, basis)
}

/**
 * Same job as unpublishPage, without the page.unpublish gate.
 * Undo of a first publish_page calls this: the undoer was already authorized as that publish (page.edit).
 * An editor can publish, so they can undo that publish and take the page offline.
 */
export function takePageOffline(ctx: ServiceCtx, actor: ActingAs, pageId: string, basis: string) {
  return enqueueUnpublish(ctx, actor, pageId, null, basis)
}

/** Take a site part out of the live release. A header needs the design right. Any other part needs the content right. */
export function unpublishSitePart(ctx: ServiceCtx, actor: ActingAs, id: string, basis?: string) {
  assertMayStartSitePartWrite(actor)
  return inTx(ctx, () => {
    const part = requireSitePart(ctx, id)
    assertMayUnpublishSitePart(actor, part.kind)
    if (!part.publishedVersionId) throw new AppError('invalid_state', "This site part isn't live.")
    if (part.workflowState === 'approved') throw new AppError('invalid_state', 'This is being published. Try again in a moment.')
    const jobId = enqueueJob(ctx, 'publish', { unpublishSitePartId: id }, { createdBy: actor.id })
    ctx.db.update(siteParts).set({ workflowState: 'approved', updatedAt: iso(ctx) }).where(eq(siteParts.id, id)).run()
    audit(ctx, actor, 'site_part.unpublish_requested', { type: 'site_part', id }, { jobId, via: viaOf(actor), ...(basis ? { basis } : {}) })
    return { jobId }
  })
}

function enqueueUnpublish(ctx: ServiceCtx, actor: ActingAs, pageId: string, redirectTo: string | null, basis?: string) {
  return inTx(ctx, () => {
    const page = requirePage(ctx, pageId)
    if (!page.publishedVersionId) throw new AppError('invalid_state', "This page isn't live.")
    if (page.workflowState === 'approved') throw new AppError('invalid_state', 'This page is being published. Try again in a moment.')
    if (page.isSystem) throw new AppError('invalid_state', "System pages can't be taken offline.")
    const jobId = enqueueJob(ctx, 'publish', { unpublishPageId: pageId, redirectTo }, { createdBy: actor.id })
    ctx.db.update(pages).set({ workflowState: 'approved', updatedAt: iso(ctx) }).where(eq(pages.id, pageId)).run()
    audit(ctx, actor, 'page.unpublish_requested', { type: 'page', id: pageId }, { jobId, redirectTo, via: viaOf(actor), ...(basis ? { basis } : {}) })
    return { jobId }
  })
}

/**
 * Emergency site rollback: switch to an earlier release AND reset the database "published" pointers
 * to that release's manifest. Admin only, reason required, no second approver. ADR 0005.
 */
export async function rollbackSite(ctx: ServiceCtx, actor: ActingAs, targetReleaseId: string, reason: string, writer: ReleaseWriter = noopReleaseWriter) {
  if (!can(actor, 'site.rollback')) throw forbidden('You can\'t roll back the whole site.')
  if (!reason.trim()) throw new AppError('validation_failed', 'Say why you are rolling back.', [{ path: 'reason', message: 'Needed.' }])
  const target = ctx.db.select().from(releases).where(and(eq(releases.id, targetReleaseId), eq(releases.siteId, ctx.siteId))).get()
  if (!target) throw notFound('That release')
  if (target.state !== 'superseded' && target.state !== 'live') throw new AppError('invalid_state', "That release can't be rolled back to.")
  const prev = currentRelease(ctx)
  if (prev?.id === target.id) throw new AppError('invalid_state', 'That release is already live.')

  await writer.switchCurrent(target.id)

  let pluginsChanged = false
  const result = inTx(ctx, () => {
    const id = newId('release', ctx.now().getTime())
    if (prev) ctx.db.update(releases).set({ state: 'superseded' }).where(eq(releases.id, prev.id)).run()
    ctx.db
      .insert(releases)
      .values({ id, siteId: ctx.siteId, kind: 'rollback', state: 'live', manifest: target.manifest, createdBy: actor.id, rolledBackTo: target.id, reason, createdAt: iso(ctx), finishedAt: iso(ctx) })
      .run()

    const all = ctx.db.select().from(pages).where(eq(pages.siteId, ctx.siteId)).all()
    for (const page of all) {
      const entry = target.manifest.pages[page.id]
      const settled = page.workflowState === 'published' || page.workflowState === 'unpublished' || page.workflowState === 'draft'
      if (entry) {
        ctx.db
          .update(pages)
          .set({ publishedVersionId: entry.versionId, publishedPath: entry.path, wasUnpublished: false, workflowState: settled ? 'published' : page.workflowState, updatedAt: iso(ctx) })
          .where(eq(pages.id, page.id))
          .run()
      } else if (page.publishedVersionId) {
        ctx.db
          .update(pages)
          .set({ publishedVersionId: null, publishedPath: null, wasUnpublished: true, workflowState: settled ? 'unpublished' : page.workflowState, updatedAt: iso(ctx) })
          .where(eq(pages.id, page.id))
          .run()
      }
    }
    for (const part of ctx.db.select().from(siteParts).where(eq(siteParts.siteId, ctx.siteId)).all()) {
      const versionId = target.manifest.siteParts[part.id] ?? null
      if (versionId === part.publishedVersionId) continue
      const settled = part.workflowState === 'published' || part.workflowState === 'unpublished' || part.workflowState === 'draft'
      const state = settled ? (versionId ? 'published' : 'draft') : part.workflowState
      ctx.db.update(siteParts).set({ publishedVersionId: versionId, workflowState: state, updatedAt: iso(ctx) }).where(eq(siteParts.id, part.id)).run()
    }
    const pack = ctx.db.select().from(brandPacks).where(eq(brandPacks.siteId, ctx.siteId)).get()
    if (pack) {
      const versionId = target.manifest.brandVersionId ?? null
      if (versionId !== pack.publishedVersionId) {
        const settled = pack.workflowState === 'published' || pack.workflowState === 'unpublished' || pack.workflowState === 'draft'
        const state = settled ? (versionId ? 'published' : 'draft') : pack.workflowState
        ctx.db.update(brandPacks).set({ publishedVersionId: versionId, workflowState: state, updatedAt: iso(ctx) }).where(eq(brandPacks.id, pack.id)).run()
      }
    }
    if (target.manifest.templates) {
      for (const row of ctx.db.select().from(templates).where(eq(templates.siteId, ctx.siteId)).all()) {
        const versionId = target.manifest.templates[row.id] ?? null
        if (versionId === row.publishedVersionId) continue
        const settled = row.workflowState === 'published' || row.workflowState === 'unpublished' || row.workflowState === 'draft'
        const state = settled ? (versionId ? 'published' as const : 'draft' as const) : row.workflowState
        const label = versionId ? (pageTypeLabel(ctx, versionId) ?? row.label) : row.label
        ctx.db.update(templates).set({ publishedVersionId: versionId, label, workflowState: state, updatedAt: iso(ctx) }).where(eq(templates.id, row.id)).run()
      }
    }
    if (target.manifest.pluginSettings) pluginsChanged = restorePluginSettings(ctx, actor, target.manifest.pluginSettings)
    if (target.manifest.componentCss) {
      restoreComponentCss(ctx, actor, target.manifest.componentCss)
      restoreComponentGlass(ctx, actor, target.manifest.componentGlass ?? {})
      restoreGlassToggle(ctx, target.manifest.glass?.enabled === true)
    }
    audit(ctx, actor, 'site.rolled_back', { type: 'release', id: target.id }, { newReleaseId: id, reason })
    enqueuePurge(ctx, ['shell'])
    notify(ctx, usersWithRoles(ctx, ['admin']), 'emergency_rollback', `The site was rolled back by an admin: ${reason}`, { type: 'release', id })
    return { releaseId: id }
  })
  noteSitePublished(ctx)
  // The release folder already has the pinned CSS; reload the runtimes so the next publish renders with it too.
  if (pluginsChanged) await applyPluginRegistry(ctx)
  return result
}

/** Pages that have a live version, for sitemaps and checks. */
export function livePages(ctx: ServiceCtx) {
  return ctx.db
    .select({ id: pages.id, path: pages.publishedPath, versionId: pages.publishedVersionId })
    .from(pages)
    .where(and(eq(pages.siteId, ctx.siteId), isNotNull(pages.publishedVersionId), ne(pages.workflowState, 'unpublished')))
    .all()
}

const SITE_REBUILDS = new Set<string>(['settings', 'plugins', 'components', 'request', 'upgrade'])

function rebuiltDetails(payload: PublishPayload): Record<string, unknown> {
  return payload.renderedWith ? { reason: payload.rebuild, renderedWith: payload.renderedWith } : { reason: payload.rebuild }
}

/** True while an upgrade re-render is queued or running. A failed job is not waiting, so the next start can queue again. */
export function upgradeRebuildWaiting(ctx: ServiceCtx): boolean {
  return ctx.db
    .select({ payload: jobs.payload })
    .from(jobs)
    .where(and(eq(jobs.siteId, ctx.siteId), eq(jobs.kind, 'publish'), inArray(jobs.state, ['queued', 'running'])))
    .all()
    .some((job) => (job.payload as { rebuild?: string }).rebuild === 'upgrade')
}

function isSiteRebuild(rebuild: string | undefined): boolean {
  return rebuild !== undefined && SITE_REBUILDS.has(rebuild)
}

/**
 * Queue a re-render of the live site. One queued request is enough: the worker reads the live versions when it runs.
 * Returns false when that job is already waiting. Refuses when the site has never been published.
 */
export function queueRequestedRebuild(ctx: ServiceCtx, actor: ActingAs): boolean {
  if (!currentRelease(ctx)) throw new AppError('invalid_state', 'This site has never been published, so there is nothing to re-render.')
  const waiting = ctx.db
    .select({ payload: jobs.payload })
    .from(jobs)
    .where(and(eq(jobs.siteId, ctx.siteId), eq(jobs.kind, 'publish'), eq(jobs.state, 'queued')))
    .all()
  if (waiting.some((job) => (job.payload as { rebuild?: string }).rebuild === 'request')) return false
  enqueueJob(ctx, 'publish', { rebuild: 'request' }, { createdBy: actor.id })
  return true
}

/** Queue a full re-render of every live page. Does not run the publish worker. Purge happens when that job runs. */
export function queuePluginRebuild(ctx: ServiceCtx, actor: ActingAs | 'system'): string[] {
  const pageIds = livePages(ctx).map((page) => page.id)
  enqueueJob(ctx, 'publish', { rebuild: 'plugins', pageIds }, { createdBy: actor === 'system' ? 'system' : actor.id })
  return pageIds
}

/**
 * Stamp pluginBundleId when at least one plugin is enabled. Missing means no plugins.
 * Returns true when the value changed. Callers then re-render every page and purge shell.
 * Never compare the historical bundleId field.
 */
export function syncPluginBundleId(ctx: ServiceCtx, manifest: ReleaseManifest): boolean {
  const rows = ctx.db
    .select({ pluginId: plugins.pluginId, version: plugins.version, contentHash: plugins.contentHash })
    .from(plugins)
    .where(and(eq(plugins.siteId, ctx.siteId), eq(plugins.status, 'enabled')))
    .all()
  const next = rows.length ? effectiveBundleId(rows) : ''
  const prev = manifest.pluginBundleId ?? ''
  if (next) manifest.pluginBundleId = next
  else delete manifest.pluginBundleId
  return prev !== next
}

/**
 * Pin each enabled plugin's site settings and CSS on the release, like brandVersionId, so a rollback can put them back.
 * Returns true when they differ from the previous release's pin; then every page is re-rendered so the release matches
 * its pin. A previous release without a pin (made before this field) counts as unchanged.
 */
export function stampPluginSettings(ctx: ServiceCtx, manifest: ReleaseManifest): boolean {
  const enabled = ctx.db
    .select({ pluginId: plugins.pluginId })
    .from(plugins)
    .where(and(eq(plugins.siteId, ctx.siteId), eq(plugins.status, 'enabled')))
    .all()
    .map((row) => row.pluginId)
    .sort()
  const saved = new Map(ctx.db.select().from(pluginSettings).where(eq(pluginSettings.siteId, ctx.siteId)).all().map((row) => [row.pluginId, row]))
  const next: Record<string, PinnedPluginSettings> = {}
  for (const pluginId of enabled) {
    const row = saved.get(pluginId)
    const doc = row?.doc && typeof row.doc === 'object' && !Array.isArray(row.doc) ? row.doc : {}
    next[pluginId] = { doc, css: row?.css || null }
  }
  const prev = manifest.pluginSettings
  manifest.pluginSettings = next
  return prev !== undefined && JSON.stringify(prev) !== JSON.stringify(next)
}

/** Put plugin_settings back to a release's pin. Plugins the pin does not name keep their settings. Inside a transaction. */
function restorePluginSettings(ctx: ServiceCtx, actor: ActingAs, pin: Record<string, PinnedPluginSettings>): boolean {
  let changed = false
  for (const [pluginId, want] of Object.entries(pin)) {
    const where = and(eq(pluginSettings.siteId, ctx.siteId), eq(pluginSettings.pluginId, pluginId))
    const row = ctx.db.select().from(pluginSettings).where(where).get()
    const doc = row?.doc && typeof row.doc === 'object' && !Array.isArray(row.doc) ? row.doc : {}
    if (JSON.stringify(doc) === JSON.stringify(want.doc) && (row?.css || null) === want.css) continue
    changed = true
    if (row) ctx.db.update(pluginSettings).set({ doc: want.doc, css: want.css, updatedAt: iso(ctx), updatedBy: actor.id }).where(where).run()
    else ctx.db.insert(pluginSettings).values({ siteId: ctx.siteId, pluginId, doc: want.doc, css: want.css, updatedAt: iso(ctx), updatedBy: actor.id }).run()
  }
  return changed
}

/**
 * Rebuild every live page into a new release. Used after restore, for rebuild_site, and after an upgrade.
 * `renderedWith` is the app version stamped on the new release. Omitted, the version that runs this job is used.
 * A rollback copies the target release's stamp instead: those files were not rendered again.
 */
export async function rebuildPublishedSite(ctx: ServiceCtx, writer: ReleaseWriter, actor: ActingAs | 'system' = 'system', renderedWith?: string) {
  const prev = currentRelease(ctx)
  const manifest: ReleaseManifest = structuredClone(prev?.manifest ?? EMPTY_MANIFEST)
  for (const page of ctx.db.select().from(pages).where(eq(pages.siteId, ctx.siteId)).all()) {
    if (page.deletedAt || !page.publishedVersionId || !page.publishedPath || page.workflowState === 'unpublished') {
      delete manifest.pages[page.id]
      continue
    }
    const keptType = prev?.manifest.pages[page.id]?.pageType
    manifest.pages[page.id] = { versionId: page.publishedVersionId, path: page.publishedPath, pageType: keptType ?? page.template }
  }
  for (const part of ctx.db.select().from(siteParts).where(eq(siteParts.siteId, ctx.siteId)).all()) {
    if (part.publishedVersionId) manifest.siteParts[part.id] = part.publishedVersionId
    else delete manifest.siteParts[part.id]
  }
  const pack = ctx.db.select().from(brandPacks).where(eq(brandPacks.siteId, ctx.siteId)).get()
  manifest.brandVersionId = pack?.publishedVersionId ?? null
  stampTemplates(ctx, manifest)
  stampLinkedPageIds(ctx, manifest, prev?.manifest)
  syncPluginBundleId(ctx, manifest)
  stampPluginSettings(ctx, manifest)
  stampComponentCss(ctx, manifest)
  stampGlassToggle(ctx, manifest)
  manifest.renderedWith = renderedWith || runningAppVersion()
  const releaseId = newId('release', ctx.now().getTime())
  const changedPageIds = Object.keys(manifest.pages)
  const createdBy = actor === 'system' ? 'system' : actor.id
  ctx.db
    .insert(releases)
    .values({ id: releaseId, siteId: ctx.siteId, kind: 'full_render', state: 'building', manifest, createdBy, reviewId: null, selfApproved: false, createdAt: iso(ctx) })
    .run()
  try {
    await writer.writeRelease({ ctx, releaseId, previousReleaseId: prev?.id ?? null, manifest, changedPageIds, changedSitePartIds: Object.keys(manifest.siteParts), removedPaths: [] })
    await writer.switchCurrent(releaseId)
  } catch (error) {
    ctx.db
      .update(releases)
      .set({ state: 'failed', error: error instanceof Error ? error.message : String(error), finishedAt: iso(ctx) })
      .where(eq(releases.id, releaseId))
      .run()
    throw error
  }
  inTx(ctx, () => {
    if (prev) ctx.db.update(releases).set({ state: 'superseded' }).where(eq(releases.id, prev.id)).run()
    ctx.db.update(releases).set({ state: 'live', finishedAt: iso(ctx) }).where(eq(releases.id, releaseId)).run()
    enqueuePurge(ctx, ['shell'])
  })
  noteSitePublished(ctx)
  try {
    await writer.refreshMaps?.(ctx, releaseId)
  } catch (error) {
    console.error(JSON.stringify({ level: 'error', msg: 'release.refreshMaps', releaseId, error: String(error) }))
  }
  return { releaseId, pages: changedPageIds.length }
}



function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)]
}

type ReviewRow = ReturnType<typeof requireReview>

interface AppliedBatch {
  changedPageIds: string[]
  changedSitePartIds: string[]
  removedPaths: string[]
  purgeTags: string[] | null
}

/** This job's review, plus every other queued review publish on the site. Unpublish and rebuild jobs stay separate. */
function takeQueuedReviewPublishes(ctx: ServiceCtx, job: Job): { reviews: ReviewRow[]; jobIds: string[] } {
  const payload = job.payload as PublishPayload
  const ids = uniqueIds([...(payload.reviewIds ?? []), ...(payload.reviewId ? [payload.reviewId] : [])])
  const extraJobs = listPublishJobs(ctx.db, ctx.siteId, ['queued', 'running']).filter((row) => {
    if (row.id === job.id) return false
    const extraPayload = row.payload as PublishPayload & { mergedInto?: string }
    if (extraPayload.mergedInto === job.id) return true
    return row.state === 'queued' && isReviewPublishPayload(row.payload) && !extraPayload.mergedInto
  })
  for (const extra of extraJobs) {
    const extraPayload = extra.payload as PublishPayload
    if (extraPayload.reviewId) ids.push(extraPayload.reviewId)
    if (extraPayload.reviewIds) ids.push(...extraPayload.reviewIds)
  }
  const fresh = extraJobs.filter((row) => (row.payload as { mergedInto?: string }).mergedInto !== job.id).map((row) => row.id)
  const leaseUntil = job.leaseUntil ?? new Date(ctx.now().getTime() + 5 * 60_000).toISOString()
  markJobsMerged(ctx.db, fresh, job.id, leaseUntil)
  const reviewsOut: ReviewRow[] = []
  for (const id of uniqueIds(ids)) {
    const review = requireReview(ctx, id)
    if (review.state === 'published') continue
    if (review.state !== 'approved') throw new Error(`Review ${review.id} is ${review.state}, not approved.`)
    reviewsOut.push(review)
  }
  return { reviews: reviewsOut, jobIds: extraJobs.map((row) => row.id) }
}

function applyReviewBatch(ctx: ServiceCtx, batch: ReviewRow[], manifest: ReleaseManifest, previousManifest: ReleaseManifest): AppliedBatch {
  let changedPageIds: string[] = []
  const changedSitePartIds: string[] = []
  const removedPaths: string[] = []
  let purgeTags: string[] | null = null
  for (const review of batch) {
    const one = applyOneReview(ctx, review, manifest, previousManifest)
    changedPageIds = uniqueIds([...changedPageIds, ...one.changedPageIds])
    changedSitePartIds.push(...one.changedSitePartIds)
    removedPaths.push(...one.removedPaths)
    purgeTags = mergePurgeTags(purgeTags, one.purgeTags)
  }
  return { changedPageIds, changedSitePartIds, removedPaths, purgeTags }
}

function mergePurgeTags(current: string[] | null, next: string[] | null): string[] | null {
  if (!next) return current
  if (!current) return next
  if (current.includes('shell') || next.includes('shell')) return ['shell']
  return uniqueIds([...current, ...next])
}

function applyOneReview(ctx: ServiceCtx, review: ReviewRow, manifest: ReleaseManifest, previousManifest: ReleaseManifest): AppliedBatch {
  if (review.targetType === 'page') return applyPageReview(ctx, review, manifest, previousManifest)
  if (review.targetType === 'site_part') {
    requireSitePart(ctx, review.targetId)
    manifest.siteParts[review.targetId] = review.versionId
    return { changedPageIds: Object.keys(manifest.pages), changedSitePartIds: [review.targetId], removedPaths: [], purgeTags: ['shell'] }
  }
  if (review.targetType === 'brand') {
    const pack = getOrCreateBrand(ctx)
    if (pack.id !== review.targetId) throw new Error('Unknown brand pack')
    manifest.brandVersionId = review.versionId
    manifest.theme = readBrandDoc(ctx, pack, review.versionId).theme
    return { changedPageIds: Object.keys(manifest.pages), changedSitePartIds: [], removedPaths: [], purgeTags: ['shell'] }
  }
  if (review.targetType === 'template') {
    requireTemplate(ctx, review.targetId)
    return { changedPageIds: [], changedSitePartIds: [], removedPaths: [], purgeTags: [] }
  }
  throw new Error(`Publishing ${review.targetType} is not built yet.`)
}

function applyPageReview(ctx: ServiceCtx, review: ReviewRow, manifest: ReleaseManifest, previousManifest: ReleaseManifest): AppliedBatch {
  const page = requirePage(ctx, review.targetId)
  const removedPaths: string[] = []
  const oldPath = manifest.pages[page.id]?.path
  if (oldPath && oldPath !== page.path) removedPaths.push(oldPath)
  const nextTitle = pageTitleOf(ctx, review.versionId) ?? page.title
  const identityChanged = pageIdentityChanged(ctx, previousManifest, page.id, { path: page.path, title: nextTitle })
  manifest.pages[page.id] = { versionId: review.versionId, path: page.path, pageType: page.template }
  let changedPageIds = [page.id]
  let purgeTags: string[] | null
  if (identityChanged) {
    const inbound = pagesLinkingTo(ctx, previousManifest, page.id)
    changedPageIds = uniqueIds([page.id, ...inbound.pageIds])
    purgeTags = inbound.viaShell ? ['shell'] : changedPageIds.map((id) => `page-${id}`)
  } else {
    purgeTags = [`page-${page.id}`]
  }
  const listed = includeListPages(ctx, manifest, changedPageIds, purgeTags)
  return { changedPageIds: listed.ids, changedSitePartIds: [], removedPaths, purgeTags: listed.tags }
}

function finishReviewBatch(ctx: ServiceCtx, batch: ReviewRow[], releaseId: string, purgeTags: string[] | null) {
  const byPerson = new Map<string, { lines: string[]; target: { type: string; id: string } }>()
  for (const review of batch) {
    const line = finishOneReview(ctx, review, releaseId)
    const bucket = byPerson.get(review.submittedBy) ?? { lines: [], target: { type: review.targetType, id: review.targetId } }
    bucket.lines.push(line)
    byPerson.set(review.submittedBy, bucket)
  }
  for (const [userId, bucket] of byPerson) {
    const message = bucket.lines.length === 1 ? bucket.lines[0]! : `These are live: ${bucket.lines.join(' ')}`
    notify(ctx, [userId], 'published', message, bucket.lines.length === 1 ? bucket.target : { type: 'site', id: ctx.siteId })
  }
  enqueuePurge(ctx, purgeTags?.length ? purgeTags : ['shell'])
}

function finishOneReview(ctx: ServiceCtx, review: ReviewRow, releaseId: string): string {
  ctx.db.update(reviews).set({ state: 'published' }).where(eq(reviews.id, review.id)).run()
  if (review.targetType === 'brand') {
    const pack = getOrCreateBrand(ctx)
    ctx.db.update(brandPacks).set({ publishedVersionId: review.versionId, workflowState: 'published', wasUnpublished: false, updatedAt: iso(ctx) }).where(eq(brandPacks.id, pack.id)).run()
    audit(ctx, 'system', 'brand.published', { type: 'brand', id: pack.id }, { releaseId, versionId: review.versionId, reviewId: review.id, selfApproved: review.selfApproved })
    return 'The new look is live. Every page is being updated.'
  }
  if (review.targetType === 'template') {
    const pack = requireTemplate(ctx, review.targetId)
    const doc = readTemplateDoc(ctx, pack, review.versionId)
    ctx.db.update(templates).set({ publishedVersionId: review.versionId, label: doc.label, workflowState: 'published', wasUnpublished: false, updatedAt: iso(ctx) }).where(eq(templates.id, pack.id)).run()
    audit(ctx, 'system', 'template.published', { type: 'template', id: pack.id }, { releaseId, versionId: review.versionId, reviewId: review.id, selfApproved: review.selfApproved })
    return `The ${doc.label} page type is live.`
  }
  if (review.targetType === 'site_part') {
    const part = requireSitePart(ctx, review.targetId)
    ctx.db.update(siteParts).set({ publishedVersionId: review.versionId, workflowState: 'published', wasUnpublished: false, updatedAt: iso(ctx) }).where(eq(siteParts.id, part.id)).run()
    audit(ctx, 'system', 'site_part.published', { type: 'site_part', id: part.id }, { releaseId, versionId: review.versionId, reviewId: review.id, selfApproved: review.selfApproved })
    return `The ${part.label.toLowerCase()} is live.`
  }
  const page = requirePage(ctx, review.targetId)
  ctx.db
    .update(pages)
    .set({ publishedVersionId: review.versionId, publishedPath: page.path, workflowState: 'published', wasUnpublished: false, updatedAt: iso(ctx) })
    .where(eq(pages.id, page.id))
    .run()
  ctx.db.delete(redirects).where(and(eq(redirects.siteId, ctx.siteId), eq(redirects.fromPath, page.path))).run()
  if (page.publishedPath && page.publishedPath !== page.path) addRedirect(ctx, page.publishedPath, page.path, 'slug_change')
  audit(ctx, 'system', 'page.published', { type: 'page', id: page.id }, { releaseId, versionId: review.versionId, reviewId: review.id, selfApproved: review.selfApproved })
  return `"${page.title}" is live.`
}

function failReviewBatch(ctx: ServiceCtx, payload: PublishPayload, message: string) {
  const ids = uniqueIds([...(payload.reviewIds ?? []), ...(payload.reviewId ? [payload.reviewId] : [])])
  for (const id of ids) {
    const review = requireReview(ctx, id)
    ctx.db.update(reviews).set({ state: 'failed', decisionComment: `Publish failed: ${message}` }).where(eq(reviews.id, review.id)).run()
    if (review.targetType === 'page' || review.targetType === 'site_part' || review.targetType === 'brand' || review.targetType === 'template') {
      const target = loadReviewTarget(ctx, review.targetType, review.targetId)
      setTargetState(ctx, target, restingState(target))
    }
    notify(ctx, [review.submittedBy, ...usersWithRoles(ctx, ['admin'])].filter(Boolean), 'publish_failed', `Publishing failed: ${message}`, { type: 'review', id: review.id })
  }
  if (payload.mergedJobIds?.length) markJobsFailed(ctx.db, payload.mergedJobIds, message, iso(ctx))
}

function enqueuePurge(ctx: ServiceCtx, tags: string[]) {
  const site = ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, ctx.siteId)).get()
  const withSearch = site && readSettings(site.settings).search.enabled && !tags.includes('search') ? [...tags, 'search'] : tags
  enqueueJob(ctx, 'purge_cache', { tags: withSearch })
}

/** Publishing or unpublishing any page redraws every live page that contains a Page list, and rewrites the folder feeds. */
function includeListPages(ctx: ServiceCtx, manifest: ReleaseManifest, ids: string[], tags: string[] | null): { ids: string[]; tags: string[] | null } {
  const next = uniqueIds([...ids, ...pageListPageIds(ctx, manifest)])
  const base = tags?.includes('shell') ? tags : next.map((id) => `page-${id}`)
  return { ids: next, tags: base.includes('feeds') ? base : [...base, 'feeds'] }
}

function siteOrigin(ctx: ServiceCtx): string | null {
  const host = primaryHostOf(ctx)
  return host ? `https://${host}` : null
}

function versionDoc(ctx: ServiceCtx, versionId: string): unknown {
  return ctx.db.select({ doc: versions.doc }).from(versions).where(eq(versions.id, versionId)).get()?.doc
}

function pageTitleOf(ctx: ServiceCtx, versionId: string): string | null {
  const raw = versionDoc(ctx, versionId)
  if (!raw) return null
  return migratePageDoc(raw, ctx.registry).title
}

function pageTypeLabel(ctx: ServiceCtx, versionId: string): string | null {
  const raw = versionDoc(ctx, versionId)
  if (!raw || typeof raw !== 'object' || !('label' in raw)) return null
  const label = (raw as { label?: unknown }).label
  return typeof label === 'string' ? label : null
}

function linkAliases(ctx: ServiceCtx, manifest: ReleaseManifest, previous?: ReleaseManifest | null): Map<string, string> {
  const aliases = previous ? pathAliases(previous.pages, manifest.pages) : new Map<string, string>()
  const rows = ctx.db.select({ fromPath: redirects.fromPath, toPath: redirects.toPath }).from(redirects).where(eq(redirects.siteId, ctx.siteId)).all()
  for (const [from, id] of aliasesFromRedirects(rows, pageIdByPath(manifest.pages))) {
    if (!aliases.has(from)) aliases.set(from, id)
  }
  return aliases
}

function stampLinkedPageIds(ctx: ServiceCtx, manifest: ReleaseManifest, previous?: ReleaseManifest | null) {
  const pagesMap = pageIdByPath(manifest.pages)
  const origin = siteOrigin(ctx)
  const aliases = linkAliases(ctx, manifest, previous)
  for (const entry of Object.values(manifest.pages)) {
    const raw = versionDoc(ctx, entry.versionId)
    entry.linkedPageIds = raw ? collectLinkedPageIds(migratePageDoc(raw, ctx.registry), pagesMap, origin, aliases) : []
  }
}

function stampTemplates(ctx: ServiceCtx, manifest: ReleaseManifest, overrides: { id: string; versionId: string }[] = []) {
  const next: Record<string, string> = {}
  for (const row of ctx.db.select().from(templates).where(eq(templates.siteId, ctx.siteId)).all()) {
    if (row.publishedVersionId) next[row.id] = row.publishedVersionId
  }
  for (const override of overrides) next[override.id] = override.versionId
  manifest.templates = next
}

function shellLinkedPageIds(ctx: ServiceCtx, manifest: ReleaseManifest): Set<string> {
  const pagesMap = pageIdByPath(manifest.pages)
  const origin = siteOrigin(ctx)
  const ids = new Set<string>()
  const parts = ctx.db.select().from(siteParts).where(eq(siteParts.siteId, ctx.siteId)).all()
  const loaded: { kind: string; key: string; doc: unknown }[] = []
  for (const part of parts) {
    const versionId = manifest.siteParts[part.id]
    if (!versionId) continue
    loaded.push({ kind: part.kind, key: part.key, doc: migrateSitePartDoc(part.kind, versionDoc(ctx, versionId)) })
  }
  const menus = Object.fromEntries(loaded.filter((p) => p.kind === 'menu').map((p) => [p.key, p.doc]))
  const header = loaded.find((p) => p.kind === 'header')
  const footer = loaded.find((p) => p.kind === 'footer')
  const banner = loaded.find((p) => p.kind === 'banner')

  const add = (doc: unknown) => {
    for (const id of collectLinkedPageIds(doc, pagesMap, origin)) ids.add(id)
  }
  // The renderer uses the header's menu, or the "main" menu if there is no header.
  const menuKey = (header?.doc as { menuKey?: string } | undefined)?.menuKey ?? 'main'
  if (menus[menuKey]) add(menus[menuKey])
  if (header) add(header.doc)
  if (footer) {
    add(footer.doc)
    const key = (footer.doc as { legalMenuKey?: string | null } | null)?.legalMenuKey
    if (key && menus[key]) add(menus[key])
    const columns = footer.doc as { layout?: string; linksMenuKey?: string | null } | null
    if (columns?.layout === 'columns' && columns.linksMenuKey && menus[columns.linksMenuKey]) add(menus[columns.linksMenuKey])
  }
  if (banner && (banner.doc as { enabled?: boolean } | null)?.enabled) add(banner.doc)
  return ids
}

/** Pages whose current (previous-release) HTML would change if this page's title, address or live state changed. */
export function pagesLinkingTo(ctx: ServiceCtx, manifest: ReleaseManifest, targetId: string): { viaShell: boolean; pageIds: string[] } {
  if (shellLinkedPageIds(ctx, manifest).has(targetId)) {
    return { viaShell: true, pageIds: Object.keys(manifest.pages).filter((id) => id !== targetId) }
  }
  const pagesMap = pageIdByPath(manifest.pages)
  const origin = siteOrigin(ctx)
  const aliases = linkAliases(ctx, manifest)
  const inbound: string[] = []
  for (const [id, entry] of Object.entries(manifest.pages)) {
    if (id === targetId) continue
    const raw = versionDoc(ctx, entry.versionId)
    const ids = raw ? collectLinkedPageIds(migratePageDoc(raw, ctx.registry), pagesMap, origin, aliases) : (entry.linkedPageIds ?? [])
    if (ids.includes(targetId)) inbound.push(id)
  }
  return { viaShell: false, pageIds: inbound }
}

function pageIdentityChanged(ctx: ServiceCtx, previous: ReleaseManifest, pageId: string, next: { path: string; title: string }): boolean {
  const prevEntry = previous.pages[pageId]
  if (!prevEntry) return true
  if (prevEntry.path !== next.path) return true
  const prevTitle = pageTitleOf(ctx, prevEntry.versionId)
  return prevTitle !== next.title
}

/** Pin the site's glass toggle (ADR 0027), only while it is on, so other sites' manifests are unchanged. True when it changed. */
function stampGlassToggle(ctx: ServiceCtx, manifest: ReleaseManifest): boolean {
  const raw = ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, ctx.siteId)).get()?.settings
  const on = readSettings(raw).glass.enabled
  const was = manifest.glass?.enabled === true
  if (on) manifest.glass = { enabled: true }
  else delete manifest.glass
  return on !== was
}

/** Rollback puts the toggle back to what the release was drawn with, so the next rebuild matches it. */
function restoreGlassToggle(ctx: ServiceCtx, enabled: boolean): void {
  const raw = ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, ctx.siteId)).get()?.settings
  const settings = readSettings(raw)
  if (settings.glass.enabled === enabled) return
  ctx.db.update(sites).set({ settings: { ...settings, glass: { enabled } } }).where(eq(sites.id, ctx.siteId)).run()
}
