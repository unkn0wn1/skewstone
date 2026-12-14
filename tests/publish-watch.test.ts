// The publish job can finish after the first reload. That GET still says `approved`,
// and the status label must not stay on Publishing.
import { effectScope } from 'vue'
import { describe, expect, it } from 'vitest'
import { statusLabel, type WorkflowState } from '#shared/workflow'
import { PUBLISH_WATCH_INTERVAL_MS, PUBLISH_WATCH_TIMEOUT, PUBLISH_WATCH_TIMEOUT_MS, usePublishWatch, watchPublish } from '../app/composables/usePublishWatch'

describe('watchPublish', () => {
  it('reads again when the first reload is still approved, and the label settles to Live', async () => {
    // The job completes only after the first reload.
    const server: { state: WorkflowState; pending: boolean }[] = [
      { state: 'approved', pending: true },
      { state: 'published', pending: false },
    ]
    let reads = 0
    const labels: string[] = []
    const scope = effectScope()
    const watch = scope.run(() => usePublishWatch())!

    const result = await watch.afterPublish(
      async () => {
        const row = server[Math.min(reads, server.length - 1)]!
        reads += 1
        const hasUnpublishedChanges = row.pending
        labels.push(statusLabel(row.state, hasUnpublishedChanges))
        return { workflowState: row.state, hasUnpublishedChanges }
      },
      { now: () => 0, sleep: async () => {} },
    )

    expect(reads).toBe(2)
    expect(labels).toEqual(['Publishing', 'Live'])
    expect(statusLabel(result.workflowState, result.hasUnpublishedChanges)).toBe('Live')
    expect(result.timedOut).toBe(false)
    expect(watch.notice.value).toBe('')
    scope.stop()
  })

  it('stops at 30 seconds and asks for a refresh instead of waiting forever', async () => {
    expect(PUBLISH_WATCH_TIMEOUT_MS).toBe(30_000)
    expect(PUBLISH_WATCH_INTERVAL_MS).toBeGreaterThanOrEqual(200)
    expect(PUBLISH_WATCH_INTERVAL_MS).toBeLessThanOrEqual(500)

    let t = 0
    let reads = 0
    const scope = effectScope()
    const watch = scope.run(() => usePublishWatch())!
    const result = await watch.afterPublish(
      async () => {
        reads += 1
        return { workflowState: 'approved' as const }
      },
      {
        timeoutMs: PUBLISH_WATCH_TIMEOUT_MS,
        intervalMs: PUBLISH_WATCH_INTERVAL_MS,
        now: () => t,
        sleep: async (ms) => {
          t += ms
        },
      },
    )

    expect(result.timedOut).toBe(true)
    expect(statusLabel(result.workflowState, result.hasUnpublishedChanges)).toBe('Publishing')
    expect(watch.notice.value).toBe(PUBLISH_WATCH_TIMEOUT)
    expect(watch.notice.value).toMatch(/Refresh the page/)
    expect(t).toBeGreaterThanOrEqual(PUBLISH_WATCH_TIMEOUT_MS)
    expect(reads).toBeGreaterThan(1)
    expect(reads).toBeLessThan(PUBLISH_WATCH_TIMEOUT_MS / PUBLISH_WATCH_INTERVAL_MS + 3)
    scope.stop()
  })

  it('stops when a failed publish leaves approved', async () => {
    const states: WorkflowState[] = ['approved', 'draft']
    let i = 0
    const result = await watchPublish(
      async () => ({ workflowState: states[Math.min(i++, states.length - 1)]! }),
      { now: () => 0, sleep: async () => {} },
    )
    expect(result.timedOut).toBe(false)
    expect(statusLabel(result.workflowState)).toBe('Draft')
  })
})
