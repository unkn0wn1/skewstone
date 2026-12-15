import { computed, ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { SITE_VOICE_MAX_CHARS } from '#shared/site-voice'

export interface SiteVoiceView {
  text: string
  limit: number
  length: number
  isUnset: boolean
}

export function useSiteVoice() {
  const loading = ref(true)
  const saving = ref(false)
  const error = ref('')
  const saved = ref('')
  const text = ref('')
  const limit = ref(SITE_VOICE_MAX_CHARS)

  const counterText = computed(() => `${text.value.trim().length.toLocaleString('en-GB')} of ${limit.value.toLocaleString('en-GB')} characters`)

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const view = await api<SiteVoiceView>('/settings/site-voice')
      text.value = view.text
      limit.value = view.limit
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load site voice.'
    } finally {
      loading.value = false
    }
  }

  async function save() {
    saving.value = true
    error.value = ''
    saved.value = ''
    try {
      const view = await api<SiteVoiceView>('/settings/site-voice', { method: 'PUT', body: { text: text.value } })
      text.value = view.text
      limit.value = view.limit
      saved.value = view.isUnset ? 'Cleared. Agents use the short unset sentence until you write a house style.' : 'Saved.'
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save site voice.'
    } finally {
      saving.value = false
    }
  }

  return { loading, saving, error, saved, text, limit, counterText, load, save }
}
