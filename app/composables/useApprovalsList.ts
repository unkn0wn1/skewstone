import { computed, ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { ReviewListItem } from '../utils/reviews'

export function useApprovalsList() {
  const items = ref<ReviewListItem[]>([])
  const filter = ref<'all' | 'published' | 'failed'>('all')
  const error = ref('')
  const loading = ref(true)
  const shown = computed(() => (filter.value === 'all' ? items.value : items.value.filter((i) => i.state === filter.value)))

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const data = await api<{ items: ReviewListItem[] }>('/reviews')
      items.value = data.items
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load reviews.'
    } finally {
      loading.value = false
    }
  }

  return { items, filter, error, loading, shown, load }
}
