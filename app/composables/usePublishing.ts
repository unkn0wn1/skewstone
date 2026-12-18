import { ref } from 'vue'
import { api, ApiError } from '../utils/api'

export interface ReleaseItem {
  id: string
  kind: 'publish' | 'rollback' | 'full_render'
  state: 'building' | 'live' | 'failed' | 'superseded'
  createdBy: string
  reviewId: string | null
  reason: string | null
  error: string | null
  createdAt: string
  finishedAt: string | null
}

export interface AuditItem {
  id: string
  actorId: string | null
  action: string
  targetType: string | null
  targetId: string | null
  at: string
}

/** How often to look for the new release after a rebuild is queued. */
const REBUILD_POLL_MS = 400
/** Stop looking and leave the queued message, rather than hold the button. */
const REBUILD_POLLS = 8

function rebuildSaved(started: boolean, seen: boolean): string {
  if (!started) return 'A rebuild is already waiting. The new release appears in this list when it is ready.'
  if (seen) return 'The live site was re-rendered. The new release is in the list. Roll back undoes it.'
  return 'Rebuild queued. The new release appears in this list when it is ready. Roll back undoes it.'
}

function rebuildError(err: unknown, posted: boolean): string {
  if (err instanceof ApiError) return err.message
  return posted ? 'Could not refresh the release list.' : 'Could not rebuild the site.'
}

async function pollUntil(read: () => Promise<boolean>): Promise<boolean> {
  for (let i = 0; i < REBUILD_POLLS; i++) {
    if (await read()) return true
    if (i < REBUILD_POLLS - 1) await new Promise((resolve) => setTimeout(resolve, REBUILD_POLL_MS))
  }
  return false
}

async function finishRebuild(started: boolean, previousId: string | undefined, refresh: () => Promise<void>, liveId: () => string | undefined): Promise<boolean> {
  if (!started) {
    await refresh()
    return false
  }
  return pollUntil(async () => {
    await refresh()
    const now = liveId()
    return previousId ? !!now && now !== previousId : !!now
  })
}

export function usePublishing(includeAudit: () => boolean) {
  const loading = ref(true)
  const error = ref('')
  const saved = ref('')
  const releases = ref<ReleaseItem[]>([])
  const audit = ref<AuditItem[]>([])
  const rollbackId = ref('')
  const rollbackReason = ref('')
  const rolling = ref(false)
  const rebuildReason = ref('')
  const rebuilding = ref(false)

  async function refresh() {
    releases.value = (await api<{ items: ReleaseItem[] }>('/releases')).items
    if (!includeAudit()) return
    audit.value = (await api<{ items: AuditItem[] }>('/audit?pageSize=20')).items
  }

  async function load() {
    loading.value = true
    error.value = ''
    try {
      await refresh()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load publishing history.'
    } finally {
      loading.value = false
    }
  }

  async function rollback() {
    const reason = rollbackReason.value.trim()
    if (!rollbackId.value || reason.length < 5) return
    if (!confirm('Roll the whole site back to this release? This is an emergency action and does not need a second person.')) return
    rolling.value = true
    error.value = ''
    saved.value = ''
    try {
      await api(`/releases/${rollbackId.value}/rollback`, { method: 'POST', body: { reason } })
      saved.value = 'Rollback started. The site is being restored to that release.'
      rollbackReason.value = ''
      await load()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not roll back.'
    } finally {
      rolling.value = false
    }
  }

  async function rebuild() {
    const reason = rebuildReason.value.trim()
    if (reason.length < 5) return
    if (!confirm('Rebuild the live site from the pages that are already published? Drafts stay as they are. Roll back undoes it.')) return
    rebuilding.value = true
    error.value = ''
    saved.value = ''
    const previousId = releases.value.find((item) => item.state === 'live')?.id
    let posted = false
    try {
      const result = await api<{ rebuilding: boolean }>('/releases/rebuild', { method: 'POST', body: { reason } })
      posted = true
      rebuildReason.value = ''
      const seen = await finishRebuild(result.rebuilding, previousId, refresh, () => releases.value.find((item) => item.state === 'live')?.id)
      saved.value = rebuildSaved(result.rebuilding, seen)
    } catch (err) {
      error.value = rebuildError(err, posted)
    } finally {
      rebuilding.value = false
    }
  }

  return { loading, error, saved, releases, audit, rollbackId, rollbackReason, rolling, rebuildReason, rebuilding, load, rollback, rebuild }
}
