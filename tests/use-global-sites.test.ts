import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useGlobalSites, type InstallSite } from '../app/composables/useGlobalSites'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const harbour: InstallSite = {
  id: 'site_h',
  slug: 'harbour',
  name: 'Harbour',
  status: 'active',
  primaryHost: 'harbour.example.org',
  lastPublishedAt: '2026-12-01T00:00:00.000Z',
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useGlobalSites', () => {
  it('loads the install site list', async () => {
    apiMock.mockResolvedValueOnce({ sites: [harbour] })
    const screen = useGlobalSites()
    await screen.load()
    expect(apiMock).toHaveBeenCalledWith('/install/sites')
    expect(screen.sites.value).toEqual([harbour])
    expect(screen.error.value).toBe('')
  })

  it('archives a site and reloads the list', async () => {
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce({ sites: [{ ...harbour, status: 'archived' }] })
    const screen = useGlobalSites()
    await screen.setStatus(harbour, 'archived')
    expect(apiMock).toHaveBeenNthCalledWith(1, '/install/sites/site_h/status', {
      method: 'POST',
      body: { status: 'archived', reason: 'Archived from Global.' },
    })
    expect(screen.sites.value[0]?.status).toBe('archived')
  })

  it('shows the server message when the list is refused', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Only an operator can do that.'))
    const screen = useGlobalSites()
    await screen.load()
    expect(screen.error.value).toBe('Only an operator can do that.')
    expect(screen.sites.value).toEqual([])
  })
})
