import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import type { MediaDetails } from '../app/utils/media'
import { useMediaCrop } from '../app/composables/useMediaItem'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const frame = { x: 10, y: 20, width: 800, height: 450 }

function photo(id: string, over: Partial<MediaDetails> = {}): MediaDetails {
  return {
    media: {
      id,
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
    },
    preview: `${id}-1280.webp`,
    renditions: [`${id}-640.webp`, `${id}-1280.webp`],
    crops: [{ id: 'crp_old', ratio: '1:1', breakpoint: 'desktop', x: 0, y: 0, width: 900, height: 900, renditions: [`${id}-1x1-640.webp`] }],
    usedOn: [{ pageId: 'page_1', title: 'Home', inDraft: true, live: false }],
    ...over,
  }
}

const field = photo('med_1')
const harbour = photo('med_2')

function screenOf() {
  let mediaId = 'med_1'
  let ratio = '16:9'
  let crop = { ...frame }
  const onApproved = vi.fn()
  const screen = useMediaCrop(() => mediaId, () => ratio, () => crop, onApproved)
  return {
    screen,
    onApproved,
    rect: () => crop,
    setMediaId: (next: string) => { mediaId = next },
    setRatio: (next: string) => { ratio = next },
    setRect: (next: typeof crop) => { crop = next },
  }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useMediaCrop', () => {
  it('starts idle', () => {
    const { screen, onApproved } = screenOf()
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.details.value).toBeNull()
    expect(onApproved).not.toHaveBeenCalled()
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('loads the photo for the open media id', async () => {
    const { screen, onApproved } = screenOf()
    screen.error.value = 'Earlier problem.'
    screen.details.value = harbour
    apiMock.mockResolvedValueOnce(field)
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1')
    expect(screen.details.value).toEqual(field)
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(onApproved).not.toHaveBeenCalled()
  })

  it('keeps the open photo until the next one arrives, and clears an earlier error while it waits', async () => {
    let resolveLoad: (value: MediaDetails) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const { screen } = screenOf()
    screen.error.value = 'Earlier problem.'
    screen.details.value = field

    const pending = screen.load()

    expect(screen.error.value).toBe('')
    expect(screen.details.value).toEqual(field)
    expect(screen.saving.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1')

    resolveLoad(harbour)
    await pending
    expect(screen.details.value).toEqual(harbour)
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
  })

  it('shows the server message or the error text when the photo fails to open, and a plain line for anything else', async () => {
    const { screen, onApproved } = screenOf()
    screen.details.value = field
    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That photo is gone.'))
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1')
    expect(screen.error.value).toBe('That photo is gone.')
    expect(screen.details.value).toEqual(field)
    expect(screen.saving.value).toBe(false)
    expect(onApproved).not.toHaveBeenCalled()

    apiMock.mockResolvedValueOnce(harbour)
    await screen.load()
    expect(screen.details.value).toEqual(harbour)
    expect(screen.error.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('offline')

    apiMock.mockRejectedValueOnce('gone')
    await screen.load()
    expect(screen.error.value).toBe('Could not open this crop.')
    expect(screen.details.value).toEqual(harbour)
    expect(screen.saving.value).toBe(false)
    expect(onApproved).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(4)
  })

  it('reads the media id when the photo is requested', async () => {
    const { screen, setMediaId } = screenOf()
    setMediaId('med_9')
    apiMock.mockResolvedValueOnce(photo('med_9'))
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_9')
    expect(screen.details.value).toEqual(photo('med_9'))
    expect(screen.error.value).toBe('')
  })

  it('posts the ratio and the frame, then passes the new crop id on', async () => {
    const { screen, onApproved, rect } = screenOf()
    screen.details.value = field
    screen.error.value = 'Earlier problem.'
    let resolveSave: (value: { cropId: string }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))

    const pending = screen.approve()

    expect(screen.saving.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.details.value).toEqual(field)
    expect(onApproved).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1/crops', {
      method: 'POST',
      body: { ratio: '16:9', rect: rect(), reason: 'Approved the 16:9 crop in the media library' },
    })

    resolveSave({ cropId: 'crp_new' })
    await pending
    expect(onApproved).toHaveBeenCalledTimes(1)
    expect(onApproved).toHaveBeenCalledWith('crp_new')
    expect(screen.saving.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.details.value).toEqual(field)
  })

  it('shows the server message when a crop fails, and a plain line for anything else', async () => {
    const { screen, onApproved, rect } = screenOf()
    screen.details.value = field
    screen.error.value = 'Earlier problem.'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That crop is outside the photo.'))
    await screen.approve()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1/crops', {
      method: 'POST',
      body: { ratio: '16:9', rect: rect(), reason: 'Approved the 16:9 crop in the media library' },
    })
    expect(screen.error.value).toBe('That crop is outside the photo.')
    expect(screen.saving.value).toBe(false)
    expect(screen.details.value).toEqual(field)
    expect(onApproved).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.approve()
    expect(screen.error.value).toBe('Could not save that crop.')
    expect(screen.saving.value).toBe(false)
    expect(screen.details.value).toEqual(field)
    expect(onApproved).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(2)

    apiMock.mockResolvedValueOnce({ cropId: 'crp_new' })
    onApproved.mockImplementationOnce(() => { throw new Error('emit failed') })
    await screen.approve()
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(onApproved).toHaveBeenCalledTimes(1)
    expect(onApproved).toHaveBeenCalledWith('crp_new')
    expect(screen.error.value).toBe('Could not save that crop.')
    expect(screen.saving.value).toBe(false)
    expect(screen.details.value).toEqual(field)
  })

  it('reads the media id, the ratio and the frame when the crop is saved', async () => {
    const { screen, onApproved, setMediaId, setRatio, setRect } = screenOf()
    const next = { x: 4, y: 8, width: 400, height: 300 }
    setMediaId('med_9')
    setRatio('4:3')
    setRect(next)
    apiMock.mockResolvedValueOnce({ cropId: 'crp_9' })
    await screen.approve()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_9/crops', {
      method: 'POST',
      body: { ratio: '4:3', rect: next, reason: 'Approved the 4:3 crop in the media library' },
    })
    expect(onApproved).toHaveBeenCalledTimes(1)
    expect(onApproved).toHaveBeenCalledWith('crp_9')
    expect(screen.saving.value).toBe(false)
    expect(screen.error.value).toBe('')
  })
})
