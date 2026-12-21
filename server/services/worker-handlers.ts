// Job handlers for one site, and the multisite drain across sites (ADR 0009, ADR 0025 stage 6). Used by the worker plugin.
import type { ServiceCtx } from './context'
import { createBackupHandler } from './backup'
import { createPurgeCacheHandler } from './cloudflare'
import { createWebhookHandler } from './agent/webhook'
import { createMediaImportHandler } from './agent/media'
import { createEmailHandler, resolveMailer } from './email'
import { createMediaRenditionsHandler } from './media'
import { createPublishHandler } from './publish'
import { createPageListRefreshHandler, ensureListingsScheduled } from './page-list-refresh'
import { createFireScheduleHandler } from './schedules/fire'
import { createFileReleaseWriter } from './release'
import { runJobsOnce, type JobHandlers, type Lane } from './jobs'
import { useMultisite, type Multisite } from './multisite/state'
import { activeSites } from './site-pool'
import type { SiteRuntime } from './site-runtime'
import { mediaDir, siteRoot, tryDefaultRuntime } from '../utils/state'
import { appVersion } from '../utils/backup-scope'
import { ensureBackupScheduled } from './backup'
import { runningAppVersion } from './app-version'
import { demoMode } from './demo-mode'
import { queueUpgradeRerendersOnStart } from './upgrade-rerender'

export { jobLanes } from './multisite/move-site'

const skipped = (what: string) => ({ run: () => ({ skipped: `${what} is not built yet` }) })

export function buildHandlers(runtime?: SiteRuntime): JobHandlers {
  const root = runtime?.paths.root ?? siteRoot()
  const media = runtime ? () => runtime.paths.media : mediaDir
  const writer = createFileReleaseWriter(root, runtime ? { mediaDir: runtime.paths.media } : {})
  return {
  publish: createPublishHandler(writer),
  page_list_refresh: createPageListRefreshHandler(writer),
  // Mail goes through resolveMailer: Gmail when connected, otherwise the file outbox in development.
  send_email: createEmailHandler({
    getMailer: resolveMailer,
    baseUrl: process.env.SITEBUILDER_ORIGIN ?? 'http://localhost:3000',
  }),
  purge_cache: createPurgeCacheHandler(),
  agent_webhook: createWebhookHandler(),
  // The import reads the folder from the job's context, the same resolver an upload uses.
  agent_media_import: createMediaImportHandler(),
  media_renditions: createMediaRenditionsHandler(media()),
  run_checks: skipped('Rendered-page checks'),
  render_preview: skipped('Preview rendering'),
  // Install-wide. The handler runs the copy from the backup home site and skips a stray job on any other site.
  backup: createBackupHandler({ dataRoot: () => useMultisite()?.dataRoot ?? '', appVersion }),
  bin_cleanup: skipped('Bin clean-up'),
  fire_schedule: createFireScheduleHandler(),
  }
}

/**
 * Queue one upgrade re-render per active site whose live release was rendered by another app version.
 * Called once, on the worker's first tick, after the database plugin has finished (that tail does not yield).
 * The public demo returns immediately: sandboxes are copies of the golden snapshot.
 */
export function queueUpgradeRerendersFromProcess(): number {
  if (demoMode()) return 0
  const ms = useMultisite()
  const others: ServiceCtx[] = []
  if (ms) {
    for (const site of activeSites(ms.install)) {
      try {
        others.push(ms.pool.get(site).ctx())
      } catch (error) {
        console.error(JSON.stringify({ level: 'error', msg: 'upgrade re-render', siteId: site.id, error: error instanceof Error ? error.message : String(error) }))
      }
    }
  }
  const runtime = tryDefaultRuntime()
  const legacy = runtime && !others.some((ctx) => ctx.siteId === runtime.siteId) ? runtime.ctx() : null
  return queueUpgradeRerendersOnStart({ version: runningAppVersion(), legacy, others })
}

/** Queue the first listing night when the site is live, then run due jobs. */
export async function drainSite(ctx: ServiceCtx, handlers: JobHandlers, lanes?: Lane[]): Promise<void> {
  ensureListingsScheduled(ctx)
  while (await runJobsOnce(ctx, handlers, lanes)) {}
}

/** Wait for the open's plugin check, then drain. The registry on the context is the one the check produced. */
export async function drainReady(rt: SiteRuntime, handlers: JobHandlers, lanes?: Lane[]): Promise<void> {
  if (rt.pluginsReady) await rt.pluginsReady
  await drainSite(rt.ctx(), handlers, lanes)
}

/**
 * Run queued jobs for every active site, including the one that used to be site #1.
 * The daily backup is queued once, on the backup home, before the sites are drained.
 */
export async function drainOtherSites(ms: Multisite, cache: Map<string, JobHandlers>, lanes?: Lane[]): Promise<void> {
  const opened: ServiceCtx[] = []
  const runtimes = new Map<string, ReturnType<Multisite['pool']['get']>>()
  for (const site of activeSites(ms.install)) {
    try {
      const rt = ms.pool.get(site)
      if (rt.pluginsReady) await rt.pluginsReady
      runtimes.set(site.id, rt)
      opened.push(rt.ctx())
    } catch (error) {
      console.error(JSON.stringify({ level: 'error', msg: 'worker', siteId: site.id, error: String(error) }))
    }
  }
  if (opened[0]) ensureBackupScheduled(opened[0], opened[0].now(), opened.slice(1))
  for (const ctx of opened) {
    try {
      const rt = runtimes.get(ctx.siteId)
      let h = cache.get(ctx.siteId)
      if (!h) cache.set(ctx.siteId, (h = buildHandlers(rt)))
      await drainSite(ctx, h, lanes)
    } catch (error) {
      console.error(JSON.stringify({ level: 'error', msg: 'worker', siteId: ctx.siteId, error: String(error) }))
    }
  }
}
