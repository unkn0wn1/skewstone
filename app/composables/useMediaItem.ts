import { computed, ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { mediaFileUrl, type MediaDetails, type MediaItem } from '../utils/media'
import type { CropRect } from '#shared/crop'
import { SAMPLE_MEDIA_ID } from '#shared/blocks/library'

function fetchMedia(id: string) {
  return api<MediaDetails>(`/media/${id}`)
}

export function useMediaCrop(
  mediaId: () => string,
  ratio: () => string,
  rect: () => CropRect,
  onApproved: (cropId: string) => void,
) {
  const error = ref('')
  const saving = ref(false)
  const details = ref<MediaDetails | null>(null)

  async function load() {
    error.value = ''
    try {
      details.value = await fetchMedia(mediaId())
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Could not open this crop.'
    }
  }

  async function approve() {
    saving.value = true
    error.value = ''
    try {
      const result = await api<{ cropId: string }>(`/media/${mediaId()}/crops`, {
        method: 'POST',
        body: { ratio: ratio(), rect: rect() },
      })
      onApproved(result.cropId)
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save that crop.'
    } finally {
      saving.value = false
    }
  }

  return { error, saving, details, load, approve }
}

export function useMediaItemPanel(itemId: () => string, onUpdated: (item: MediaItem) => void, onBinned: (id: string) => void) {
  const details = ref<MediaDetails | null>(null)
  const error = ref('')
  const saving = ref(false)
  const alt = ref('')
  const decorative = ref(false)
  const suggestion = ref<string | null>(null)
  const suggestMessage = ref('')
  const suggesting = ref(false)
  const aiAvailable = ref(false)
  const canSuggest = computed(() => !!details.value?.media && !decorative.value && (details.value.media.kind === 'image' || details.value.media.kind === 'svg') && aiAvailable.value)

  async function load() {
    error.value = ''
    try {
      const data = await fetchMedia(itemId())
      details.value = data
      alt.value = data.media.alt ?? ''
      decorative.value = data.media.decorative
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load that photo.'
      details.value = null
    }
  }

  async function loadAiStatus() {
    try {
      aiAvailable.value = (await api<{ available: boolean }>('/ai/status')).available
    } catch {
      aiAvailable.value = false
    }
  }

  async function patch(body: Record<string, unknown>) {
    if (!details.value) return
    saving.value = true
    error.value = ''
    try {
      const data = await api<{ media: MediaItem }>(`/media/${itemId()}`, { method: 'PATCH', body })
      details.value.media = { ...details.value.media, ...data.media }
      onUpdated(details.value.media)
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save that.'
    } finally {
      saving.value = false
    }
  }

  const saveAlt = () => patch({ alt: decorative.value ? null : alt.value.trim() || null, decorative: decorative.value })

  async function suggestAlt() {
    if (!canSuggest.value) return
    suggesting.value = true
    suggestMessage.value = ''
    suggestion.value = null
    error.value = ''
    try {
      const data = await api<{ suggestion: string | null; message?: string }>(`/media/${itemId()}/suggest-alt`, { method: 'POST', body: {} })
      suggestion.value = data.suggestion
      suggestMessage.value = data.message ?? (data.suggestion ? '' : 'No suggestion was returned.')
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not suggest alt text.'
    } finally {
      suggesting.value = false
    }
  }

  async function bin() {
    if (!details.value) return
    error.value = ''
    try {
      await api(`/media/${itemId()}`, { method: 'DELETE' })
      onBinned(itemId())
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not bin that photo.'
    }
  }

  return { details, error, saving, alt, decorative, suggestion, suggestMessage, suggesting, aiAvailable, canSuggest, load, loadAiStatus, patch, saveAlt, suggestAlt, bin }
}

export interface SectionFieldsPreview {
  alt: string
  src: string | null
  width: number
  height: number
}

export function useSectionFieldsMedia() {
  const previews = ref<Record<string, SectionFieldsPreview>>({})

  async function loadPreview(id: string) {
    if (!id || previews.value[id] || id === SAMPLE_MEDIA_ID) return
    try {
      const data = await fetchMedia(id)
      const name = data.preview ?? data.renditions.find((n) => n.endsWith('.webp'))
      previews.value[id] = {
        alt: data.media.alt ?? '',
        src: name ? mediaFileUrl(id, name) : data.media.placeholder,
        width: data.media.width ?? 0,
        height: data.media.height ?? 0,
      }
    } catch {
      previews.value[id] = { alt: '', src: null, width: 0, height: 0 }
    }
  }

  return { previews, loadPreview }
}
