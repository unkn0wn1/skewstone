import { getCurrentInstance, onBeforeUnmount, ref, type Ref } from 'vue'
import { api, ApiError } from '../utils/api'

export interface BackupSettings {
  dir: string | null
  effectiveDir: string
  encrypt: boolean
  hasKey: boolean
  keyFingerprint: string | null
  keyCreatedAt: string | null
  encrypting: boolean
}

export interface BackupRun {
  id: string
  startedAt: string
  finishedAt: string | null
  state: 'running' | 'ok' | 'failed' | 'skipped'
  reason: string | null
  path: string | null
  bytes: number | null
  files: number | null
  encrypted: boolean
  trigger: string
}

export interface BackupStored {
  name: string
  createdAt: string | null
  bytes: number | null
  encrypted: boolean | null
}

export interface BackupStatus {
  settings: BackupSettings
  runs: BackupRun[]
  banner: { level: 'danger' | 'warning'; message: string } | null
  stored: BackupStored[]
  defaultDir: string
}

async function runBackupAction<T>(
  state: { busy: Ref<boolean>; error: Ref<string>; saved: Ref<string> },
  fn: () => Promise<T>,
  done: string,
  failed: string,
): Promise<T | null> {
  state.busy.value = true
  state.error.value = ''
  state.saved.value = ''
  try {
    const result = await fn()
    state.saved.value = done
    return result
  } catch (err) {
    state.error.value = err instanceof ApiError ? err.message : failed
    return null
  } finally {
    state.busy.value = false
  }
}

export function useBackups() {
  const loading = ref(true)
  const busy = ref(false)
  const error = ref('')
  const saved = ref('')
  const status = ref<BackupStatus | null>(null)
  const dir = ref('')
  const encrypt = ref(false)
  const keyShown = ref<{ key: string; fingerprint: string } | null>(null)
  const confirmReplace = ref(false)
  const copied = ref(false)
  let reloadTimer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  function clearReloadTimer() {
    if (!reloadTimer) return
    clearTimeout(reloadTimer)
    reloadTimer = null
  }

  if (getCurrentInstance()) {
    onBeforeUnmount(() => {
      disposed = true
      clearReloadTimer()
    })
  }

  function apply(data: BackupStatus) {
    status.value = data
    dir.value = data.settings.dir ?? ''
    encrypt.value = data.settings.encrypt
  }

  async function load() {
    loading.value = true
    error.value = ''
    try {
      apply(await api<BackupStatus>('/backups'))
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load backups.'
    } finally {
      loading.value = false
    }
  }

  const run = <T>(fn: () => Promise<T>, done: string, failed: string) => runBackupAction({ busy, error, saved }, fn, done, failed)

  async function saveSettings() {
    const data = await run(() => api<BackupStatus>('/backups/settings', { method: 'PUT', body: { dir: dir.value.trim() || null, encrypt: encrypt.value } }), 'Backup settings saved.', 'Could not save the backup settings.')
    if (data) apply(data)
  }

  async function generateKey(replace: boolean) {
    confirmReplace.value = false
    const made = await run(() => api<{ key: string; fingerprint: string }>('/backups/key', { method: 'POST', body: { replace } }), '', 'Could not generate a backup key.')
    if (made) {
      keyShown.value = made
      copied.value = false
      await load()
    }
  }

  async function backUpNow() {
    await run(() => api('/backups', { method: 'POST', body: {} }), 'A backup has been queued. Its result appears below when it finishes.', 'Could not start a backup.')
    if (disposed) return
    clearReloadTimer()
    reloadTimer = setTimeout(() => {
      reloadTimer = null
      if (!disposed) void load()
    }, 4000)
  }

  return {
    loading, busy, error, saved, status, dir, encrypt, keyShown, confirmReplace, copied,
    load, saveSettings, generateKey, backUpNow,
  }
}
