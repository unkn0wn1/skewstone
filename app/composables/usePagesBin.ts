import { ref } from 'vue'
import { api, ApiError } from '../utils/api'

export interface BinItem {
  id: string
  title: string
  path: string | null
  deletedAt: string
}

export function usePagesBin() {
  const items = ref<BinItem[]>([])
  const loading = ref(true)
  const error = ref('')
  const notice = ref('')
  const restoring = ref<string | null>(null)

  async function load() {
    loading.value = true
    error.value = ''
    try {
      items.value = (await api<{ items: BinItem[] }>('/pages/bin')).items
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load the bin.'
    } finally {
      loading.value = false
    }
  }

  async function restore(item: BinItem) {
    restoring.value = item.id
    error.value = ''
    notice.value = ''
    try {
      const result = await api<{ page: { id: string; path: string }; moved: boolean }>(`/pages/${item.id}/restore`, { method: 'POST', body: {} })
      notice.value = result.moved
        ? `“${item.title}” is back as a draft at ${result.page.path}, because its old address or parent was taken.`
        : `“${item.title}” is back.`
      items.value = items.value.filter((i) => i.id !== item.id)
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not restore that page.'
    } finally {
      restoring.value = null
    }
  }

  return { items, loading, error, notice, restoring, load, restore }
}
