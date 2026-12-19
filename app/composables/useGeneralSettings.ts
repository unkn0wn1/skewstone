import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { SettingsPayload } from '../utils/settings'
import { DOCUMENT_MB_DEFAULT, VIDEO_MB_DEFAULT, mediaUploadLimits } from '#shared/choices-media'

export function useGeneralSettings(_isDemo: () => boolean) {
  const loading = ref(true)
  const saving = ref(false)
  const error = ref('')
  const saved = ref('')
  const name = ref('')
  const primaryDomain = ref('')
  const titlePattern = ref('{page} | {site}')
  const timezone = ref('UTC')
  const maxVideoMb = ref(VIDEO_MB_DEFAULT)
  const maxDocumentMb = ref(DOCUMENT_MB_DEFAULT)

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const data = await api<SettingsPayload>('/settings')
      name.value = data.name
      primaryDomain.value = data.primaryDomain ?? ''
      titlePattern.value = data.settings.titlePattern
      timezone.value = data.settings.timezone || 'UTC'
      const limits = mediaUploadLimits(data.settings.choices)
      maxVideoMb.value = limits.maxVideoMb
      maxDocumentMb.value = limits.maxDocumentMb
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load settings.'
    } finally {
      loading.value = false
    }
  }

  async function save() {
    saving.value = true
    error.value = ''
    saved.value = ''
    try {
      const data = await api<SettingsPayload>('/settings', {
        method: 'PATCH',
        body: {
          name: name.value.trim(),
          titlePattern: titlePattern.value.trim() || '{page} | {site}',
          timezone: timezone.value.trim() || 'UTC',
          choices: { maxVideoMb: Number(maxVideoMb.value), maxDocumentMb: Number(maxDocumentMb.value) },
        },
      })
      saved.value = data.rebuilding ? 'Saved. Updating the live site now.' : 'Saved.'
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save settings.'
    } finally {
      saving.value = false
    }
  }

  return { loading, saving, error, saved, name, primaryDomain, titlePattern, timezone, maxVideoMb, maxDocumentMb, load, save }
}
