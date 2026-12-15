import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useAppShell, type AppShellBackupBanner } from '../app/composables/useAppShell'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const danger: AppShellBackupBanner = { level: 'danger', message: 'The last backup failed.' }
const warning: AppShellBackupBanner = { level: 'warning', message: 'The last backup is old.' }

function screenOf(canReview = () => true, canManageBackups = () => true, reload = vi.fn()) {
  return { shell: useAppShell(canReview, canManageBackups, reload), reload }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useAppShell', () => {
  it('starts with no pending reviews, no banner, and an idle reset', () => {
    const { shell } = screenOf()
    expect(shell.pendingCount.value).toBe(0)
    expect(shell.backupBanner.value).toBeNull()
    expect(shell.resetError.value).toBe('')
    expect(shell.resetting.value).toBe(false)
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('skips the pending count when the person cannot review, and reads the permission at call time', async () => {
    let allowed = false
    const { shell } = screenOf(() => allowed, () => false)
    shell.pendingCount.value = 4
    await shell.loadPendingCount()
    expect(apiMock).not.toHaveBeenCalled()
    expect(shell.pendingCount.value).toBe(4)
    expect(shell.resetError.value).toBe('')
    expect(shell.resetting.value).toBe(false)

    allowed = true
    apiMock.mockResolvedValueOnce({ items: [{ id: 'rev_1' }, { id: 'rev_2' }] })
    await shell.loadPendingCount()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/reviews?state=pending')
    expect(shell.pendingCount.value).toBe(2)
  })

  it('counts the pending reviews, including an empty list', async () => {
    const { shell } = screenOf()
    shell.pendingCount.value = 9
    shell.resetError.value = 'Earlier problem.'
    apiMock.mockResolvedValueOnce({ items: [{ id: 'rev_1' }] })
    await shell.loadPendingCount()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/reviews?state=pending')
    expect(shell.pendingCount.value).toBe(1)
    expect(shell.resetError.value).toBe('Earlier problem.')
    expect(shell.resetting.value).toBe(false)

    apiMock.mockResolvedValueOnce({ items: [] })
    await shell.loadPendingCount()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/reviews?state=pending')
    expect(shell.pendingCount.value).toBe(0)
  })

  it('sets the pending count to 0 when the request fails', async () => {
    const { shell } = screenOf()
    shell.pendingCount.value = 3
    shell.backupBanner.value = danger
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))
    await shell.loadPendingCount()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/reviews?state=pending')
    expect(shell.pendingCount.value).toBe(0)
    expect(shell.backupBanner.value).toEqual(danger)
    expect(shell.resetError.value).toBe('')
    expect(shell.resetting.value).toBe(false)

    shell.pendingCount.value = 3
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await shell.loadPendingCount()
    expect(shell.pendingCount.value).toBe(0)

    shell.pendingCount.value = 3
    apiMock.mockRejectedValueOnce('nope')
    await shell.loadPendingCount()
    expect(shell.pendingCount.value).toBe(0)
    expect(shell.backupBanner.value).toEqual(danger)
    expect(apiMock).toHaveBeenCalledTimes(3)
  })

  it('skips the backup banner when the person cannot manage backups, and reads the permission at call time', async () => {
    let allowed = false
    const { shell } = screenOf(() => false, () => allowed)
    shell.backupBanner.value = warning
    await shell.loadBackupBanner()
    expect(apiMock).not.toHaveBeenCalled()
    expect(shell.backupBanner.value).toEqual(warning)
    expect(shell.pendingCount.value).toBe(0)

    allowed = true
    apiMock.mockResolvedValueOnce({ banner: danger })
    await shell.loadBackupBanner()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/backups?banner=1')
    expect(shell.backupBanner.value).toEqual(danger)
  })

  it('loads the backup banner, including when the server has none', async () => {
    const { shell } = screenOf()
    shell.resetError.value = 'Earlier problem.'
    apiMock.mockResolvedValueOnce({ banner: warning })
    await shell.loadBackupBanner()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/backups?banner=1')
    expect(shell.backupBanner.value).toEqual(warning)
    expect(shell.pendingCount.value).toBe(0)
    expect(shell.resetError.value).toBe('Earlier problem.')
    expect(shell.resetting.value).toBe(false)

    apiMock.mockResolvedValueOnce({ banner: null })
    await shell.loadBackupBanner()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/backups?banner=1')
    expect(shell.backupBanner.value).toBeNull()
  })

  it('clears the backup banner when the request fails', async () => {
    const { shell } = screenOf()
    shell.backupBanner.value = danger
    shell.pendingCount.value = 2
    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Backups are down.'))
    await shell.loadBackupBanner()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/backups?banner=1')
    expect(shell.backupBanner.value).toBeNull()
    expect(shell.pendingCount.value).toBe(2)
    expect(shell.resetError.value).toBe('')

    shell.backupBanner.value = warning
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await shell.loadBackupBanner()
    expect(shell.backupBanner.value).toBeNull()

    shell.backupBanner.value = danger
    apiMock.mockRejectedValueOnce('nope')
    await shell.loadBackupBanner()
    expect(shell.backupBanner.value).toBeNull()
    expect(shell.pendingCount.value).toBe(2)
    expect(apiMock).toHaveBeenCalledTimes(3)
  })

  it('posts a demo reset and reloads, and stays busy', async () => {
    let resolveReset: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveReset = resolve }))
    const { shell, reload } = screenOf()
    shell.pendingCount.value = 2
    shell.backupBanner.value = warning
    shell.resetError.value = 'Earlier problem.'

    const pending = shell.confirmReset()
    expect(shell.resetting.value).toBe(true)
    expect(shell.resetError.value).toBe('')
    expect(shell.pendingCount.value).toBe(2)
    expect(shell.backupBanner.value).toEqual(warning)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/demo/reset', { method: 'POST' })
    expect(reload).not.toHaveBeenCalled()

    resolveReset({})
    await pending
    expect(reload).toHaveBeenCalledTimes(1)
    expect(shell.resetting.value).toBe(true)
    expect(shell.resetError.value).toBe('')
    expect(shell.pendingCount.value).toBe(2)
    expect(shell.backupBanner.value).toEqual(warning)
  })

  it('shows the server message, the error text, or a plain line when a reset fails', async () => {
    const { shell, reload } = screenOf()
    shell.pendingCount.value = 2
    shell.backupBanner.value = danger
    shell.resetError.value = 'Earlier problem.'
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'Someone else is resetting this demo.'))
    await shell.confirmReset()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/demo/reset', { method: 'POST' })
    expect(shell.resetError.value).toBe('Someone else is resetting this demo.')
    expect(shell.resetting.value).toBe(false)
    expect(reload).not.toHaveBeenCalled()
    expect(shell.pendingCount.value).toBe(2)
    expect(shell.backupBanner.value).toEqual(danger)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await shell.confirmReset()
    expect(shell.resetError.value).toBe('offline')
    expect(shell.resetting.value).toBe(false)
    expect(reload).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce('nope')
    await shell.confirmReset()
    expect(shell.resetError.value).toBe('Could not reset the demo.')
    expect(shell.resetting.value).toBe(false)
    expect(reload).not.toHaveBeenCalled()
    expect(shell.pendingCount.value).toBe(2)
    expect(shell.backupBanner.value).toEqual(danger)
    expect(apiMock).toHaveBeenCalledTimes(3)
  })

  it('shows the reload failure as a reset error and stops the busy state', async () => {
    const reload = vi.fn(() => {
      throw new Error('navigation failed')
    })
    const { shell } = screenOf(() => true, () => true, reload)
    apiMock.mockResolvedValueOnce({})
    await shell.confirmReset()
    expect(apiMock).toHaveBeenCalledWith('/demo/reset', { method: 'POST' })
    expect(reload).toHaveBeenCalledTimes(1)
    expect(shell.resetError.value).toBe('navigation failed')
    expect(shell.resetting.value).toBe(false)

    reload.mockImplementationOnce(() => {
      throw 'nope'
    })
    apiMock.mockResolvedValueOnce({})
    await shell.confirmReset()
    expect(shell.resetError.value).toBe('Could not reset the demo.')
    expect(shell.resetting.value).toBe(false)
  })
})
