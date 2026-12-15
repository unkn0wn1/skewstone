import { ref } from 'vue'
import { api, ApiError } from '../utils/api'

interface GlassSettings {
  settings: { glass?: { enabled?: boolean } }
}

export function useGlassSetting() {
  const enabled = ref(false)
  const loaded = ref(false)
  const saving = ref(false)
  const message = ref('')
  const error = ref('')

  async function load() {
    try {
      const data = await api<GlassSettings>('/settings')
      enabled.value = data.settings.glass?.enabled ?? false
      loaded.value = true
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load the glass setting.'
    }
  }

  async function save() {
    saving.value = true
    error.value = ''
    message.value = ''
    try {
      const r = await api<{ rebuilding?: boolean }>('/settings', { method: 'PATCH', body: { glass: { enabled: enabled.value } } })
      message.value = (enabled.value ? 'Liquid Glass is on.' : 'Liquid Glass is off.') + (r.rebuilding ? ' The public site is being rebuilt.' : '')
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save.'
    } finally {
      saving.value = false
    }
  }

  return { enabled, loaded, saving, message, error, load, save }
}
