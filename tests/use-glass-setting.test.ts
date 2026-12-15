import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useGlassSetting } from '../app/composables/useGlassSetting'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

afterEach(() => {
  vi.unstubAllGlobals()
  apiMock.mockReset()
})

describe('useGlassSetting', () => {
  it('loads the glass switch from settings, and treats a missing switch as off', async () => {
    apiMock.mockResolvedValueOnce({ settings: { glass: { enabled: true } } })
    const on = useGlassSetting()
    expect(on.loaded.value).toBe(false)
    await on.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings')
    expect(on.enabled.value).toBe(true)
    expect(on.loaded.value).toBe(true)
    expect(on.error.value).toBe('')

    apiMock.mockResolvedValueOnce({ settings: { glass: { enabled: false } } })
    const off = useGlassSetting()
    await off.load()
    expect(off.enabled.value).toBe(false)
    expect(off.loaded.value).toBe(true)
    expect(off.error.value).toBe('')

    apiMock.mockResolvedValueOnce({ settings: {} })
    const missing = useGlassSetting()
    await missing.load()
    expect(apiMock).toHaveBeenLastCalledWith('/settings')
    expect(missing.enabled.value).toBe(false)
    expect(missing.loaded.value).toBe(true)
    expect(missing.error.value).toBe('')
  })

  it('shows the server message when the glass setting fails to load, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Glass is for admins.'))
    const denied = useGlassSetting()
    await denied.load()
    expect(denied.error.value).toBe('Glass is for admins.')
    expect(denied.loaded.value).toBe(false)
    expect(denied.enabled.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    const offline = useGlassSetting()
    await offline.load()
    expect(offline.error.value).toBe('Could not load the glass setting.')
    expect(offline.loaded.value).toBe(false)
    expect(apiMock).toHaveBeenLastCalledWith('/settings')
  })

  it('saves the switch and says when the public site is being rebuilt', async () => {
    const screen = useGlassSetting()
    screen.enabled.value = true
    screen.error.value = 'old'
    screen.message.value = 'old'
    apiMock.mockResolvedValueOnce({ rebuilding: true })
    await screen.save()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings', { method: 'PATCH', body: { glass: { enabled: true } } })
    expect(screen.message.value).toBe('Liquid Glass is on. The public site is being rebuilt.')
    expect(screen.error.value).toBe('')
    expect(screen.enabled.value).toBe(true)
    expect(screen.saving.value).toBe(false)

    screen.enabled.value = false
    apiMock.mockResolvedValueOnce({ rebuilding: false })
    await screen.save()
    expect(apiMock).toHaveBeenLastCalledWith('/settings', { method: 'PATCH', body: { glass: { enabled: false } } })
    expect(screen.message.value).toBe('Liquid Glass is off.')
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
  })

  it('shows the server message when a save fails, and a plain line for anything else', async () => {
    const screen = useGlassSetting()
    screen.enabled.value = true
    screen.message.value = 'previous'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'Glass cannot be saved.'))
    await screen.save()
    expect(apiMock).toHaveBeenCalledWith('/settings', { method: 'PATCH', body: { glass: { enabled: true } } })
    expect(screen.error.value).toBe('Glass cannot be saved.')
    expect(screen.message.value).toBe('')
    expect(screen.enabled.value).toBe(true)
    expect(screen.saving.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.save()
    expect(screen.error.value).toBe('Could not save.')
    expect(screen.message.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })
})
