// Job handlers for one site, and the multisite drain across sites (ADR 0009, ADR 0025 stage 6). Used by the worker plugin.
import type { ServiceCtx } from './context'
import { createBackupHandler } from './backup'
import { createPurgeCacheHandler } from './cloudflare'
import { createWebhookHandler } from './agent/webhook'
import { createMediaImportHandler } from './agent/media'
import { createEmailHandler, resolveMailer } from './email'
import { createMediaRenditionsHandler } from './media'
import { createPublishHandler } from './publish'
import { createFileReleaseWriter } from './release'
import { runJobsOnce, type JobHandlers, type Lane } from './jobs'
import { useMultisite, type Multisite } from './multisite/state'
import { activeSites } from './site-pool'
import type { SiteRuntime } from './site-runtime'
import { mediaDir, siteRoot, tryDefaultRuntime } from '../utils/state'
import { appVersion, backupScope } from '../utils/backup-scope'
import { runningAppVersion } from './app-version'
import { demoMode } from './demo-mode'
import { queueUpgradeRerendersOnStart } from './upgrade-rerender'

export { jobLanes } from './multisite/move-site'

const skipped = (what: string) => ({ run: () => ({ skipped: `${what} is not built yet` }) })

export function buildHandlers(runtime?: SiteRuntime): JobHandlers {
  const root = runtime?.paths.root ?? siteRoot()
  const media = runtime ? () => runtime.paths.media : mediaDir
  return {
  publish: createPublishHandler(createFileReleaseWriter(root, runtime ? { mediaDir: runtime.paths.media } : {})),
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
  // Install-wide: runs on site #1 only; on other sites a stray backup job is a no-op.
  backup: createBackupHandler({ legacy: () => backupScope()?.legacy ?? null, dataRoot: () => backupScope()?.dataRoot ?? '', appVersion }),
  bin_cleanup: skipped('Bin clean-up'),
  }
}

/**
 * Queue one upgrade re-render per active site whose live release was rendered by another app version.
 * Called once, on the worker's first tick, after the database plugin has finished (that tail does not yield).
 * The public demo returns immediately: sandboxes are copies of the golden snapshot.
 */
export function queueUpgradeRerendersFromProcess(): number {
  if (demoMode()) return 0
  const runtime = tryDefaultRuntime()
  const ms = useMultisite()
  const others: ServiceCtx[] = []
  if (ms) {
    for (const site of activeSites(ms.install)) {
      if (runtime && site.id === runtime.siteId) continue
      try {
        others.push(ms.pool.get(site).ctx())
      } catch (error) {
        console.error(JSON.stringify({ level: 'error', msg: 'upgrade re-render', siteId: site.id, error: error instanceof Error ? error.message : String(error) }))
      }
    }
  }
  return queueUpgradeRerendersOnStart({ version: runningAppVersion(), legacy: runtime?.ctx() ?? null, others })
}

/** Run queued jobs for every active v2 site. Exported for tests. */
export async function drainOtherSites(ms: Multisite, cache: Map<string, JobHandlers>, lanes?: Lane[]): Promise<void> {
  for (const site of activeSites(ms.install)) {
    if (site.storageRef === 'legacy') continue
    try {
      const rt = ms.pool.get(site)
      let h = cache.get(site.id)
      if (!h) cache.set(site.id, (h = buildHandlers(rt)))
      const ctx = rt.ctx()
      while (await runJobsOnce(ctx, h, lanes)) {}
    } catch (error) {
      console.error(JSON.stringify({ level: 'error', msg: 'worker', siteId: site.id, error: String(error) }))
    }
  }
}
