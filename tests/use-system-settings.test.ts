import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useSystemSettings, type SystemStatus } from '../app/composables/useSystemSettings'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const status: SystemStatus = {
  version: '1.2.3',
  node: 'v22.0.0',
  uptimeSeconds: 3661,
  memoryRssBytes: 50_000_000,
  disk: { freeBytes: 1_000, totalBytes: 2_000 },
  databaseBytes: 4096,
  databasePath: '/data/site.db',
  lastRelease: { id: 'rel_1', kind: 'publish', state: 'live', createdAt: '2026-01-01T00:00:00.000Z' },
  lastBackup: { finishedAt: '2026-01-02T00:00:00.000Z', state: 'ok' },
  jobs: {
    counts: [{ lane: 'publish', state: 'queued', n: 2 }],
    oldestQueuedAt: '2026-01-01T00:00:00.000Z',
    recentFailures: [{ id: 'job_1', kind: 'publish', lastError: 'disk full', finishedAt: '2026-01-01T01:00:00.000Z' }],
  },
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useSystemSettings', () => {
  it('loads system status', async () => {
    apiMock.mockResolvedValueOnce(status)
    const screen = useSystemSettings()
    expect(screen.loading.value).toBe(true)
    expect(screen.status.value).toBeNull()
    expect(screen.error.value).toBe('')

    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/system')
    expect(screen.status.value).toEqual(status)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('stays loading until status returns, and clears an earlier error while it waits', async () => {
    let resolveStatus: (value: SystemStatus) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveStatus = resolve }))
    const screen = useSystemSettings()
    screen.error.value = 'Earlier problem.'

    const pending = screen.load()

    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.status.value).toBeNull()
    resolveStatus(status)
    await pending
    expect(screen.loading.value).toBe(false)
    expect(screen.status.value).toEqual(status)
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when status fails to load, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Operators only.'))
    const screen = useSystemSettings()
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/system')
    expect(screen.error.value).toBe('Operators only.')
    expect(screen.loading.value).toBe(false)
    expect(screen.status.value).toBeNull()

    apiMock.mockResolvedValueOnce(status)
    await screen.load()
    expect(screen.status.value).toEqual(status)
    expect(screen.error.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load system status.')
    expect(screen.status.value).toEqual(status)
    expect(screen.loading.value).toBe(false)
  })
})
