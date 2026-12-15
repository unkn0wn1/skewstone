import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { emptyToNull, type SettingsPayload } from '../utils/settings'
import { DEFAULT_CHECK_LEVELS, type CheckLevels } from '#shared/choices'

export function useChoicesSettings() {
  const loading = ref(true)
  const saving = ref(false)
  const error = ref('')
  const saved = ref('')
  const levels = ref<CheckLevels>({ ...DEFAULT_CHECK_LEVELS })
  const customCode = ref(false)
  const headHtml = ref('')

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const data = await api<SettingsPayload>('/settings')
      const c = data.settings.choices ?? {}
      levels.value = { ...DEFAULT_CHECK_LEVELS, ...(c.checks ?? {}) }
      customCode.value = c.customCode ?? false
      headHtml.value = c.headHtml ?? ''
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
        body: { choices: { checks: { ...levels.value }, customCode: customCode.value, headHtml: emptyToNull(headHtml.value) } },
      })
      saved.value = data.rebuilding ? 'Saved. Updating the live site now.' : 'Saved.'
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save settings.'
    } finally {
      saving.value = false
    }
  }

  return { loading, saving, error, saved, levels, customCode, headHtml, load, save }
}
