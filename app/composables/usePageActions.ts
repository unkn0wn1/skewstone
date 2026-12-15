import { ref } from 'vue'
import { api, ApiError, waitForJob } from '../utils/api'

export function usePageActions(pageId: () => string, onChanged: () => void, open: (path: string) => unknown) {
  const confirming = ref<'offline' | 'delete' | null>(null)
  const busy = ref(false)
  const error = ref('')

  async function takeOffline() {
    busy.value = true
    error.value = ''
    try {
      const { jobId } = await api<{ jobId: string }>(`/pages/${pageId()}/unpublish`, { method: 'POST', body: {} })
      const job = await waitForJob(jobId, 60_000)
      if (job.state === 'failed') throw new ApiError(500, 'failed', job.lastError ?? 'The page could not be taken offline.')
      confirming.value = null
      onChanged()
    } catch (err) {
      confirming.value = null
      error.value = err instanceof ApiError ? err.message : 'The page could not be taken offline.'
    } finally {
      busy.value = false
    }
  }

  async function deletePage() {
    busy.value = true
    error.value = ''
    try {
      await api(`/pages/${pageId()}`, { method: 'DELETE' })
      confirming.value = null
      await open('/pages')
    } catch (err) {
      confirming.value = null
      error.value = err instanceof ApiError ? err.message : 'The page could not be deleted.'
    } finally {
      busy.value = false
    }
  }

  return { confirming, busy, error, takeOffline, deletePage }
}
