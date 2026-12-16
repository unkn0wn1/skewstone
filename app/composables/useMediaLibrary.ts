import { computed, ref } from 'vue'
import { api, apiUpload, ApiError } from '../utils/api'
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
      const data = await api<{ items: AltSuggestion[] }>('/media/suggest-alt', { method: 'POST', body: { reason: 'Asked for suggested alt text for several photos in the media library' } })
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
      await api(`/media/${item.mediaId}/alt`, { method: 'POST', body: { alt: item.suggestion, decorative: false, reason: 'Accepted the suggested alt text in the media library' } })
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
const READY_TIMEOUT_MS = 20_000
const READY_POLL_MS = 250
const SIZES_FAILED = 'Making web-friendly sizes failed.'
const SIZES_TIMEOUT = 'Making web-friendly sizes is taking longer than expected. Refresh in a moment.'

type TokenMedia = {
  media_id: string
  filename: string
  kind: MediaItem['kind']
  alt: string | null
  decorative: boolean
  width: number | null
  height: number | null
  status: MediaItem['status']
  created_at: string
}

type UploadResult = {
  results: Array<
    | { filename: string; status: 'done'; media: TokenMedia }
    | { filename: string; status: 'failed'; error: string }
  >
}

function mediaFromToken(row: TokenMedia): MediaItem {
  return {
    id: row.media_id,
    kind: row.kind,
    filename: row.filename,
    mime: '',
    bytes: 0,
    width: row.width,
    height: row.height,
    alt: row.alt,
    decorative: row.decorative,
    focalX: null,
    focalY: null,
    placeholder: null,
    status: row.status,
    preview: null,
    createdAt: row.created_at,
  }
}

async function waitUntilReady(id: string): Promise<MediaItem> {
  const end = Date.now() + READY_TIMEOUT_MS
  for (;;) {
    const details = await api<{ media: MediaItem }>(`/media/${id}`)
    if (details.media.status === 'ready') return details.media
    if (details.media.status === 'failed') throw new ApiError(500, 'job_failed', SIZES_FAILED)
    if (Date.now() > end) throw new ApiError(408, 'timeout', SIZES_TIMEOUT)
    await new Promise((resolve) => setTimeout(resolve, READY_POLL_MS))
  }
}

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

  async function uploadFiles(files: FileList | File[], extra?: { alt?: string; decorative?: boolean; focal?: { x: number; y: number } }) {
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
        const result = await apiUpload<UploadResult>('/media', file, { reason: `Uploaded ${file.name} in the media library`, ...extra })
        const hit = result.results.find((item) => item.filename === file.name)
        if (!hit || hit.status === 'failed') throw new ApiError(400, 'validation_failed', hit?.status === 'failed' && hit.error ? hit.error : 'Could not upload that file.')
        let row = mediaFromToken(hit.media)
        if (row.status === 'failed') throw new ApiError(500, 'job_failed', SIZES_FAILED)
        if (row.status === 'processing') row = await waitUntilReady(row.id)
        last = row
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
