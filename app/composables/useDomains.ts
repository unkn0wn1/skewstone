import { ref } from 'vue'
import { api, ApiError } from '../utils/api'

export interface Domain {
  id: string
  hostname: string
  kind: 'builtin' | 'custom'
  role: 'primary' | 'redirect'
  status: string
  reason: string | null
  records: { type: string; name: string; value: string; note: string }[]
}

export interface DomainList {
  provider: string
  editable: boolean
  operatorConfirms: boolean
  domains: Domain[]
}

export function useDomains() {
  const data = ref<DomainList | null>(null)
  const hostname = ref('')
  const error = ref('')
  const busy = ref(false)

  async function run(task: () => Promise<DomainList>) {
    busy.value = true
    error.value = ''
    try {
      data.value = await task()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Something went wrong.'
    } finally {
      busy.value = false
    }
  }

  function load() {
    return run(() => api<DomainList>('/domains'))
  }

  function change(body: Record<string, string>) {
    return run(() => api<DomainList>('/domains', { method: 'POST', body }))
  }

  async function add() {
    await change({ change: 'add', hostname: hostname.value })
    if (!error.value) hostname.value = ''
  }

  return { data, hostname, error, busy, load, change, add }
}
