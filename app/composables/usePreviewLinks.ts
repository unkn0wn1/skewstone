import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { PreviewLinkSubject } from '#shared/preview-links'

export type PreviewLinkState = 'active' | 'expired' | 'revoked' | 'ended' | 'live'

export interface PreviewLinkView {
  id: string
  prefix: string
  label: string | null
  createdBy: { id: string; name: string }
  createdAt: string
  expiresAt: string
  lastViewedAt: string | null
  viewCount: number
  state: PreviewLinkState
  newerDraft: boolean
}

export interface PreviewLinkList {
  enabled: boolean
  serverOff: boolean
  configured: boolean
  links: PreviewLinkView[]
}

export function usePreviewLinks(subjectType: () => PreviewLinkSubject, subjectId: () => string, onMade: () => void) {
  const loading = ref(false)
  const busy = ref(false)
  const error = ref('')
  const data = ref<PreviewLinkList | null>(null)
  const days = ref(7)
  const label = ref('')
  const made = ref<string | null>(null)

  async function load() {
    loading.value = true
    error.value = ''
    try {
      data.value = await api<PreviewLinkList>(`/preview-links?subject_type=${subjectType()}&subject_id=${encodeURIComponent(subjectId())}`)
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load the preview links.'
    } finally {
      loading.value = false
    }
  }

  async function make() {
    busy.value = true
    error.value = ''
    try {
      const r = await api<{ url: string }>('/preview-links', { method: 'POST', body: { subject_type: subjectType(), subject_id: subjectId(), days: days.value, label: label.value.trim() || null } })
      made.value = r.url
      onMade()
      label.value = ''
      await load()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not make the link.'
    } finally {
      busy.value = false
    }
  }

  async function revoke(id: string) {
    busy.value = true
    error.value = ''
    try {
      await api(`/preview-links/${id}`, { method: 'DELETE' })
      await load()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not end the link.'
    } finally {
      busy.value = false
    }
  }

  return { loading, busy, error, data, days, label, made, load, make, revoke }
}
