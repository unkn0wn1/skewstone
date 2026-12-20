/** What a publish request is doing. Tool replies and the builder use the same three words. */
export type PublishLiveStatus = 'queued' | 'publishing' | 'live'

export const PUBLISH_STATUS_QUEUED = 'Queued: goes live after the publish in progress'
export const PUBLISH_STATUS_PUBLISHING = 'Publishing now'
export const PUBLISH_STATUS_LIVE = 'Live'

export function publishStatusMessage(status: PublishLiveStatus, estimateSeconds?: number): string {
  if (status === 'live') return PUBLISH_STATUS_LIVE
  if (status === 'publishing') return PUBLISH_STATUS_PUBLISHING
  if (estimateSeconds && estimateSeconds > 0) {
    const unit = estimateSeconds === 1 ? 'second' : 'seconds'
    return `${PUBLISH_STATUS_QUEUED} (about ${estimateSeconds} ${unit})`
  }
  return PUBLISH_STATUS_QUEUED
}

/** Builder notice from a publish reply. Falls back to Publishing now when the reply has no message. */
export function noticeFromPublishReply(reply: unknown): string {
  if (!reply || typeof reply !== 'object') return PUBLISH_STATUS_PUBLISHING
  const message = (reply as { message?: unknown }).message
  if (typeof message === 'string' && message.trim()) return message
  const status = (reply as { status?: unknown }).status
  if (status === 'queued' || status === 'publishing' || status === 'live') return publishStatusMessage(status)
  return PUBLISH_STATUS_PUBLISHING
}

export function publishWatchTimeoutMs(reply: unknown): number {
  const status = reply && typeof reply === 'object' ? (reply as { status?: unknown }).status : undefined
  return status === 'queued' ? 120_000 : 30_000
}
