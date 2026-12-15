import { ref } from 'vue'
import { api, ApiError } from '../utils/api'

export interface AppShellBackupBanner {
  level: 'danger' | 'warning'
  message: string
}

export function useAppShell(canReview: () => boolean, canManageBackups: () => boolean, reload: () => unknown) {
  const pendingCount = ref(0)
  const backupBanner = ref<AppShellBackupBanner | null>(null)
  const resetError = ref('')
  const resetting = ref(false)

  async function loadPendingCount() {
    if (!canReview()) return
    try {
      const data = await api<{ items: { id: string }[] }>('/reviews?state=pending')
      pendingCount.value = data.items.length
    } catch {
      pendingCount.value = 0
    }
  }

  // Backups (ADR 0028): admins and operators see a banner when the last backup failed, was skipped, or is old.
  async function loadBackupBanner() {
    if (!canManageBackups()) return
    try {
      const data = await api<{ banner: AppShellBackupBanner | null }>('/backups?banner=1')
      backupBanner.value = data.banner
    } catch {
      backupBanner.value = null
    }
  }

  async function confirmReset() {
    resetError.value = ''
    resetting.value = true
    try {
      await api('/demo/reset', { method: 'POST' })
      await reload()
    } catch (err) {
      resetError.value = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Could not reset the demo.'
      resetting.value = false
    }
  }

  return { pendingCount, backupBanner, resetError, resetting, loadPendingCount, loadBackupBanner, confirmReset }
}
