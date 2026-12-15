import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { AgentAuditItem } from '../utils/agents'

export function useAgentActivity(onError: (text: string) => void) {
  const loading = ref(true)
  const items = ref<AgentAuditItem[]>([])
  const total = ref(0)
  const page = ref(1)
  const PAGE_SIZE = 25

  async function load() {
    loading.value = true
    try {
      const data = await api<{ items: AgentAuditItem[]; total: number }>(`/agent/audit?page=${page.value}&pageSize=${PAGE_SIZE}`)
      items.value = data.items
      total.value = data.total
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Could not load the activity log.')
    } finally {
      loading.value = false
    }
  }

  function go(n: number) {
    page.value = n
    void load()
  }

  return { loading, items, total, page, PAGE_SIZE, load, go }
}
