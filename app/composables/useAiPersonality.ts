import { computed, ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { stripSoulComments } from '#shared/soul'

export interface SoulView {
  text: string
  defaultText: string
  strippedLength: number
  limit: number
  rawLimit: number
  isDefault: boolean
}

export function useAiPersonality() {
  const loading = ref(true)
  const saving = ref(false)
  const error = ref('')
  const saved = ref('')
  const text = ref('')
  const savedText = ref('')
  const defaultText = ref('')
  const limit = ref(0)

  const counterText = computed(() => {
    const seen = stripSoulComments(text.value).length.toLocaleString('en-GB')
    return `${seen} of ${limit.value.toLocaleString('en-GB')} characters the AI sees (comments not counted)`
  })

  function apply(view: SoulView) {
    text.value = view.text
    savedText.value = view.text
    defaultText.value = view.defaultText
    limit.value = view.limit
  }

  async function load() {
    loading.value = true
    error.value = ''
    try {
      apply(await api<SoulView>('/settings/soul'))
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load the personality.'
    } finally {
      loading.value = false
    }
  }

  async function save(reloadProposals?: () => Promise<void> | undefined) {
    saving.value = true
    error.value = ''
    saved.value = ''
    try {
      apply(await api<SoulView>('/settings/soul', { method: 'PUT', body: { text: text.value } }))
      saved.value = 'Saved.'
      await reloadProposals?.()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save the personality.'
    } finally {
      saving.value = false
    }
  }

  return { loading, saving, error, saved, text, savedText, defaultText, counterText, apply, load, save }
}
