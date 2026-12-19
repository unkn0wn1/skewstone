import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useGlobalSystem, type GlobalSystemStatus } from '../app/composables/useGlobalSystem'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const status: GlobalSystemStatus = {
  version: '1.2.3',
  node: 'v22.0.0',
  uptimeSeconds: 3661,
  memoryRssBytes: 50_000_000,
  disk: { freeBytes: 1_000, totalBytes: 2_000 },
  databasePath: '/data',
  lastBackup: { finishedAt: '2026-01-02T00:00:00.000Z', state: 'ok' },
  rootDomain: null,
  cloudflareZone: null,
  sites: [{
    id: 'site_1',
    slug: 'harbour',
    name: 'Harbour',
    status: 'active',
    databaseBytes: 4096,
    lastPublishedAt: null,
    lastRelease: null,
    jobs: { counts: [], oldestQueuedAt: null, recentFailures: [] },
  }],
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useGlobalSystem', () => {
  it('loads install system status', async () => {
    apiMock.mockResolvedValueOnce(status)
    const screen = useGlobalSystem()
    await screen.load()
    expect(apiMock).toHaveBeenCalledWith('/install/system')
    expect(screen.status.value).toEqual(status)
  })

  it('shows the server message when status fails to load', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Only an operator can do that.'))
    const screen = useGlobalSystem()
    await screen.load()
    expect(screen.error.value).toBe('Only an operator can do that.')
    expect(screen.status.value).toBeNull()
  })
})
