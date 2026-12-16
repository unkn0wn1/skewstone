import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import type { MediaDetails, MediaItem } from '../app/utils/media'
import { useMediaItemPanel } from '../app/composables/useMediaItem'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function photo(id: string, over: Partial<MediaItem> = {}): MediaDetails {
  return {
    media: {
      kind: 'image',
      filename: `${id}.jpg`,
      mime: 'image/jpeg',
      bytes: 1200,
      width: 1600,
      height: 900,
      alt: 'A green field',
      decorative: false,
      focalX: 800,
      focalY: 450,
      placeholder: null,
      status: 'ready',
      preview: `${id}-640.webp`,
      createdAt: '2026-01-01T00:00:00.000Z',
      ...over,
      id,
    },
    preview: `${id}-1280.webp`,
    renditions: [`${id}-640.webp`, `${id}-1280.webp`],
    crops: [],
    usedOn: [{ pageId: 'page_1', title: 'Home', inDraft: true, live: false }],
  }
}

const field = photo('med_1')
const harbour = photo('med_2', { alt: null, decorative: true, filename: 'harbour.jpg' })

function screenOf() {
  let itemId = 'med_1'
  const onUpdated = vi.fn()
  const onBinned = vi.fn()
  const screen = useMediaItemPanel(() => itemId, onUpdated, onBinned)
  return { screen, onUpdated, onBinned, setItemId: (next: string) => { itemId = next } }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useMediaItemPanel', () => {
  it('starts idle', () => {
    const { screen, onUpdated, onBinned } = screenOf()
    expect(screen.details.value).toBeNull()
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.alt.value).toBe('')
    expect(screen.decorative.value).toBe(false)
    expect(screen.suggestion.value).toBeNull()
    expect(screen.suggestMessage.value).toBe('')
    expect(screen.suggesting.value).toBe(false)
    expect(screen.aiAvailable.value).toBe(false)
    expect(screen.canSuggest.value).toBe(false)
    expect(onUpdated).not.toHaveBeenCalled()
    expect(onBinned).not.toHaveBeenCalled()
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('loads the photo and fills the alt text', async () => {
    const { screen, onUpdated, onBinned } = screenOf()
    screen.error.value = 'Earlier problem.'
    screen.suggestion.value = 'Leave this'
    screen.suggestMessage.value = 'Leave this too'
    screen.aiAvailable.value = true
    apiMock.mockResolvedValueOnce(field)
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1')
    expect(screen.details.value).toEqual(field)
    expect(screen.alt.value).toBe('A green field')
    expect(screen.decorative.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.suggestion.value).toBe('Leave this')
    expect(screen.suggestMessage.value).toBe('Leave this too')
    expect(screen.aiAvailable.value).toBe(true)
    expect(onUpdated).not.toHaveBeenCalled()
    expect(onBinned).not.toHaveBeenCalled()
  })

  it('fills a blank alt and the decorative flag from the photo', async () => {
    const { screen } = screenOf()
    screen.alt.value = 'old'
    screen.decorative.value = false
    apiMock.mockResolvedValueOnce(harbour)
    await screen.load()
    expect(apiMock).toHaveBeenCalledWith('/media/med_1')
    expect(screen.details.value).toEqual(harbour)
    expect(screen.alt.value).toBe('')
    expect(screen.decorative.value).toBe(true)
    expect(screen.error.value).toBe('')
  })

  it('keeps the open photo until the next one arrives, and clears an earlier error while it waits', async () => {
    let resolveLoad: (value: MediaDetails) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const { screen } = screenOf()
    screen.error.value = 'Earlier problem.'
    screen.details.value = field
    screen.alt.value = 'A green field'
    screen.decorative.value = false

    const pending = screen.load()

    expect(screen.error.value).toBe('')
    expect(screen.details.value).toEqual(field)
    expect(screen.alt.value).toBe('A green field')
    expect(screen.decorative.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1')

    resolveLoad(harbour)
    await pending
    expect(screen.details.value).toEqual(harbour)
    expect(screen.alt.value).toBe('')
    expect(screen.decorative.value).toBe(true)
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when the photo fails to load, and a plain line for anything else', async () => {
    const { screen } = screenOf()
    screen.details.value = field
    screen.alt.value = 'A green field'
    screen.decorative.value = false
    screen.suggestion.value = 'Leave this'
    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That photo is gone.'))
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1')
    expect(screen.error.value).toBe('That photo is gone.')
    expect(screen.details.value).toBeNull()
    expect(screen.alt.value).toBe('A green field')
    expect(screen.decorative.value).toBe(false)
    expect(screen.suggestion.value).toBe('Leave this')

    apiMock.mockResolvedValueOnce(harbour)
    await screen.load()
    expect(screen.details.value).toEqual(harbour)
    expect(screen.alt.value).toBe('')
    expect(screen.decorative.value).toBe(true)
    expect(screen.error.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load that photo.')
    expect(screen.details.value).toBeNull()
    expect(screen.alt.value).toBe('')
    expect(screen.decorative.value).toBe(true)
    expect(apiMock).toHaveBeenCalledTimes(3)
  })

  it('reads the media id when the photo is requested', async () => {
    const { screen, setItemId } = screenOf()
    setItemId('med_9')
    apiMock.mockResolvedValueOnce(photo('med_9'))
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_9')
    expect(screen.details.value).toEqual(photo('med_9'))
    expect(screen.error.value).toBe('')
  })

  it('reads whether the assistant is available, and treats a failure as off', async () => {
    const { screen } = screenOf()
    screen.error.value = 'Earlier problem.'
    screen.details.value = field
    apiMock.mockResolvedValueOnce({ available: true })
    await screen.loadAiStatus()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/ai/status')
    expect(screen.aiAvailable.value).toBe(true)
    expect(screen.canSuggest.value).toBe(true)
    expect(screen.error.value).toBe('Earlier problem.')
    expect(screen.details.value).toEqual(field)

    apiMock.mockResolvedValueOnce({ available: false })
    await screen.loadAiStatus()
    expect(screen.aiAvailable.value).toBe(false)
    expect(screen.canSuggest.value).toBe(false)
    expect(screen.error.value).toBe('Earlier problem.')

    screen.aiAvailable.value = true
    apiMock.mockRejectedValueOnce(new ApiError(503, 'unavailable', 'The assistant is down.'))
    await screen.loadAiStatus()
    expect(screen.aiAvailable.value).toBe(false)
    expect(screen.error.value).toBe('Earlier problem.')

    screen.aiAvailable.value = true
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.loadAiStatus()
    expect(screen.aiAvailable.value).toBe(false)
    expect(screen.error.value).toBe('Earlier problem.')
    expect(screen.details.value).toEqual(field)
    expect(apiMock).toHaveBeenCalledTimes(4)
  })

  it('keeps the last assistant answer until the next check returns', async () => {
    let resolveStatus: (value: { available: boolean }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveStatus = resolve }))
    const { screen } = screenOf()
    screen.aiAvailable.value = true
    screen.error.value = 'Earlier problem.'

    const pending = screen.loadAiStatus()

    expect(screen.aiAvailable.value).toBe(true)
    expect(screen.error.value).toBe('Earlier problem.')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/ai/status')

    resolveStatus({ available: false })
    await pending
    expect(screen.aiAvailable.value).toBe(false)
    expect(screen.error.value).toBe('Earlier problem.')
  })

  it('patches trimmed alt text, a blank alt, a decorative flag, and a focal point', async () => {
    let resolveSave: (value: { media: Partial<MediaItem> }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))
    const { screen, onUpdated, onBinned } = screenOf()
    screen.details.value = field
    screen.alt.value = '  Shore line  '
    screen.decorative.value = false
    screen.error.value = 'Earlier problem.'

    const pending = screen.saveAlt()

    expect(screen.saving.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.alt.value).toBe('  Shore line  ')
    expect(screen.details.value).toEqual(field)
    expect(onUpdated).not.toHaveBeenCalled()
    expect(onBinned).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1/alt', { method: 'POST', body: { alt: 'Shore line', decorative: false, reason: 'Saved alt text in the media library' } })

    resolveSave({ media: { alt: 'Shore line' } })
    await pending
    expect(screen.saving.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.details.value?.media.alt).toBe('Shore line')
    expect(screen.details.value?.media.filename).toBe('med_1.jpg')
    expect(screen.details.value?.media.decorative).toBe(false)
    expect(onUpdated).toHaveBeenCalledTimes(1)
    expect(onUpdated).toHaveBeenCalledWith(screen.details.value?.media)

    screen.alt.value = '   '
    apiMock.mockResolvedValueOnce({ media: { alt: null } })
    await screen.saveAlt()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/media/med_1/alt', { method: 'POST', body: { decorative: false, reason: 'Saved alt text in the media library' } })
    expect(screen.details.value?.media.alt).toBeNull()
    expect(screen.details.value?.media.filename).toBe('med_1.jpg')

    screen.alt.value = 'Shore line'
    screen.decorative.value = true
    apiMock.mockResolvedValueOnce({ media: { alt: null, decorative: true } })
    await screen.saveAlt()
    expect(apiMock).toHaveBeenNthCalledWith(3, '/media/med_1/alt', { method: 'POST', body: { decorative: true, reason: 'Marked as decorative in the media library' } })
    expect(screen.details.value?.media.decorative).toBe(true)
    expect(onUpdated).toHaveBeenCalledTimes(3)

    const focused = photo('med_1', { focalX: 197, focalY: 73 })
    apiMock.mockResolvedValueOnce({ media: { media_id: 'med_1', focal: { x: 12.3, y: 8.1 } } }).mockResolvedValueOnce(focused)
    await screen.saveFocal(12.34, 8.06)
    expect(apiMock).toHaveBeenNthCalledWith(4, '/media/med_1/focal-point', { method: 'POST', body: { focal: { x: 12.3, y: 8.1 }, reason: 'Set the focal point in the media library' } })
    expect(apiMock).toHaveBeenNthCalledWith(5, '/media/med_1')
    expect(screen.details.value).toEqual(focused)
    expect(screen.details.value?.media.focalX).toBe(197)
    expect(screen.details.value?.media.focalY).toBe(73)
    expect(screen.saving.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(onUpdated).toHaveBeenCalledTimes(4)
    expect(onUpdated).toHaveBeenLastCalledWith(focused.media)
    expect(onBinned).not.toHaveBeenCalled()
  })

  it('reloads the photo when the save returns the shared media view', async () => {
    const { screen, onUpdated } = screenOf()
    screen.details.value = field
    screen.alt.value = '  Shore line  '
    screen.decorative.value = false
    const saved = photo('med_1', { alt: 'Shore line' })
    apiMock
      .mockResolvedValueOnce({ media: { media_id: 'med_1', alt: 'Shore line', decorative: false, status: 'ready' } })
      .mockResolvedValueOnce(saved)
    await screen.saveAlt()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/media/med_1/alt', { method: 'POST', body: { alt: 'Shore line', decorative: false, reason: 'Saved alt text in the media library' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/media/med_1')
    expect(screen.details.value).toEqual(saved)
    expect(screen.details.value?.media.alt).toBe('Shore line')
    expect(screen.details.value?.media.id).toBe('med_1')
    expect(screen.details.value?.media.focalX).toBe(800)
    expect(screen.details.value?.media.placeholder).toBeNull()
    expect(screen.details.value?.media.status).toBe('ready')
    expect(screen.alt.value).toBe('  Shore line  ')
    expect(screen.decorative.value).toBe(false)
    expect(onUpdated).toHaveBeenCalledWith(saved.media)
  })

  it('does not patch without a photo', async () => {
    const { screen, onUpdated } = screenOf()
    screen.error.value = 'Earlier problem.'
    screen.alt.value = 'Shore line'
    screen.decorative.value = true
    await screen.saveAlt()
    await screen.saveFocal(1, 2)
    expect(apiMock).not.toHaveBeenCalled()
    expect(onUpdated).not.toHaveBeenCalled()
    expect(screen.saving.value).toBe(false)
    expect(screen.error.value).toBe('Earlier problem.')
    expect(screen.alt.value).toBe('Shore line')
    expect(screen.decorative.value).toBe(true)
    expect(screen.details.value).toBeNull()
  })

  it('shows the server message when a save fails, and a plain line for anything else', async () => {
    const { screen, onUpdated } = screenOf()
    screen.details.value = field
    screen.alt.value = 'Shore line'
    screen.error.value = 'Earlier problem.'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'Alt text is too long.'))
    await screen.saveAlt()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1/alt', { method: 'POST', body: { alt: 'Shore line', decorative: false, reason: 'Saved alt text in the media library' } })
    expect(screen.error.value).toBe('Alt text is too long.')
    expect(screen.saving.value).toBe(false)
    expect(screen.details.value).toEqual(field)
    expect(screen.alt.value).toBe('Shore line')
    expect(onUpdated).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.saveAlt()
    expect(screen.error.value).toBe('Could not save that.')
    expect(screen.saving.value).toBe(false)
    expect(screen.details.value).toEqual(field)
    expect(onUpdated).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(2)

    apiMock.mockResolvedValueOnce({ media: { alt: 'Shore line' } })
    onUpdated.mockImplementationOnce(() => { throw new Error('emit failed') })
    await screen.saveAlt()
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(onUpdated).toHaveBeenCalledTimes(1)
    expect(onUpdated).toHaveBeenCalledWith(expect.objectContaining({ alt: 'Shore line', filename: 'med_1.jpg' }))
    expect(screen.error.value).toBe('Could not save that.')
    expect(screen.saving.value).toBe(false)
    expect(screen.details.value?.media.alt).toBe('Shore line')
    expect(screen.details.value?.media.filename).toBe('med_1.jpg')
  })

  it('reads the media id when the alt text is saved', async () => {
    const { screen, onUpdated, setItemId } = screenOf()
    screen.details.value = photo('med_9')
    screen.alt.value = 'Harbour'
    setItemId('med_9')
    apiMock.mockResolvedValueOnce({ media: { alt: 'Harbour' } })
    await screen.saveAlt()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_9/alt', { method: 'POST', body: { alt: 'Harbour', decorative: false, reason: 'Saved alt text in the media library' } })
    expect(onUpdated).toHaveBeenCalledTimes(1)
    expect(screen.saving.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('suggests alt text only for an image or an svg when the assistant is on', async () => {
    const { screen } = screenOf()
    screen.aiAvailable.value = true
    expect(screen.canSuggest.value).toBe(false)
    screen.details.value = field
    expect(screen.canSuggest.value).toBe(true)
    screen.decorative.value = true
    expect(screen.canSuggest.value).toBe(false)
    screen.decorative.value = false
    for (const kind of ['video', 'document', 'font'] as const) {
      screen.details.value = photo('med_1', { kind })
      expect(screen.canSuggest.value).toBe(false)
    }
    screen.details.value = photo('med_1', { kind: 'svg', mime: 'image/svg+xml' })
    expect(screen.canSuggest.value).toBe(true)
    screen.aiAvailable.value = false
    expect(screen.canSuggest.value).toBe(false)

    screen.error.value = 'keep'
    screen.suggestion.value = 'keep'
    screen.suggestMessage.value = 'keep'
    screen.details.value = field
    screen.decorative.value = true
    screen.aiAvailable.value = true
    await screen.suggestAlt()
    screen.details.value = photo('med_1', { kind: 'video' })
    screen.decorative.value = false
    await screen.suggestAlt()
    screen.details.value = null
    await screen.suggestAlt()
    screen.details.value = field
    screen.aiAvailable.value = false
    await screen.suggestAlt()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('keep')
    expect(screen.suggestion.value).toBe('keep')
    expect(screen.suggestMessage.value).toBe('keep')
    expect(screen.suggesting.value).toBe(false)
  })

  it('posts for a suggestion and stores the text, or the plain line when none comes back', async () => {
    let resolveSuggest: (value: { suggestion: string | null; message?: string }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSuggest = resolve }))
    const { screen, onUpdated, onBinned } = screenOf()
    screen.details.value = field
    screen.aiAvailable.value = true
    screen.suggestion.value = 'old'
    screen.suggestMessage.value = 'old message'
    screen.error.value = 'Earlier problem.'

    const pending = screen.suggestAlt()

    expect(screen.suggesting.value).toBe(true)
    expect(screen.suggestion.value).toBeNull()
    expect(screen.suggestMessage.value).toBe('')
    expect(screen.error.value).toBe('')
    expect(screen.details.value).toEqual(field)
    expect(onUpdated).not.toHaveBeenCalled()
    expect(onBinned).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1/suggest-alt', { method: 'POST', body: { reason: 'Asked for suggested alt text in the media library' } })

    resolveSuggest({ suggestion: 'A green field by the water' })
    await pending
    expect(screen.suggestion.value).toBe('A green field by the water')
    expect(screen.suggestMessage.value).toBe('')
    expect(screen.suggesting.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.alt.value).toBe('')

    apiMock.mockResolvedValueOnce({ suggestion: 'A harbour', message: 'Check the place name.' })
    await screen.suggestAlt()
    expect(screen.suggestion.value).toBe('A harbour')
    expect(screen.suggestMessage.value).toBe('Check the place name.')
    expect(screen.suggesting.value).toBe(false)

    apiMock.mockResolvedValueOnce({ suggestion: null, message: 'The photo is too dark.' })
    await screen.suggestAlt()
    expect(screen.suggestion.value).toBeNull()
    expect(screen.suggestMessage.value).toBe('The photo is too dark.')

    apiMock.mockResolvedValueOnce({ suggestion: null })
    await screen.suggestAlt()
    expect(screen.suggestion.value).toBeNull()
    expect(screen.suggestMessage.value).toBe('No suggestion was returned.')
    expect(screen.suggesting.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(4)
  })

  it('shows the server message when a suggestion fails, and a plain line for anything else', async () => {
    const { screen } = screenOf()
    screen.details.value = field
    screen.aiAvailable.value = true
    screen.alt.value = 'A green field'
    apiMock.mockRejectedValueOnce(new ApiError(503, 'unavailable', 'The assistant is down.'))
    await screen.suggestAlt()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1/suggest-alt', { method: 'POST', body: { reason: 'Asked for suggested alt text in the media library' } })
    expect(screen.error.value).toBe('The assistant is down.')
    expect(screen.suggestion.value).toBeNull()
    expect(screen.suggestMessage.value).toBe('')
    expect(screen.suggesting.value).toBe(false)
    expect(screen.alt.value).toBe('A green field')
    expect(screen.details.value).toEqual(field)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.suggestAlt()
    expect(screen.error.value).toBe('Could not suggest alt text.')
    expect(screen.suggestion.value).toBeNull()
    expect(screen.suggesting.value).toBe(false)
    expect(screen.details.value).toEqual(field)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('reads the media id when a suggestion is requested', async () => {
    const { screen, setItemId } = screenOf()
    screen.details.value = photo('med_9', { kind: 'svg' })
    screen.aiAvailable.value = true
    setItemId('med_9')
    apiMock.mockResolvedValueOnce({ suggestion: 'A mark' })
    await screen.suggestAlt()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_9/suggest-alt', { method: 'POST', body: { reason: 'Asked for suggested alt text in the media library' } })
    expect(screen.suggestion.value).toBe('A mark')
    expect(screen.suggestMessage.value).toBe('')
    expect(screen.suggesting.value).toBe(false)
  })

  it('deletes the photo and passes the id on', async () => {
    let resolveBin: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveBin = resolve }))
    const { screen, onUpdated, onBinned } = screenOf()
    screen.details.value = field
    screen.error.value = 'Earlier problem.'
    screen.alt.value = 'A green field'

    const pending = screen.bin()

    expect(screen.error.value).toBe('')
    expect(screen.details.value).toEqual(field)
    expect(screen.alt.value).toBe('A green field')
    expect(screen.saving.value).toBe(false)
    expect(onBinned).not.toHaveBeenCalled()
    expect(onUpdated).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/manage/media/delete', { method: 'POST', body: { media_id: 'med_1', reason: 'Moved the photo to the bin in the media library' } })

    resolveBin({})
    await pending
    expect(onBinned).toHaveBeenCalledTimes(1)
    expect(onBinned).toHaveBeenCalledWith('med_1')
    expect(screen.error.value).toBe('')
    expect(screen.details.value).toEqual(field)
    expect(screen.saving.value).toBe(false)
    expect(onUpdated).not.toHaveBeenCalled()
  })

  it('does not delete without a photo', async () => {
    const { screen, onBinned } = screenOf()
    screen.error.value = 'Earlier problem.'
    await screen.bin()
    expect(apiMock).not.toHaveBeenCalled()
    expect(onBinned).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('Earlier problem.')
    expect(screen.details.value).toBeNull()
  })

  it('shows the server message when a delete fails, and a plain line for anything else', async () => {
    const { screen, onBinned } = screenOf()
    screen.details.value = field
    screen.error.value = 'Earlier problem.'
    apiMock.mockRejectedValueOnce(new ApiError(409, 'in_use', 'That photo is still in use.'))
    await screen.bin()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/manage/media/delete', { method: 'POST', body: { media_id: 'med_1', reason: 'Moved the photo to the bin in the media library' } })
    expect(screen.error.value).toBe('That photo is still in use.')
    expect(screen.details.value).toEqual(field)
    expect(onBinned).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.bin()
    expect(screen.error.value).toBe('Could not bin that photo.')
    expect(screen.details.value).toEqual(field)
    expect(onBinned).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(2)

    apiMock.mockResolvedValueOnce({})
    onBinned.mockImplementationOnce(() => { throw new Error('emit failed') })
    await screen.bin()
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(onBinned).toHaveBeenCalledTimes(1)
    expect(onBinned).toHaveBeenCalledWith('med_1')
    expect(screen.error.value).toBe('Could not bin that photo.')
    expect(screen.details.value).toEqual(field)
  })

  it('reads the media id when the photo is deleted', async () => {
    const { screen, onBinned, setItemId } = screenOf()
    screen.details.value = photo('med_9')
    setItemId('med_9')
    apiMock.mockResolvedValueOnce({})
    await screen.bin()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/manage/media/delete', { method: 'POST', body: { media_id: 'med_9', reason: 'Moved the photo to the bin in the media library' } })
    expect(onBinned).toHaveBeenCalledTimes(1)
    expect(onBinned).toHaveBeenCalledWith('med_9')
    expect(screen.error.value).toBe('')
  })
})
