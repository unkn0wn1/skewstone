import { ref } from 'vue'
import { api, ApiError } from '../utils/api'

export interface SystemSiteRow {
  id: string
  slug: string
  name: string
  status: string
  databaseBytes: number | null
  lastPublishedAt: string | null
  lastRelease: { id: string; kind: string; state: string; createdAt: string } | null
  jobs: { counts: { lane: string; state: string; n: number }[]; oldestQueuedAt: string | null; recentFailures: { id: string; kind: string; lastError: string | null; finishedAt: string | null }[] }
}

export interface GlobalSystemStatus {
  version: string
  node: string
  uptimeSeconds: number
  memoryRssBytes: number
  disk: { freeBytes: number; totalBytes: number } | null
  databasePath: string | null
  lastBackup: { finishedAt: string | null; state: string } | null
  rootDomain: string | null
  cloudflareZone: string | null
  sites: SystemSiteRow[]
}

export function useGlobalSystem() {
  const loading = ref(true)
  const error = ref('')
  const status = ref<GlobalSystemStatus | null>(null)

  async function load() {
    loading.value = true
    error.value = ''
    try {
      status.value = await api<GlobalSystemStatus>('/install/system')
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load system status.'
    } finally {
      loading.value = false
    }
  }

  return { loading, error, status, load }
}
