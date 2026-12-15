import { computed, ref } from 'vue'
import { api, ApiError } from '../utils/api'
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
    try {
      aiAvailable.value = (await api<{ available: boolean }>('/ai/status')).available
    } catch {
      aiAvailable.value = false
    }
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
      await api(`/media/${item.mediaId}`, { method: 'PATCH', body: { alt: item.suggestion, decorative: false } })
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
