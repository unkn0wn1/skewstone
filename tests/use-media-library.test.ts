import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import type { MediaItem } from '../app/utils/media'
import { useMediaLibrary, type AltSuggestion } from '../app/composables/useMediaLibrary'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function media(over: Partial<MediaItem> = {}): MediaItem {
  return {
    id: 'med_1',
    kind: 'image',
    filename: 'photo.jpg',
    mime: 'image/jpeg',
    bytes: 10,
    width: 10,
    height: 10,
    alt: null,
    decorative: false,
    focalX: null,
    focalY: null,
    placeholder: null,
    status: 'ready',
    preview: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...over,
  }
}

const field: AltSuggestion = { mediaId: 'med_1', filename: 'field.jpg', suggestion: 'A green field.' }
const sky: AltSuggestion = { mediaId: 'med_2', filename: 'sky.jpg', suggestion: 'Blue sky over a hill.' }
const blank: AltSuggestion = { mediaId: 'med_3', filename: 'blank.jpg', suggestion: null, message: 'No suggestion.' }

function attachGrid(screen: ReturnType<typeof useMediaLibrary>, items: MediaItem[] = []) {
  const load = vi.fn(async () => {})
  screen.grid.value = { load, items: () => items }
  return load
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useMediaLibrary', () => {
  it('reads whether the assistant is available', async () => {
    let resolveStatus: (value: { available: boolean }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveStatus = resolve }))
    const screen = useMediaLibrary()
    expect(screen.aiAvailable.value).toBe(false)
    expect(screen.batching.value).toBe(false)
    expect(screen.batchError.value).toBe('')
    expect(screen.batchItems.value).toEqual([])
    expect(screen.acceptingId.value).toBeNull()
    expect(screen.selectedId.value).toBeNull()
    expect(screen.grid.value).toBeNull()
    expect(screen.missingAltCount.value).toBe(0)
    screen.batchError.value = 'keep'
    screen.batchItems.value = [field]

    const pending = screen.loadAi()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/ai/status')
    expect(screen.aiAvailable.value).toBe(false)
    expect(screen.batchError.value).toBe('keep')
    resolveStatus({ available: true })
    await pending
    expect(screen.aiAvailable.value).toBe(true)
    expect(screen.batchError.value).toBe('keep')
    expect(screen.batchItems.value).toEqual([field])

    apiMock.mockResolvedValueOnce({ available: false })
    await screen.loadAi()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/ai/status')
    expect(screen.aiAvailable.value).toBe(false)
    expect(screen.batchError.value).toBe('keep')
  })

  it('turns the assistant off when status fails, and does not show a line', async () => {
    const screen = useMediaLibrary()
    screen.aiAvailable.value = true
    screen.batchError.value = 'keep'
    screen.batchItems.value = [field]
    apiMock.mockRejectedValueOnce(new ApiError(503, 'unavailable', 'The assistant is off.'))
    await screen.loadAi()
    expect(screen.aiAvailable.value).toBe(false)
    expect(screen.batchError.value).toBe('keep')
    expect(screen.batchItems.value).toEqual([field])
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/ai/status')

    screen.aiAvailable.value = true
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.loadAi()
    expect(screen.aiAvailable.value).toBe(false)
    expect(screen.batchError.value).toBe('keep')
    expect(screen.batchItems.value).toEqual([field])
  })

  it('posts for alt suggestions and stores them', async () => {
    let resolveSuggest: (value: { items: AltSuggestion[] }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSuggest = resolve }))
    const screen = useMediaLibrary()
    screen.batchError.value = 'old'
    screen.batchItems.value = [field]
    screen.aiAvailable.value = true

    const pending = screen.batchSuggest()
    expect(screen.batching.value).toBe(true)
    expect(screen.batchError.value).toBe('')
    expect(screen.batchItems.value).toEqual([field])
    expect(screen.aiAvailable.value).toBe(true)
    resolveSuggest({ items: [sky, blank] })
    await pending
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/suggest-alt', { method: 'POST', body: { reason: 'Asked for suggested alt text for several photos in the media library' } })
    expect(screen.batchItems.value).toEqual([sky, blank])
    expect(screen.batchError.value).toBe('')
    expect(screen.batching.value).toBe(false)
    expect(screen.aiAvailable.value).toBe(true)
  })

  it('says when every image already has alt text', async () => {
    apiMock.mockResolvedValueOnce({ items: [] })
    const screen = useMediaLibrary()
    screen.batchItems.value = [field]
    await screen.batchSuggest()
    expect(apiMock).toHaveBeenCalledWith('/media/suggest-alt', { method: 'POST', body: { reason: 'Asked for suggested alt text for several photos in the media library' } })
    expect(screen.batchItems.value).toEqual([])
    expect(screen.batchError.value).toBe('Every image already has alt text, or is marked decorative.')
    expect(screen.batching.value).toBe(false)
  })

  it('shows the server message when suggesting fails, and a plain line for anything else', async () => {
    const screen = useMediaLibrary()
    screen.batchItems.value = [field]
    screen.aiAvailable.value = true
    apiMock.mockRejectedValueOnce(new ApiError(429, 'limited', 'Try again in a minute.'))
    await screen.batchSuggest()
    expect(screen.batchError.value).toBe('Try again in a minute.')
    expect(screen.batchItems.value).toEqual([field])
    expect(screen.batching.value).toBe(false)
    expect(screen.aiAvailable.value).toBe(true)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/suggest-alt', { method: 'POST', body: { reason: 'Asked for suggested alt text for several photos in the media library' } })

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.batchSuggest()
    expect(screen.batchError.value).toBe('Could not suggest alt text.')
    expect(screen.batchItems.value).toEqual([field])
    expect(screen.batching.value).toBe(false)
  })

  it('does not save a suggestion that is missing', async () => {
    const screen = useMediaLibrary()
    const load = attachGrid(screen)
    screen.batchItems.value = [blank, { ...field, suggestion: '' }]
    screen.batchError.value = 'keep'
    screen.acceptingId.value = null
    await screen.acceptBatch(blank)
    await screen.acceptBatch({ ...field, suggestion: '' })
    expect(apiMock).not.toHaveBeenCalled()
    expect(load).not.toHaveBeenCalled()
    expect(screen.batchItems.value).toEqual([blank, { ...field, suggestion: '' }])
    expect(screen.batchError.value).toBe('keep')
    expect(screen.acceptingId.value).toBeNull()
  })

  it('patches the chosen alt text, drops that row, and reloads the library', async () => {
    let resolveSave: (value: Record<string, never>) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))
    const screen = useMediaLibrary()
    const load = attachGrid(screen, [media({ id: 'med_1', alt: null })])
    screen.batchItems.value = [field, sky]
    screen.batchError.value = 'old'

    const pending = screen.acceptBatch(field)
    expect(screen.acceptingId.value).toBe('med_1')
    expect(screen.batchError.value).toBe('old')
    expect(screen.batchItems.value).toEqual([field, sky])
    expect(load).not.toHaveBeenCalled()
    resolveSave({})
    await pending
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1/alt', { method: 'POST', body: { alt: 'A green field.', decorative: false, reason: 'Accepted the suggested alt text in the media library' } })
    expect(screen.batchItems.value).toEqual([sky])
    expect(load).toHaveBeenCalledTimes(1)
    expect(screen.acceptingId.value).toBeNull()
    expect(screen.batchError.value).toBe('old')

    screen.grid.value = null
    apiMock.mockResolvedValueOnce({})
    await screen.acceptBatch(sky)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/media/med_2/alt', { method: 'POST', body: { alt: 'Blue sky over a hill.', decorative: false, reason: 'Accepted the suggested alt text in the media library' } })
    expect(screen.batchItems.value).toEqual([])
    expect(screen.acceptingId.value).toBeNull()
    expect(screen.batchError.value).toBe('old')
  })

  it('shows the server message when a save fails, and a plain line for anything else', async () => {
    const screen = useMediaLibrary()
    const load = attachGrid(screen)
    screen.batchItems.value = [field, sky]
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'That file changed.'))
    await screen.acceptBatch(field)
    expect(screen.batchError.value).toBe('That file changed.')
    expect(screen.batchItems.value).toEqual([field, sky])
    expect(screen.acceptingId.value).toBeNull()
    expect(load).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1/alt', { method: 'POST', body: { alt: 'A green field.', decorative: false, reason: 'Accepted the suggested alt text in the media library' } })

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.acceptBatch(sky)
    expect(screen.batchError.value).toBe('Could not save that alt text.')
    expect(screen.batchItems.value).toEqual([field, sky])
    expect(screen.acceptingId.value).toBeNull()
    expect(load).not.toHaveBeenCalled()
  })

  it('drops the saved row even when reloading the library fails', async () => {
    const screen = useMediaLibrary()
    const load = vi.fn(async () => {
      throw new Error('refresh failed')
    })
    screen.grid.value = { load, items: () => [] }
    screen.batchItems.value = [field, sky]
    apiMock.mockResolvedValueOnce({})
    await screen.acceptBatch(field)
    expect(screen.batchItems.value).toEqual([sky])
    expect(screen.batchError.value).toBe('Could not save that alt text.')
    expect(screen.acceptingId.value).toBeNull()
    expect(load).toHaveBeenCalledTimes(1)

    load.mockRejectedValueOnce(new ApiError(500, 'internal', 'The library is down.'))
    apiMock.mockResolvedValueOnce({})
    await screen.acceptBatch(sky)
    expect(screen.batchItems.value).toEqual([])
    expect(screen.batchError.value).toBe('The library is down.')
    expect(screen.acceptingId.value).toBeNull()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/media/med_2/alt', { method: 'POST', body: { alt: 'Blue sky over a hill.', decorative: false, reason: 'Accepted the suggested alt text in the media library' } })
  })

  it('counts images and drawings that still need alt text', () => {
    const screen = useMediaLibrary()
    screen.grid.value = {
      load: async () => {},
      items: () => [
        media({ id: 'a', kind: 'image', alt: null }),
        media({ id: 'b', kind: 'svg', alt: '   ' }),
        media({ id: 'c', kind: 'svg', alt: '' }),
        media({ id: 'd', kind: 'image', alt: null, decorative: true }),
        media({ id: 'e', kind: 'image', alt: 'A door' }),
        media({ id: 'f', kind: 'video', alt: null }),
        media({ id: 'g', kind: 'document', alt: null }),
        media({ id: 'h', kind: 'font', alt: null }),
        media({ id: 'i', kind: 'image', alt: '  door  ' }),
      ],
    }
    expect(screen.missingAltCount.value).toBe(3)
  })

  it('selects an item from the grid or a suggestion, and reloads after an update or a bin', () => {
    const screen = useMediaLibrary()
    const load = attachGrid(screen)
    screen.onSelect(media({ id: 'med_9' }))
    expect(screen.selectedId.value).toBe('med_9')

    screen.editBatch(field)
    expect(screen.selectedId.value).toBe('med_1')
    expect(load).not.toHaveBeenCalled()

    screen.onUpdated()
    expect(screen.selectedId.value).toBe('med_1')
    expect(load).toHaveBeenCalledTimes(1)

    screen.onBinned()
    expect(screen.selectedId.value).toBeNull()
    expect(load).toHaveBeenCalledTimes(2)

    screen.selectedId.value = 'med_4'
    screen.grid.value = null
    screen.onUpdated()
    screen.onBinned()
    expect(screen.selectedId.value).toBeNull()
  })
})
