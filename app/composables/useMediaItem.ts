import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { MediaDetails } from '../utils/media'
import type { CropRect } from '#shared/crop'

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
      details.value = await api<MediaDetails>(`/media/${mediaId()}`)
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
