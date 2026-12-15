import { afterEach, describe, expect, it, vi } from 'vitest'
import { DOCUMENT_MB_DEFAULT, VIDEO_MB_DEFAULT } from '#shared/choices-media'
import { ApiError, api } from '../app/utils/api'
import { useGeneralSettings } from '../app/composables/useGeneralSettings'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function settings(over: {
  name?: string
  primaryDomain?: string | null
  titlePattern?: string
  choices?: { maxVideoMb?: number; maxDocumentMb?: number }
  rebuilding?: boolean
} = {}) {
  return {
    name: over.name ?? 'North',
    primaryDomain: over.primaryDomain === undefined ? null : over.primaryDomain,
    rebuilding: over.rebuilding,
    settings: {
      titlePattern: over.titlePattern ?? '{page} | {site}',
      choices: over.choices,
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  apiMock.mockReset()
})

describe('useGeneralSettings', () => {
  it('loads settings and fills defaults when the domain and upload limits are unset', async () => {
    apiMock.mockResolvedValueOnce(settings({ name: 'North', titlePattern: '{page} | {site}' }))
    const screen = useGeneralSettings(() => false)
    expect(screen.loading.value).toBe(true)
    expect(screen.saving.value).toBe(false)
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings')
    expect(screen.name.value).toBe('North')
    expect(screen.primaryDomain.value).toBe('')
    expect(screen.titlePattern.value).toBe('{page} | {site}')
    expect(screen.maxVideoMb.value).toBe(VIDEO_MB_DEFAULT)
    expect(screen.maxDocumentMb.value).toBe(DOCUMENT_MB_DEFAULT)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
  })

  it('loads a saved domain and upload limits', async () => {
    apiMock.mockResolvedValueOnce(settings({
      name: 'Docs',
      primaryDomain: 'docs.example',
      titlePattern: '{page} — {site}',
      choices: { maxVideoMb: 80, maxDocumentMb: 10 },
    }))
    const screen = useGeneralSettings(() => true)
    await screen.load()
    expect(screen.name.value).toBe('Docs')
    expect(screen.primaryDomain.value).toBe('docs.example')
    expect(screen.titlePattern.value).toBe('{page} — {site}')
    expect(screen.maxVideoMb.value).toBe(80)
    expect(screen.maxDocumentMb.value).toBe(10)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('keeps a set limit and fills the default for the one that is missing', async () => {
    apiMock.mockResolvedValueOnce(settings({ choices: { maxVideoMb: 80 } }))
    const screen = useGeneralSettings(() => false)
    await screen.load()
    expect(screen.maxVideoMb.value).toBe(80)
    expect(screen.maxDocumentMb.value).toBe(DOCUMENT_MB_DEFAULT)
  })

  it('shows the server message when settings fail to load, and a plain line for anything else', async () => {
    apiMock.mockResolvedValueOnce(settings({ name: 'North', primaryDomain: 'docs.example', titlePattern: '{page}', choices: { maxVideoMb: 80, maxDocumentMb: 10 } }))
    const screen = useGeneralSettings(() => false)
    await screen.load()

    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Settings are down.'))
    await screen.load()
    expect(screen.name.value).toBe('North')
    expect(screen.primaryDomain.value).toBe('docs.example')
    expect(screen.titlePattern.value).toBe('{page}')
    expect(screen.maxVideoMb.value).toBe(80)
    expect(screen.maxDocumentMb.value).toBe(10)
    expect(screen.error.value).toBe('Settings are down.')
    expect(screen.loading.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load settings.')
    expect(screen.name.value).toBe('North')
    expect(screen.loading.value).toBe(false)
  })

  it('saves the trimmed fields, sends numbers, and says when the live site is updating', async () => {
    const screen = useGeneralSettings(() => false)
    screen.name.value = '  North Wind  '
    screen.primaryDomain.value = '  Example.ORG  '
    screen.titlePattern.value = '  {page} - {site}  '
    screen.maxVideoMb.value = '40' as unknown as number
    screen.maxDocumentMb.value = '15' as unknown as number
    screen.error.value = 'old'
    screen.saved.value = 'old'
    apiMock.mockResolvedValueOnce({ rebuilding: false, name: 'Ignored' })
    await screen.save()
    expect(apiMock).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: {
        name: 'North Wind',
        primaryDomain: 'example.org',
        titlePattern: '{page} - {site}',
        choices: { maxVideoMb: 40, maxDocumentMb: 15 },
      },
    })
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.name.value).toBe('  North Wind  ')

    screen.primaryDomain.value = '   '
    screen.titlePattern.value = '   '
    apiMock.mockResolvedValueOnce({ rebuilding: true })
    await screen.save()
    expect(apiMock).toHaveBeenLastCalledWith('/settings', {
      method: 'PATCH',
      body: {
        name: 'North Wind',
        primaryDomain: null,
        titlePattern: '{page} | {site}',
        choices: { maxVideoMb: 40, maxDocumentMb: 15 },
      },
    })
    expect(screen.saved.value).toBe('Saved. Updating the live site now.')
    expect(screen.saving.value).toBe(false)
  })

  it('leaves the domain out while the site is a demo, and sends it once the site is not', async () => {
    let demo = true
    const screen = useGeneralSettings(() => demo)
    screen.name.value = 'North'
    screen.primaryDomain.value = 'docs.example'
    screen.titlePattern.value = '{page} | {site}'
    screen.maxVideoMb.value = 50
    screen.maxDocumentMb.value = 25
    apiMock.mockResolvedValueOnce({ rebuilding: false })
    await screen.save()
    expect(apiMock).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: {
        name: 'North',
        titlePattern: '{page} | {site}',
        choices: { maxVideoMb: 50, maxDocumentMb: 25 },
      },
    })

    demo = false
    screen.primaryDomain.value = '  Docs.Example  '
    apiMock.mockResolvedValueOnce({ rebuilding: false })
    await screen.save()
    expect(apiMock).toHaveBeenLastCalledWith('/settings', {
      method: 'PATCH',
      body: {
        name: 'North',
        primaryDomain: 'docs.example',
        titlePattern: '{page} | {site}',
        choices: { maxVideoMb: 50, maxDocumentMb: 25 },
      },
    })
  })

  it('shows the server message when a save fails, and a plain line for anything else', async () => {
    const screen = useGeneralSettings(() => false)
    screen.name.value = 'North'
    screen.primaryDomain.value = 'docs.example'
    screen.titlePattern.value = '{page} | {site}'
    screen.saved.value = 'Saved.'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That domain is already taken.'))
    await screen.save()
    expect(apiMock).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: {
        name: 'North',
        primaryDomain: 'docs.example',
        titlePattern: '{page} | {site}',
        choices: { maxVideoMb: VIDEO_MB_DEFAULT, maxDocumentMb: DOCUMENT_MB_DEFAULT },
      },
    })
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(screen.error.value).toBe('That domain is already taken.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.name.value).toBe('North')
    expect(screen.primaryDomain.value).toBe('docs.example')

    screen.saved.value = 'Saved.'
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.save()
    expect(screen.error.value).toBe('Could not save settings.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.name.value).toBe('North')
  })
})
