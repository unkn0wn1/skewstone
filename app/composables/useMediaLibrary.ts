import { computed, ref } from 'vue'
import { api, apiUpload, ApiError, waitForJob } from '../utils/api'
import { readAiAvailable } from '../utils/ai-status'
import type { MediaItem } from '../utils/media'

export interface AltSuggestion {
  mediaId: string
  filename: string
  suggestion: string | null
  message?: string
}

export function useMediaLibrary() {
  const selectedId = ref<string | null>(null)
  const grid = ref<{ load: () => Promise<void>; items: () => MediaItem[] } | null>(null)
  const aiAvailable = ref(false)
  const batching = ref(false)
  const batchError = ref('')
  const batchItems = ref<AltSuggestion[]>([])
  const acceptingId = ref<string | null>(null)
  const missingAltCount = computed(() =>
    (grid.value?.items() ?? []).filter((item) => (item.kind === 'image' || item.kind === 'svg') && !item.decorative && !item.alt?.trim()).length,
  )

  function onSelect(item: MediaItem) {
    selectedId.value = item.id
  }

  function onBinned() {
    selectedId.value = null
    void grid.value?.load()
  }

  function onUpdated() {
    void grid.value?.load()
  }

  function editBatch(item: AltSuggestion) {
    selectedId.value = item.mediaId
  }

  async function loadAi() {
    aiAvailable.value = await readAiAvailable()
  }

  async function batchSuggest() {
    batching.value = true
    batchError.value = ''
    try {
      const data = await api<{ items: AltSuggestion[] }>('/media/suggest-alt', { method: 'POST', body: {} })
      batchItems.value = data.items
      if (!data.items.length) batchError.value = 'Every image already has alt text, or is marked decorative.'
    } catch (err) {
      batchError.value = err instanceof ApiError ? err.message : 'Could not suggest alt text.'
    } finally {
      batching.value = false
    }
  }

  async function acceptBatch(item: AltSuggestion) {
    if (!item.suggestion) return
    acceptingId.value = item.mediaId
    try {
      await api(`/media/${item.mediaId}`, { method: 'PATCH', body: { alt: item.suggestion, decorative: false, reason: 'Accepted the suggested alt text in the media library' } })
      batchItems.value = batchItems.value.filter((row) => row.mediaId !== item.mediaId)
      await grid.value?.load()
    } catch (err) {
      batchError.value = err instanceof ApiError ? err.message : 'Could not save that alt text.'
    } finally {
      acceptingId.value = null
    }
  }

  return {
    selectedId, grid, aiAvailable, batching, batchError, batchItems, acceptingId, missingAltCount,
    onSelect, onBinned, onUpdated, editBatch, loadAi, batchSuggest, acceptBatch,
  }
}

const FILE_EXT = new Set(['pdf', 'docx', 'xlsx', 'pptx', 'odt', 'csv', 'txt', 'woff2'])

export function useMediaGrid(kind: () => 'image' | 'video' | 'document' | 'font' | undefined, onUploaded: (item: MediaItem) => void) {
  const items = ref<MediaItem[]>([])
  const total = ref(0)
  const search = ref('')
  const loading = ref(true)
  const error = ref('')
  const uploading = ref(false)

  function takeFile(file: File): boolean {
    const photoOrVideo = file.type.startsWith('image/') || file.type.startsWith('video/')
    if (kind() === 'image' || kind() === 'video') return photoOrVideo
    if (photoOrVideo) return true
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    return FILE_EXT.has(ext)
  }

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const q = new URLSearchParams()
      if (search.value) q.set('search', search.value)
      const picked = kind()
      if (picked) q.set('kind', picked)
      q.set('pageSize', '50')
      const data = await api<{ items: MediaItem[]; total: number }>(`/media?${q.toString()}`)
      items.value = data.items
      total.value = data.total
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load the media library.'
    } finally {
      loading.value = false
    }
  }

  async function uploadFiles(files: FileList | File[]) {
    const list = [...files].filter((f) => takeFile(f))
    if (!list.length) {
      error.value = kind() === 'image' || kind() === 'video' ? 'Use a JPEG, PNG, WebP, AVIF or a prepared video.' : 'Use a photo, a prepared video, a document (PDF, Word, Excel, PowerPoint, OpenDocument, csv or txt) or a WOFF2 font.'
      return
    }
    uploading.value = true
    error.value = ''
    try {
      let last: MediaItem | null = null
      for (const file of list) {
        const result = await apiUpload<{ media: MediaItem; jobId: string | null; duplicate?: boolean }>('/media', file)
        last = result.media
        if (result.jobId) {
          const job = await waitForJob(result.jobId)
          if (job.state === 'failed') throw new ApiError(500, 'job_failed', job.lastError || 'Making web-friendly sizes failed.')
        }
      }
      await load()
      if (last) onUploaded(items.value.find((i) => i.id === last!.id) ?? last)
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not upload that file.'
    } finally {
      uploading.value = false
    }
  }

  return { items, total, search, loading, error, uploading, load, uploadFiles }
}
