import { ref } from 'vue'
import { api, ApiError } from '../utils/api'

export interface SystemStatus {
  version: string
  node: string
  uptimeSeconds: number
  memoryRssBytes: number
  disk: { freeBytes: number; totalBytes: number } | null
  databaseBytes: number | null
  databasePath: string | null
  lastRelease: { id: string; kind: string; state: string; createdAt: string } | null
  lastBackup: { finishedAt: string | null; state: string } | null
  jobs: { counts: { lane: string; state: string; n: number }[]; oldestQueuedAt: string | null; recentFailures: { id: string; kind: string; lastError: string | null; finishedAt: string | null }[] }
}

export function useSystemSettings() {
  const loading = ref(true)
  const error = ref('')
  const status = ref<SystemStatus | null>(null)

  async function load() {
    loading.value = true
    error.value = ''
    try {
      status.value = await api<SystemStatus>('/system')
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load system status.'
    } finally {
      loading.value = false
    }
  }

  return { loading, error, status, load }
}
