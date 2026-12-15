import { afterEach, describe, expect, it, vi } from 'vitest'
import { SAMPLE_MEDIA_ID } from '#shared/blocks/library'
import { ApiError, api } from '../app/utils/api'
import { mediaFileUrl, type MediaDetails } from '../app/utils/media'
import { useSectionFieldsMedia, type SectionFieldsPreview } from '../app/composables/useMediaItem'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const empty: SectionFieldsPreview = { alt: '', src: null, width: 0, height: 0 }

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
      preview: `${id}-item.webp`,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    preview: `${id}-1280.webp`,
    renditions: [`${id}.jpg`, `${id}-640.webp`, `${id}-1280.webp`],
    crops: [],
    usedOn: [],
    ...over,
  }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useSectionFieldsMedia', () => {
  it('starts with no previews', () => {
    const screen = useSectionFieldsMedia()
    expect(screen.previews.value).toEqual({})
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('loads the preview file, alt and size, and does not ask again', async () => {
    const screen = useSectionFieldsMedia()
    const kept: SectionFieldsPreview = { alt: 'Kept', src: '/keep', width: 1, height: 2 }
    screen.previews.value.med_keep = kept
    let resolveLoad: (value: MediaDetails) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))

    const pending = screen.loadPreview('med_1')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1')
    expect(screen.previews.value.med_1).toBeUndefined()
    expect(screen.previews.value.med_keep).toEqual(kept)

    resolveLoad(photo('med_1'))
    await pending
    expect(screen.previews.value.med_1).toEqual({
      alt: 'A green field',
      src: mediaFileUrl('med_1', 'med_1-1280.webp'),
      width: 1600,
      height: 900,
    })
    expect(screen.previews.value.med_keep).toEqual(kept)

    await screen.loadPreview('med_1')
    expect(apiMock).toHaveBeenCalledTimes(1)
  })

  it('uses the first webp rendition when the preview name is missing, then the placeholder', async () => {
    const screen = useSectionFieldsMedia()
    const webp = photo('med_2', { preview: null })
    apiMock.mockResolvedValueOnce(webp)
    await screen.loadPreview('med_2')
    expect(apiMock).toHaveBeenCalledWith('/media/med_2')
    expect(screen.previews.value.med_2).toEqual({
      alt: 'A green field',
      src: mediaFileUrl('med_2', 'med_2-640.webp'),
      width: 1600,
      height: 900,
    })

    const marked = photo('med_3', {
      preview: null,
      renditions: ['med_3.jpg', 'med_3.png'],
      media: { ...photo('med_3').media, alt: null, width: null, height: null, placeholder: 'data:image/gif;base64,abc' },
    })
    apiMock.mockResolvedValueOnce(marked)
    await screen.loadPreview('med_3')
    expect(apiMock).toHaveBeenCalledWith('/media/med_3')
    expect(screen.previews.value.med_3).toEqual({ alt: '', src: 'data:image/gif;base64,abc', width: 0, height: 0 })
    expect(screen.previews.value.med_2?.src).toBe(mediaFileUrl('med_2', 'med_2-640.webp'))
  })

  it('does not ask for an empty id, the sample photo, or an id already stored', async () => {
    const screen = useSectionFieldsMedia()
    const picked: SectionFieldsPreview = { alt: 'Picked', src: '/picked', width: 4, height: 5 }
    screen.previews.value.med_picked = picked
    await screen.loadPreview('')
    await screen.loadPreview(SAMPLE_MEDIA_ID)
    await screen.loadPreview('med_picked')
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.previews.value).toEqual({ med_picked: picked })
  })

  it('stores an empty preview when the lookup fails, for a server error and for anything else', async () => {
    const screen = useSectionFieldsMedia()
    const kept: SectionFieldsPreview = { alt: 'Kept', src: '/keep', width: 1, height: 2 }
    screen.previews.value.med_keep = kept

    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That photo is gone.'))
    await screen.loadPreview('med_1')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_1')
    expect(screen.previews.value.med_1).toEqual(empty)
    expect(screen.previews.value.med_keep).toEqual(kept)

    await screen.loadPreview('med_1')
    expect(apiMock).toHaveBeenCalledTimes(1)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.loadPreview('med_2')
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenCalledWith('/media/med_2')
    expect(screen.previews.value.med_2).toEqual(empty)
    expect(screen.previews.value.med_1).toEqual(empty)
    expect(screen.previews.value.med_keep).toEqual(kept)

    apiMock.mockRejectedValueOnce('gone')
    await screen.loadPreview('med_3')
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(apiMock).toHaveBeenCalledWith('/media/med_3')
    expect(screen.previews.value.med_3).toEqual(empty)
    expect(screen.previews.value.med_keep).toEqual(kept)
  })
})
