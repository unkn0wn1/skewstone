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

export function usePublishing(includeAudit: () => boolean) {
  const loading = ref(true)
  const error = ref('')
  const saved = ref('')
  const releases = ref<ReleaseItem[]>([])
  const audit = ref<AuditItem[]>([])
  const rollbackId = ref('')
  const rollbackReason = ref('')
  const rolling = ref(false)

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const list = await api<{ items: ReleaseItem[] }>('/releases')
      releases.value = list.items
      if (includeAudit()) {
        const events = await api<{ items: AuditItem[] }>('/audit?pageSize=20')
        audit.value = events.items
      }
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

  return { loading, error, saved, releases, audit, rollbackId, rollbackReason, rolling, load, rollback }
}
