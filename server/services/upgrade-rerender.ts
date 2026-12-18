// After an upgrade, queue one re-render of each site whose live release was rendered by a different app version.
// The worker calls this once per process. A second call queues nothing while that job is still waiting.
import { demoMode } from './demo-mode'
import { enqueueJob } from './jobs'
import { currentRelease, upgradeRebuildWaiting } from './publish'
import type { ServiceCtx } from './context'

/**
 * Queue a full re-render when the live release was rendered by a different version.
 * Returns false when there is nothing to do, or an upgrade job is already queued or running.
 * The public demo does not re-render: its golden snapshot and each visitor sandbox are copies.
 */
export function queueUpgradeRerender(ctx: ServiceCtx, version: string): boolean {
  if (demoMode()) return false
  const live = currentRelease(ctx)
  if (!live || live.manifest.renderedWith === version) return false
  if (upgradeRebuildWaiting(ctx)) return false
  enqueueJob(ctx, 'publish', { rebuild: 'upgrade', renderedWith: version }, { createdBy: 'system' })
  console.info(JSON.stringify({ level: 'info', msg: 'upgrade re-render queued', siteId: ctx.siteId, version }))
  return true
}

/** One job per site that has a live release rendered by another version. A site listed twice is queued once. */
export function queueUpgradeRerendersOnStart(input: { version: string; legacy: ServiceCtx | null; others: ServiceCtx[] }): number {
  if (demoMode()) return 0
  const seen = new Set<string>()
  let queued = 0
  for (const ctx of input.legacy ? [input.legacy, ...input.others] : input.others) {
    if (seen.has(ctx.siteId)) continue
    seen.add(ctx.siteId)
    try {
      if (queueUpgradeRerender(ctx, input.version)) queued += 1
    } catch (error) {
      console.error(JSON.stringify({ level: 'error', msg: 'upgrade re-render', siteId: ctx.siteId, error: error instanceof Error ? error.message : String(error) }))
    }
  }
  return queued
}
