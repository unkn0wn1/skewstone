import { afterEach, describe, expect, it, vi } from 'vitest'
import { EMBED_PROVIDER_KEYS } from '#shared/settings'
import { ApiError, api } from '../app/utils/api'
import { useSecuritySettings, type PreviewLinkStatus } from '../app/composables/useSecuritySettings'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const statusOn: PreviewLinkStatus = { enabled: true, serverOff: false, configured: true }
const statusOff: PreviewLinkStatus = { enabled: false, serverOff: true, configured: false }

function settings(over: {
  allowedEmbedProviders?: string[] | null
  choices?: { embedHosts?: string[]; embedAnyHost?: boolean } | null
  previewEnabled?: boolean | null
} = {}) {
  return {
    settings: {
      ...(over.allowedEmbedProviders !== undefined ? { allowedEmbedProviders: over.allowedEmbedProviders } : {}),
      ...(over.choices !== undefined ? { choices: over.choices } : {}),
      ...(over.previewEnabled !== undefined ? { previewLinks: over.previewEnabled === null ? {} : { enabled: over.previewEnabled } } : {}),
    },
  }
}

function everyProvider(on: boolean): Record<string, boolean> {
  return Object.fromEntries(EMBED_PROVIDER_KEYS.map((key) => [key, on]))
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useSecuritySettings', () => {
  it('starts blank, then allows every provider when the list is missing and stores hosts and preview links', async () => {
    const screen = useSecuritySettings()
    expect(screen.loading.value).toBe(true)
    expect(screen.saving.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.allowed.value).toEqual({})
    expect(screen.hostText.value).toBe('')
    expect(screen.anyHost.value).toBe(false)
    expect(screen.previewEnabled.value).toBe(false)
    expect(screen.previewStatus.value).toBeNull()
    expect(screen.previewSaving.value).toBe(false)
    expect(screen.previewMessage.value).toBe('')
    expect(screen.confirmingRevokeAll.value).toBe(false)

    apiMock.mockResolvedValueOnce(settings({
      choices: { embedHosts: ['example.org', 'cdn.example.org'], embedAnyHost: true },
      previewEnabled: true,
    })).mockResolvedValueOnce(statusOn)
    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/settings')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/preview-links/status')
    expect(screen.allowed.value).toEqual(everyProvider(true))
    expect(screen.hostText.value).toBe('example.org\ncdn.example.org')
    expect(screen.anyHost.value).toBe(true)
    expect(screen.previewEnabled.value).toBe(true)
    expect(screen.previewStatus.value).toEqual(statusOn)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.previewMessage.value).toBe('')
  })

  it('treats null like a missing list, an empty list as none allowed, and missing choices as blank', async () => {
    apiMock.mockResolvedValueOnce(settings({ allowedEmbedProviders: null, choices: null, previewEnabled: null })).mockResolvedValueOnce(statusOff)
    const screen = useSecuritySettings()
    await screen.load()
    expect(screen.allowed.value).toEqual(everyProvider(true))
    expect(screen.hostText.value).toBe('')
    expect(screen.anyHost.value).toBe(false)
    expect(screen.previewEnabled.value).toBe(false)
    expect(screen.previewStatus.value).toEqual(statusOff)

    apiMock.mockResolvedValueOnce(settings({ allowedEmbedProviders: [], choices: {} })).mockResolvedValueOnce(statusOff)
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(3, '/settings')
    expect(apiMock).toHaveBeenNthCalledWith(4, '/preview-links/status')
    expect(screen.allowed.value).toEqual(everyProvider(false))
    expect(screen.hostText.value).toBe('')
    expect(screen.anyHost.value).toBe(false)
    expect(screen.previewEnabled.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('keeps only the providers in the list, in provider order', async () => {
    apiMock.mockResolvedValueOnce(settings({
      allowedEmbedProviders: ['iframe', 'youtube'],
      choices: { embedHosts: [], embedAnyHost: false },
      previewEnabled: false,
    })).mockResolvedValueOnce(statusOff)
    const screen = useSecuritySettings()
    await screen.load()
    expect(screen.allowed.value).toEqual({
      virtuous: false,
      virtuous_raise: false,
      youtube: true,
      tally: false,
      google_forms: false,
      vimeo: false,
      google_maps: false,
      calendly: false,
      mailchimp: false,
      eventbrite: false,
      iframe: true,
    })
    expect(screen.hostText.value).toBe('')
    expect(screen.anyHost.value).toBe(false)
    expect(screen.previewEnabled.value).toBe(false)
  })

  it('stays loading until the status returns, applies settings first, and keeps the old status when that call fails', async () => {
    let resolveSettings: (value: ReturnType<typeof settings>) => void = () => {}
    let resolveStatus: (value: PreviewLinkStatus) => void = () => {}
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolveSettings = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveStatus = resolve }))
    const screen = useSecuritySettings()
    screen.error.value = 'Earlier problem.'
    screen.saved.value = 'Saved.'
    screen.previewMessage.value = 'Preview links are on.'
    screen.allowed.value = { youtube: true }
    screen.hostText.value = 'old.example'
    screen.previewStatus.value = statusOff

    const pending = screen.load()
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.previewMessage.value).toBe('Preview links are on.')
    expect(screen.allowed.value).toEqual({ youtube: true })
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings')

    resolveSettings(settings({
      allowedEmbedProviders: ['vimeo'],
      choices: { embedHosts: ['example.org'], embedAnyHost: true },
      previewEnabled: true,
    }))
    await Promise.resolve()
    expect(screen.loading.value).toBe(true)
    expect(screen.allowed.value.vimeo).toBe(true)
    expect(screen.allowed.value.youtube).toBe(false)
    expect(screen.hostText.value).toBe('example.org')
    expect(screen.anyHost.value).toBe(true)
    expect(screen.previewEnabled.value).toBe(true)
    expect(screen.previewStatus.value).toEqual(statusOff)
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/preview-links/status')

    resolveStatus(statusOn)
    await pending
    expect(screen.previewStatus.value).toEqual(statusOn)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('Saved.')

    apiMock.mockResolvedValueOnce(settings({
      allowedEmbedProviders: ['youtube'],
      choices: { embedHosts: ['cdn.example.org'], embedAnyHost: false },
      previewEnabled: false,
    })).mockRejectedValueOnce(new ApiError(503, 'unavailable', 'Status is down.'))
    await screen.load()
    expect(screen.error.value).toBe('Status is down.')
    expect(screen.allowed.value.youtube).toBe(true)
    expect(screen.allowed.value.vimeo).toBe(false)
    expect(screen.hostText.value).toBe('cdn.example.org')
    expect(screen.anyHost.value).toBe(false)
    expect(screen.previewEnabled.value).toBe(false)
    expect(screen.previewStatus.value).toEqual(statusOn)
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(4)
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    apiMock.mockResolvedValueOnce(settings({
      allowedEmbedProviders: ['youtube'],
      choices: { embedHosts: ['example.org'], embedAnyHost: true },
      previewEnabled: true,
    })).mockResolvedValueOnce(statusOn)
    const screen = useSecuritySettings()
    await screen.load()

    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Settings are down.'))
    await screen.load()
    expect(apiMock).toHaveBeenLastCalledWith('/settings')
    expect(screen.error.value).toBe('Settings are down.')
    expect(screen.allowed.value.youtube).toBe(true)
    expect(screen.hostText.value).toBe('example.org')
    expect(screen.anyHost.value).toBe(true)
    expect(screen.previewEnabled.value).toBe(true)
    expect(screen.previewStatus.value).toEqual(statusOn)
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(3)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load settings.')
    expect(screen.allowed.value.youtube).toBe(true)
    expect(screen.previewStatus.value).toEqual(statusOn)
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(4)
  })

  it('saves the checked providers, in provider order, and the normalised host list', async () => {
    let resolveSave: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))
    const screen = useSecuritySettings()
    screen.loading.value = false
    screen.allowed.value = { iframe: true, youtube: true, vimeo: false, virtuous: true }
    screen.hostText.value = ' Example.ORG \n\nexample.org\n EXAMPLE.org \ncdn.Example.com\n  '
    screen.anyHost.value = true
    screen.error.value = 'old'
    screen.saved.value = 'old'
    screen.previewMessage.value = 'keep'
    screen.previewEnabled.value = true

    const pending = screen.save()
    expect(screen.saving.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.previewMessage.value).toBe('keep')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: {
        allowedEmbedProviders: ['virtuous', 'youtube', 'iframe'],
        choices: { embedHosts: ['example.org', 'cdn.example.com'], embedAnyHost: true },
      },
    })

    resolveSave({})
    await pending
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.hostText.value).toBe(' Example.ORG \n\nexample.org\n EXAMPLE.org \ncdn.Example.com\n  ')
    expect(screen.previewEnabled.value).toBe(true)
    expect(screen.previewMessage.value).toBe('keep')
    expect(apiMock).toHaveBeenCalledTimes(1)
  })

  it('shows the server message when a save fails, and a plain line for anything else', async () => {
    const screen = useSecuritySettings()
    screen.allowed.value = { youtube: true }
    screen.hostText.value = 'example.org'
    screen.anyHost.value = false
    screen.saved.value = 'Saved.'
    screen.previewMessage.value = 'keep'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That host is not allowed.'))
    await screen.save()
    expect(apiMock).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: { allowedEmbedProviders: ['youtube'], choices: { embedHosts: ['example.org'], embedAnyHost: false } },
    })
    expect(screen.error.value).toBe('That host is not allowed.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.hostText.value).toBe('example.org')
    expect(screen.allowed.value).toEqual({ youtube: true })
    expect(screen.previewMessage.value).toBe('keep')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.save()
    expect(screen.error.value).toBe('Could not save settings.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.hostText.value).toBe('example.org')
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('saves preview links on or off, then reloads the status', async () => {
    let resolvePatch: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePatch = resolve })).mockResolvedValueOnce(statusOn)
    const screen = useSecuritySettings()
    screen.previewEnabled.value = true
    screen.previewStatus.value = statusOff
    screen.error.value = 'old'
    screen.saved.value = 'Saved.'
    screen.previewMessage.value = 'old message'
    screen.loading.value = false

    const pending = screen.savePreview()
    expect(screen.previewSaving.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.previewMessage.value).toBe('')
    expect(screen.saved.value).toBe('Saved.')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings', { method: 'PATCH', body: { previewLinks: { enabled: true } } })

    resolvePatch({})
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(2, '/preview-links/status')
    expect(screen.previewStatus.value).toEqual(statusOn)
    expect(screen.previewMessage.value).toBe('Preview links are on.')
    expect(screen.previewEnabled.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.previewSaving.value).toBe(false)
    expect(screen.loading.value).toBe(false)

    screen.previewEnabled.value = false
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(statusOff)
    await screen.savePreview()
    expect(apiMock).toHaveBeenNthCalledWith(3, '/settings', { method: 'PATCH', body: { previewLinks: { enabled: false } } })
    expect(apiMock).toHaveBeenNthCalledWith(4, '/preview-links/status')
    expect(screen.previewStatus.value).toEqual(statusOff)
    expect(screen.previewMessage.value).toBe('Preview links are off. Existing links stop working while they are off.')
    expect(screen.previewSaving.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when a preview save fails, and a plain line for anything else', async () => {
    const screen = useSecuritySettings()
    screen.previewEnabled.value = true
    screen.previewStatus.value = statusOff
    screen.saved.value = 'Saved.'
    apiMock.mockRejectedValueOnce(new ApiError(409, 'invalid_state', 'Preview links are locked.'))
    await screen.savePreview()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings', { method: 'PATCH', body: { previewLinks: { enabled: true } } })
    expect(screen.error.value).toBe('Preview links are locked.')
    expect(screen.previewMessage.value).toBe('')
    expect(screen.previewStatus.value).toEqual(statusOff)
    expect(screen.previewEnabled.value).toBe(true)
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.previewSaving.value).toBe(false)

    apiMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('offline'))
    await screen.savePreview()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings', { method: 'PATCH', body: { previewLinks: { enabled: true } } })
    expect(apiMock).toHaveBeenNthCalledWith(3, '/preview-links/status')
    expect(screen.error.value).toBe('Could not save.')
    expect(screen.previewMessage.value).toBe('')
    expect(screen.previewStatus.value).toEqual(statusOff)
    expect(screen.previewSaving.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(3)
  })

  it('ends every preview link and says how many stopped', async () => {
    let resolveRevoke: (value: { revoked: number }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveRevoke = resolve }))
    const screen = useSecuritySettings()
    screen.confirmingRevokeAll.value = true
    screen.previewSaving.value = false
    screen.error.value = 'old'
    screen.saved.value = 'Saved.'
    screen.previewMessage.value = 'Preview links are on.'
    screen.previewStatus.value = statusOn

    const pending = screen.revokeAll()
    expect(screen.previewSaving.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.previewMessage.value).toBe('')
    expect(screen.confirmingRevokeAll.value).toBe(true)
    expect(screen.saved.value).toBe('Saved.')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/preview-links/revoke-all', { method: 'POST', body: {} })

    resolveRevoke({ revoked: 1 })
    await pending
    expect(screen.previewMessage.value).toBe('Ended 1 preview link.')
    expect(screen.error.value).toBe('')
    expect(screen.previewSaving.value).toBe(false)
    expect(screen.confirmingRevokeAll.value).toBe(false)
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.previewStatus.value).toEqual(statusOn)

    screen.confirmingRevokeAll.value = true
    apiMock.mockResolvedValueOnce({ revoked: 0 })
    await screen.revokeAll()
    expect(screen.previewMessage.value).toBe('Ended 0 preview links.')
    expect(screen.confirmingRevokeAll.value).toBe(false)

    screen.confirmingRevokeAll.value = true
    apiMock.mockResolvedValueOnce({ revoked: 4 })
    await screen.revokeAll()
    expect(apiMock).toHaveBeenLastCalledWith('/preview-links/revoke-all', { method: 'POST', body: {} })
    expect(screen.previewMessage.value).toBe('Ended 4 preview links.')
    expect(screen.confirmingRevokeAll.value).toBe(false)
    expect(screen.previewSaving.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when ending links fails, and a plain line for anything else', async () => {
    const screen = useSecuritySettings()
    screen.confirmingRevokeAll.value = true
    screen.saved.value = 'Saved.'
    screen.previewStatus.value = statusOn
    screen.previewMessage.value = 'Preview links are on.'
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'You cannot end these links.'))
    await screen.revokeAll()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/preview-links/revoke-all', { method: 'POST', body: {} })
    expect(screen.error.value).toBe('You cannot end these links.')
    expect(screen.previewMessage.value).toBe('')
    expect(screen.previewSaving.value).toBe(false)
    expect(screen.confirmingRevokeAll.value).toBe(false)
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.previewStatus.value).toEqual(statusOn)

    screen.confirmingRevokeAll.value = true
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.revokeAll()
    expect(screen.error.value).toBe('Could not end the links.')
    expect(screen.previewMessage.value).toBe('')
    expect(screen.previewSaving.value).toBe(false)
    expect(screen.confirmingRevokeAll.value).toBe(false)
    expect(screen.previewStatus.value).toEqual(statusOn)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })
})
