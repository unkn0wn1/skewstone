import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRenderer, defineComponent } from 'vue'
import { ApiError, api } from '../app/utils/api'
import { useBackups, type BackupRun, type BackupStatus, type BackupStored } from '../app/composables/useBackups'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const run: BackupRun = {
  id: 'run_1',
  startedAt: '2026-01-02T00:00:00.000Z',
  finishedAt: '2026-01-02T00:01:00.000Z',
  state: 'ok',
  reason: null,
  path: '/var/backups/backup-20260102',
  bytes: 2048,
  files: 3,
  encrypted: true,
  trigger: 'manual',
}

const stored: BackupStored = { name: 'backup-20260102', createdAt: '2026-01-02T00:01:00.000Z', bytes: 2048, encrypted: true }

const loaded: BackupStatus = {
  settings: {
    dir: '/var/backups',
    effectiveDir: '/var/backups',
    encrypt: true,
    hasKey: true,
    keyFingerprint: 'abcdabcdabcdabcd',
    keyCreatedAt: '2026-01-01T00:00:00.000Z',
    encrypting: false,
  },
  runs: [run],
  banner: { level: 'warning', message: 'Copy the folder off this server.' },
  stored: [stored],
  defaultDir: '/opt/skewstone/backups',
}

const cleared: BackupStatus = {
  ...loaded,
  settings: { ...loaded.settings, dir: null, encrypt: false, effectiveDir: '/opt/skewstone/backups', hasKey: false, keyFingerprint: null, keyCreatedAt: null },
  banner: null,
  runs: [],
  stored: [],
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  apiMock.mockReset()
})

describe('useBackups', () => {
  it('loads backup status and fills the folder and the encrypt tick from it', async () => {
    apiMock.mockResolvedValueOnce(loaded)
    const screen = useBackups()
    expect(screen.loading.value).toBe(true)
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.status.value).toBeNull()
    expect(screen.dir.value).toBe('')
    expect(screen.encrypt.value).toBe(false)
    expect(screen.keyShown.value).toBeNull()
    expect(screen.confirmReplace.value).toBe(false)
    expect(screen.copied.value).toBe(false)

    screen.dir.value = 'typed but not saved'
    screen.encrypt.value = false
    screen.saved.value = 'Keep this note.'
    screen.error.value = 'Earlier problem.'
    const pending = screen.load()
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('Keep this note.')
    expect(screen.dir.value).toBe('typed but not saved')
    await pending

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/backups')
    expect(screen.status.value).toEqual(loaded)
    expect(screen.dir.value).toBe('/var/backups')
    expect(screen.encrypt.value).toBe(true)
    expect(screen.saved.value).toBe('Keep this note.')
    expect(screen.loading.value).toBe(false)
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('shows an empty folder when the saved directory is null', async () => {
    apiMock.mockResolvedValueOnce(cleared)
    const screen = useBackups()
    screen.dir.value = '/var/backups'
    screen.encrypt.value = true
    await screen.load()
    expect(apiMock).toHaveBeenCalledWith('/backups')
    expect(screen.status.value).toEqual(cleared)
    expect(screen.dir.value).toBe('')
    expect(screen.encrypt.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    apiMock.mockResolvedValueOnce(loaded)
    const screen = useBackups()
    await screen.load()

    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Operators only.'))
    await screen.load()
    expect(apiMock).toHaveBeenLastCalledWith('/backups')
    expect(screen.error.value).toBe('Operators only.')
    expect(screen.loading.value).toBe(false)
    expect(screen.status.value).toEqual(loaded)
    expect(screen.dir.value).toBe('/var/backups')
    expect(screen.encrypt.value).toBe(true)
    expect(screen.saved.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load backups.')
    expect(screen.loading.value).toBe(false)
    expect(screen.status.value).toEqual(loaded)
    expect(screen.dir.value).toBe('/var/backups')
    expect(screen.encrypt.value).toBe(true)
  })

  it('saves the trimmed folder and the encrypt tick, then shows what the server stored', async () => {
    const screen = useBackups()
    screen.loading.value = false
    screen.dir.value = '  /opt/nightly  '
    screen.encrypt.value = true
    screen.error.value = 'Earlier problem.'
    screen.saved.value = 'Old note.'
    screen.status.value = loaded
    let resolveSave: (value: BackupStatus) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))
    const pending = screen.saveSettings()
    expect(screen.busy.value).toBe(true)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.dir.value).toBe('  /opt/nightly  ')
    expect(screen.encrypt.value).toBe(true)
    expect(screen.status.value).toEqual(loaded)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/backups/settings', { method: 'PUT', body: { dir: '/opt/nightly', encrypt: true } })

    const storedAs = { ...cleared, settings: { ...cleared.settings, dir: '/opt/nightly', encrypt: true, effectiveDir: '/opt/nightly' } }
    resolveSave(storedAs)
    await pending
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.saved.value).toBe('Backup settings saved.')
    expect(screen.error.value).toBe('')
    expect(screen.status.value).toEqual(storedAs)
    expect(screen.dir.value).toBe('/opt/nightly')
    expect(screen.encrypt.value).toBe(true)
    expect(apiMock).toHaveBeenCalledTimes(1)

    screen.dir.value = '   '
    screen.encrypt.value = false
    apiMock.mockResolvedValueOnce(cleared)
    await screen.saveSettings()
    expect(apiMock).toHaveBeenLastCalledWith('/backups/settings', { method: 'PUT', body: { dir: null, encrypt: false } })
    expect(screen.status.value).toEqual(cleared)
    expect(screen.dir.value).toBe('')
    expect(screen.encrypt.value).toBe(false)
    expect(screen.saved.value).toBe('Backup settings saved.')
    expect(screen.busy.value).toBe(false)
  })

  it('shows the server message when a save fails, and a plain line for anything else', async () => {
    const screen = useBackups()
    screen.dir.value = '  /keep  '
    screen.encrypt.value = true
    screen.status.value = loaded
    screen.saved.value = 'Backup settings saved.'
    apiMock.mockRejectedValueOnce(new ApiError(400, 'invalid', 'That folder is inside the data directory.'))
    await screen.saveSettings()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/backups/settings', { method: 'PUT', body: { dir: '/keep', encrypt: true } })
    expect(screen.error.value).toBe('That folder is inside the data directory.')
    expect(screen.saved.value).toBe('')
    expect(screen.busy.value).toBe(false)
    expect(screen.status.value).toEqual(loaded)
    expect(screen.dir.value).toBe('  /keep  ')
    expect(screen.encrypt.value).toBe(true)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.saveSettings()
    expect(screen.error.value).toBe('Could not save the backup settings.')
    expect(screen.saved.value).toBe('')
    expect(screen.status.value).toEqual(loaded)
    expect(screen.dir.value).toBe('  /keep  ')
    expect(screen.encrypt.value).toBe(true)
    expect(screen.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('generates a key, closes the replace prompt, and reloads the list', async () => {
    const screen = useBackups()
    screen.loading.value = false
    screen.confirmReplace.value = true
    screen.copied.value = true
    screen.saved.value = 'Backup settings saved.'
    screen.error.value = 'Earlier problem.'
    screen.dir.value = 'unsaved'
    screen.status.value = loaded
    let resolveKey: (value: { key: string; fingerprint: string }) => void = () => {}
    let resolveList: (value: BackupStatus) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveKey = resolve }))
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))
    const pending = screen.generateKey(true)
    expect(screen.confirmReplace.value).toBe(false)
    expect(screen.busy.value).toBe(true)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.keyShown.value).toBeNull()
    expect(screen.copied.value).toBe(true)
    expect(screen.dir.value).toBe('unsaved')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/backups/key', { method: 'POST', body: { replace: true } })

    resolveKey({ key: 'NEWKEY==', fingerprint: 'ff00112233445566' })
    await Promise.resolve()
    await Promise.resolve()
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(true)
    expect(screen.keyShown.value).toEqual({ key: 'NEWKEY==', fingerprint: 'ff00112233445566' })
    expect(screen.copied.value).toBe(false)
    expect(screen.saved.value).toBe('')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/backups')

    const withKey: BackupStatus = { ...loaded, settings: { ...loaded.settings, hasKey: true, keyFingerprint: 'ff00112233445566' } }
    resolveList(withKey)
    await pending
    expect(screen.loading.value).toBe(false)
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.status.value).toEqual(withKey)
    expect(screen.dir.value).toBe('/var/backups')
    expect(screen.encrypt.value).toBe(true)
    expect(screen.keyShown.value).toEqual({ key: 'NEWKEY==', fingerprint: 'ff00112233445566' })
    expect(screen.copied.value).toBe(false)
    expect(screen.confirmReplace.value).toBe(false)
  })

  it('shows the server message when a key fails, and a plain line for anything else', async () => {
    const screen = useBackups()
    const shown = { key: 'OLDKEY==', fingerprint: '0011223344556677' }
    screen.keyShown.value = shown
    screen.copied.value = true
    screen.confirmReplace.value = true
    screen.saved.value = 'Backup settings saved.'
    screen.status.value = loaded
    screen.dir.value = 'unsaved'
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'A key already exists.'))
    await screen.generateKey(false)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/backups/key', { method: 'POST', body: { replace: false } })
    expect(screen.error.value).toBe('A key already exists.')
    expect(screen.saved.value).toBe('')
    expect(screen.busy.value).toBe(false)
    expect(screen.confirmReplace.value).toBe(false)
    expect(screen.keyShown.value).toEqual(shown)
    expect(screen.copied.value).toBe(true)
    expect(screen.status.value).toEqual(loaded)
    expect(screen.dir.value).toBe('unsaved')

    screen.confirmReplace.value = true
    screen.saved.value = 'Backup settings saved.'
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.generateKey(true)
    expect(apiMock).toHaveBeenLastCalledWith('/backups/key', { method: 'POST', body: { replace: true } })
    expect(screen.error.value).toBe('Could not generate a backup key.')
    expect(screen.saved.value).toBe('')
    expect(screen.keyShown.value).toEqual(shown)
    expect(screen.copied.value).toBe(true)
    expect(screen.confirmReplace.value).toBe(false)
    expect(screen.status.value).toEqual(loaded)
    expect(screen.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('keeps the new key on screen when the reload after generating it fails', async () => {
    const screen = useBackups()
    screen.dir.value = 'unsaved'
    screen.encrypt.value = true
    screen.status.value = loaded
    screen.copied.value = true
    apiMock.mockResolvedValueOnce({ key: 'NEWKEY==', fingerprint: 'ff00112233445566' }).mockRejectedValueOnce(new ApiError(500, 'internal', 'List is down.'))
    await screen.generateKey(false)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/backups/key', { method: 'POST', body: { replace: false } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/backups')
    expect(screen.keyShown.value).toEqual({ key: 'NEWKEY==', fingerprint: 'ff00112233445566' })
    expect(screen.copied.value).toBe(false)
    expect(screen.error.value).toBe('List is down.')
    expect(screen.saved.value).toBe('')
    expect(screen.dir.value).toBe('unsaved')
    expect(screen.encrypt.value).toBe(true)
    expect(screen.status.value).toEqual(loaded)
    expect(screen.loading.value).toBe(false)
    expect(screen.busy.value).toBe(false)

    apiMock.mockResolvedValueOnce({ key: 'OTHER==', fingerprint: 'aabbccddeeff0011' }).mockRejectedValueOnce(new Error('offline'))
    await screen.generateKey(false)
    expect(screen.error.value).toBe('Could not load backups.')
    expect(screen.keyShown.value).toEqual({ key: 'OTHER==', fingerprint: 'aabbccddeeff0011' })
    expect(screen.dir.value).toBe('unsaved')
    expect(screen.loading.value).toBe(false)
  })

  it('queues a backup and reloads four seconds later, leaving the note up', async () => {
    const screen = useBackups()
    screen.loading.value = false
    screen.error.value = 'Earlier problem.'
    screen.saved.value = 'Old note.'
    screen.status.value = null
    screen.keyShown.value = { key: 'KEEP==', fingerprint: 'ff' }
    apiMock.mockResolvedValueOnce({ jobId: 'job_1' }).mockResolvedValueOnce(loaded)
    const pending = screen.backUpNow()
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    await pending
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/backups', { method: 'POST', body: {} })
    expect(screen.busy.value).toBe(false)
    expect(screen.saved.value).toBe('A backup has been queued. Its result appears below when it finishes.')
    expect(screen.error.value).toBe('')
    expect(screen.loading.value).toBe(false)
    expect(screen.status.value).toBeNull()
    expect(screen.keyShown.value).toEqual({ key: 'KEEP==', fingerprint: 'ff' })

    await vi.advanceTimersByTimeAsync(3999)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(screen.loading.value).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/backups')
    expect(screen.status.value).toEqual(loaded)
    expect(screen.dir.value).toBe('/var/backups')
    expect(screen.encrypt.value).toBe(true)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('A backup has been queued. Its result appears below when it finishes.')
    expect(screen.keyShown.value).toEqual({ key: 'KEEP==', fingerprint: 'ff' })
  })

  it('shows the server message when a backup fails to start, and a plain line for anything else, then still reloads', async () => {
    const screen = useBackups()
    screen.saved.value = 'Old note.'
    screen.status.value = loaded
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Backups are turned off.')).mockResolvedValueOnce(cleared)
    await screen.backUpNow()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/backups', { method: 'POST', body: {} })
    expect(screen.error.value).toBe('Backups are turned off.')
    expect(screen.saved.value).toBe('')
    expect(screen.busy.value).toBe(false)
    expect(screen.status.value).toEqual(loaded)

    await vi.advanceTimersByTimeAsync(4000)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/backups')
    expect(screen.error.value).toBe('')
    expect(screen.status.value).toEqual(cleared)
    expect(screen.dir.value).toBe('')
    expect(screen.loading.value).toBe(false)

    screen.saved.value = 'Old note.'
    apiMock.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'))
    await screen.backUpNow()
    expect(screen.error.value).toBe('Could not start a backup.')
    expect(screen.saved.value).toBe('')
    expect(screen.busy.value).toBe(false)
    expect(screen.status.value).toEqual(cleared)

    await vi.advanceTimersByTimeAsync(4000)
    expect(apiMock).toHaveBeenLastCalledWith('/backups')
    expect(screen.error.value).toBe('Could not load backups.')
    expect(screen.status.value).toEqual(cleared)
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(4)
  })

  it('cancels the delayed reload timer when unmounted', async () => {
    let screen!: ReturnType<typeof useBackups>
    const { createApp } = createRenderer({
      patchProp() {},
      insert() {},
      remove() {},
      createElement: (tag) => ({ tag }),
      createText: (text) => ({ text }),
      createComment: (text) => ({ text }),
      setText() {},
      setElementText() {},
      parentNode: () => null,
      nextSibling: () => null,
    })
    const app = createApp(defineComponent({
      setup() {
        screen = useBackups()
        return () => null
      },
    }))
    app.mount({ tag: 'root' })

    apiMock.mockResolvedValueOnce({ jobId: 'job_1' }).mockResolvedValueOnce(loaded)
    await screen.backUpNow()
    expect(apiMock).toHaveBeenCalledTimes(1)

    app.unmount()
    await vi.advanceTimersByTimeAsync(5000)
    expect(apiMock).toHaveBeenCalledTimes(1)
  })
})
