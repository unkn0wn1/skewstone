import { ref } from 'vue'
import { navigateTo } from 'nuxt/app'
import { api, ApiError } from '../utils/api'
import type { WorkflowState } from '#shared/workflow'

export interface TemplateItem {
  id: string
  key: string
  label: string
  state: WorkflowState
  live: boolean
  hasUnpublishedChanges: boolean
  updatedAt: string
}

export function useTemplatesList() {
  const items = ref<TemplateItem[]>([])
  const loading = ref(true)
  const error = ref('')
  const creating = ref(false)
  const newLabel = ref('')
  const newKey = ref('')

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const data = await api<{ items: TemplateItem[] }>('/templates')
      items.value = data.items
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load page types.'
    } finally {
      loading.value = false
    }
  }

  async function create() {
    if (!newLabel.value.trim() || !newKey.value.trim()) return
    creating.value = true
    error.value = ''
    try {
      const created = await api<{ id: string }>('/templates', {
        method: 'POST',
        body: { key: newKey.value.trim().toLowerCase(), rules: { label: newLabel.value.trim(), allowedBlocks: ['RichText'], requiredBlocks: [], startingBlocks: [] } },
      })
      await navigateTo(`/templates/${created.id}`)
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not create that page type.'
      creating.value = false
    }
  }

  return { items, loading, error, creating, newLabel, newKey, load, create }
}
