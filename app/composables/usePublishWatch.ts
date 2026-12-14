// After Publish, the first read often lands while the job is still running, so the
// record is still `approved` ("Publishing"). Keep reading until that state leaves,
// or the wait runs out. One loop for the brand, a page, a page type and a site part.
import { onScopeDispose, ref } from 'vue'
import { type WorkflowState } from '#shared/workflow'

/** Short enough that a job which finishes just after the first read is seen quickly. */
export const PUBLISH_WATCH_INTERVAL_MS = 400
/** Stop waiting rather than leave the screen on Publishing. */
export const PUBLISH_WATCH_TIMEOUT_MS = 30_000
/** Shown when the wait runs out and the record is still `approved`. */
export const PUBLISH_WATCH_TIMEOUT = 'Still publishing. Refresh the page to see whether it went live.'

export interface PublishSnapshot {
  workflowState: WorkflowState
  hasUnpublishedChanges?: boolean
}

export interface PublishWatchOptions {
  intervalMs?: number
  timeoutMs?: number
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  shouldStop?: () => boolean
}

export interface PublishWatchResult {
  workflowState: WorkflowState
  hasUnpublishedChanges: boolean
  timedOut: boolean
}

const realClock = {
  now: () => Date.now(),
  sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}

function settled(state: WorkflowState): boolean {
  // `published` is Live. A failed job puts the record back to its resting state, which is also not `approved`.
  return state !== 'approved'
}

/**
 * Call `read` immediately, then again until the workflow leaves `approved`.
 * A thrown read counts as still publishing, so one failed GET does not stop the wait.
 */
export async function watchPublish(read: () => Promise<PublishSnapshot>, opts: PublishWatchOptions = {}): Promise<PublishWatchResult> {
  const intervalMs = opts.intervalMs ?? PUBLISH_WATCH_INTERVAL_MS
  const timeoutMs = opts.timeoutMs ?? PUBLISH_WATCH_TIMEOUT_MS
  const now = opts.now ?? realClock.now
  const sleep = opts.sleep ?? realClock.sleep
  const started = now()

  const take = async (): Promise<PublishSnapshot> => {
    try {
      return await read()
    } catch {
      return { workflowState: 'approved' }
    }
  }

  let snap = await take()
  while (!settled(snap.workflowState)) {
    if (opts.shouldStop?.()) break
    const elapsed = now() - started
    if (elapsed >= timeoutMs) {
      return { workflowState: snap.workflowState, hasUnpublishedChanges: !!snap.hasUnpublishedChanges, timedOut: true }
    }
    await sleep(Math.min(intervalMs, timeoutMs - elapsed))
    if (opts.shouldStop?.()) break
    snap = await take()
  }
  return { workflowState: snap.workflowState, hasUnpublishedChanges: !!snap.hasUnpublishedChanges, timedOut: false }
}

/** Holds the timeout message and stops the loop when the screen is left. */
export function usePublishWatch() {
  const notice = ref('')
  let active = true
  onScopeDispose(() => {
    active = false
  })

  async function afterPublish(read: () => Promise<PublishSnapshot>, opts: PublishWatchOptions = {}) {
    notice.value = ''
    const result = await watchPublish(read, {
      ...opts,
      shouldStop: () => !active || !!opts.shouldStop?.(),
    })
    if (active && result.timedOut) notice.value = PUBLISH_WATCH_TIMEOUT
    return result
  }

  return { notice, afterPublish }
}
