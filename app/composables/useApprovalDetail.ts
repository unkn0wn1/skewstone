import { ref } from 'vue'
import { api, ApiError, waitForJob } from '../utils/api'
import type { MenuDoc } from '#shared/site-parts'
import type { PageOption, SitePartDetail, SitePartListItem } from '../utils/site-parts'
import type { ReviewDetail } from '../utils/reviews'

export function useApprovalDetail(reviewId: () => string) {
  const detail = ref<ReviewDetail | null>(null)
  const loading = ref(true)
  const loadError = ref('')
  const actionError = ref('')
  const mode = ref<'preview' | 'changes'>('preview')
  const comment = ref('')
  const sending = ref(false)
  const job = ref<{ state: string; lastError: string | null } | null>(null)
  const menuDocs = ref<Record<string, MenuDoc>>({})
  const pages = ref<PageOption[]>([])

  async function loadQuiet() {
    try {
      detail.value = await api<ReviewDetail>(`/reviews/${reviewId()}`)
    } catch {
      /* keep the current view */
    }
  }

  async function followJob(jobId: string) {
    try {
      job.value = await waitForJob(jobId, 60_000)
      await loadQuiet()
    } catch (err) {
      job.value = { state: 'failed', lastError: err instanceof ApiError ? err.message : 'Publishing is taking longer than expected.' }
    }
  }

  async function load() {
    loading.value = true
    loadError.value = ''
    try {
      const data = await api<ReviewDetail>(`/reviews/${reviewId()}`)
      detail.value = data
      mode.value = data.hasLive ? 'changes' : 'preview'
      if (data.review.jobId && (data.review.state === 'approved' || data.review.state === 'published' || data.review.state === 'failed')) {
        void followJob(data.review.jobId)
      }
      if (data.target.type === 'site_part') {
        const [pageData, partData] = await Promise.all([
          api<{ items: PageOption[] }>('/pages?page=1&pageSize=100'),
          api<{ items: SitePartListItem[] }>('/site-parts'),
        ])
        pages.value = pageData.items
        const loaded = await Promise.all(
          partData.items
            .filter((item) => item.kind === 'menu')
            .map(async (item) => {
              const part = await api<SitePartDetail>(`/site-parts/${item.id}`)
              return [item.key, part.doc as MenuDoc] as const
            }),
        )
        menuDocs.value = Object.fromEntries(loaded)
      }
    } catch (err) {
      loadError.value = err instanceof ApiError ? err.message : 'Could not open this review.'
    } finally {
      loading.value = false
    }
  }

  async function addComment() {
    const body = comment.value.trim()
    if (!body || !detail.value) return
    sending.value = true
    actionError.value = ''
    try {
      await api(`/reviews/${detail.value.review.id}/comments`, { method: 'POST', body: { body } })
      comment.value = ''
      await loadQuiet()
    } catch (err) {
      actionError.value = err instanceof ApiError ? err.message : 'Could not add that comment.'
    } finally {
      sending.value = false
    }
  }

  return { detail, loading, loadError, actionError, mode, comment, sending, job, menuDocs, pages, load, addComment }
}
