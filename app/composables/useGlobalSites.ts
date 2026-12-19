import { ref } from 'vue'
import { api, ApiError } from '../utils/api'

export interface InstallSite {
  id: string
  slug: string
  name: string
  status: string
  primaryHost: string | null
  lastPublishedAt: string | null
}

export function useGlobalSites() {
  const loading = ref(true)
  const busy = ref(false)
  const error = ref('')
  const sites = ref<InstallSite[]>([])

  async function load() {
    loading.value = true
    error.value = ''
    try {
      sites.value = (await api<{ sites: InstallSite[] }>('/install/sites')).sites
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load sites.'
      sites.value = []
    } finally {
      loading.value = false
    }
  }

  async function setStatus(site: InstallSite, status: 'active' | 'archived') {
    busy.value = true
    error.value = ''
    try {
      await api(`/install/sites/${site.id}/status`, {
        method: 'POST',
        body: { status, reason: status === 'archived' ? 'Archived from Global.' : 'Restored from Global.' },
      })
      await load()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not change the site.'
    } finally {
      busy.value = false
    }
  }

  return { loading, busy, error, sites, load, setStatus }
}
