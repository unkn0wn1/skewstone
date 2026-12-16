import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, apiUpload } from '../app/utils/api'
import type { MediaItem } from '../app/utils/media'
import { useMediaGrid } from '../app/composables/useMediaLibrary'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn(), apiUpload: vi.fn() }
})

const apiMock = vi.mocked(api)
const apiUploadMock = vi.mocked(apiUpload)

type GridKind = 'image' | 'video' | 'document' | 'font' | undefined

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

function file(name: string, type = '') {
  return new File(['x'], name, { type })
}

function reasonFor(name: string) {
  return { reason: `Uploaded ${name} in the media library` }
}

function uploaded(over: { media_id: string; filename: string; kind?: MediaItem['kind']; status?: MediaItem['status']; alt?: string | null }) {
  const kind = over.kind ?? 'image'
  return {
    uploaded: 1,
    failed: 0,
    results: [{
      filename: over.filename,
      status: 'done' as const,
      duplicate: false,
      media: {
        media_id: over.media_id,
        filename: over.filename,
        kind,
        alt: over.alt ?? null,
        decorative: false,
        width: 10,
        height: 10,
        status: over.status ?? 'ready',
        created_at: '2026-01-01T00:00:00.000Z',
        focal: null,
      },
    }],
    next_steps: ['Use the file.'],
  }
}

function failedUpload(filename: string, error: string) {
  return { uploaded: 0, failed: 1, results: [{ filename, status: 'failed' as const, error }], next_steps: [] }
}

function screenOf(kind: () => GridKind = () => undefined) {
  const onUploaded = vi.fn()
  return { screen: useMediaGrid(kind, onUploaded), onUploaded }
}

const photoMessage = 'Use a JPEG, PNG, WebP, AVIF or a prepared video.'
const fileMessage = 'Use a photo, a prepared video, a document (PDF, Word, Excel, PowerPoint, OpenDocument, csv or txt) or a WOFF2 font.'

afterEach(() => {
  apiMock.mockReset()
  apiUploadMock.mockReset()
  vi.useRealTimers()
})

describe('useMediaGrid', () => {
  it('loads one page of the library for the current search and kind', async () => {
    let kind: GridKind = 'image'
    const { screen, onUploaded } = screenOf(() => kind)
    expect(screen.loading.value).toBe(true)
    expect(screen.uploading.value).toBe(false)
    expect(screen.items.value).toEqual([])
    expect(screen.total.value).toBe(0)
    expect(screen.search.value).toBe('')
    expect(screen.error.value).toBe('')

    const stale = media({ id: 'old' })
    const photo = media()
    const clip = media({ id: 'med_2', kind: 'video', filename: 'clip.mp4', mime: 'video/mp4' })
    screen.search.value = 'cat & dog'
    screen.error.value = 'Earlier problem.'
    screen.items.value = [stale]
    screen.total.value = 4

    let resolveLoad: (value: { items: MediaItem[]; total: number }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const pending = screen.load()
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.items.value).toEqual([stale])
    expect(screen.total.value).toBe(4)
    expect(screen.uploading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media?search=cat+%26+dog&kind=image&pageSize=50')
    expect(onUploaded).not.toHaveBeenCalled()

    resolveLoad({ items: [photo, clip], total: 80 })
    await pending
    expect(screen.items.value).toEqual([photo, clip])
    expect(screen.total.value).toBe(80)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.search.value).toBe('cat & dog')

    screen.search.value = ''
    kind = undefined
    apiMock.mockResolvedValueOnce({ items: [], total: 0 })
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/media?pageSize=50')
    expect(screen.items.value).toEqual([])
    expect(screen.total.value).toBe(0)
    expect(screen.loading.value).toBe(false)

    screen.search.value = '  '
    kind = 'font'
    apiMock.mockResolvedValueOnce({ items: [photo], total: 1 })
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(3, '/media?search=++&kind=font&pageSize=50')
    expect(screen.items.value).toEqual([photo])
    expect(screen.total.value).toBe(1)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    const { screen } = screenOf(() => 'document')
    const stale = media({ id: 'med_9', kind: 'document', filename: 'a.pdf', mime: 'application/pdf' })
    apiMock.mockResolvedValueOnce({ items: [stale], total: 2 })
    await screen.load()
    expect(apiMock).toHaveBeenCalledWith('/media?kind=document&pageSize=50')

    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Media is down.'))
    await screen.load()
    expect(screen.error.value).toBe('Media is down.')
    expect(screen.items.value).toEqual([stale])
    expect(screen.total.value).toBe(2)
    expect(screen.loading.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load the media library.')
    expect(screen.items.value).toEqual([stale])
    expect(screen.total.value).toBe(2)
    expect(screen.loading.value).toBe(false)
  })

  it('refuses files the grid cannot take, and does not ask the server', async () => {
    const image = screenOf(() => 'image')
    image.screen.items.value = [media()]
    image.screen.total.value = 1
    await image.screen.uploadFiles([file('notes.pdf', 'application/pdf'), file('notes.txt', 'text/plain')])
    expect(image.screen.error.value).toBe(photoMessage)
    expect(image.screen.uploading.value).toBe(false)
    expect(image.screen.items.value).toEqual([media()])
    expect(image.screen.total.value).toBe(1)
    expect(apiMock).not.toHaveBeenCalled()
    expect(apiUploadMock).not.toHaveBeenCalled()
    expect(image.onUploaded).not.toHaveBeenCalled()

    const video = screenOf(() => 'video')
    await video.screen.uploadFiles([])
    expect(video.screen.error.value).toBe(photoMessage)
    expect(apiUploadMock).not.toHaveBeenCalled()

    for (const kind of [undefined, 'document', 'font'] as const) {
      const open = screenOf(() => kind)
      await open.screen.uploadFiles([file('run.exe', 'application/octet-stream'), file('bare', '')])
      expect(open.screen.error.value).toBe(fileMessage)
      expect(open.screen.uploading.value).toBe(false)
      expect(open.onUploaded).not.toHaveBeenCalled()
    }
    expect(apiUploadMock).not.toHaveBeenCalled()
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('uploads each accepted file, waits until a processing photo is ready, reloads, and reports the fresh last item', async () => {
    const { screen, onUploaded } = screenOf(() => 'image')
    const first = file('a.jpg', 'image/jpeg')
    const skipped = file('notes.pdf', 'application/pdf')
    const second = file('b.webm', 'video/webm')
    const svg = file('c.svg', 'image/svg+xml')
    const fresh = media({ id: 'med_c', filename: 'c.svg', mime: 'image/svg+xml', alt: 'A line drawing.' })

    let resolveFirst: (value: ReturnType<typeof uploaded>) => void = () => {}
    apiUploadMock.mockReturnValueOnce(new Promise((resolve) => { resolveFirst = resolve }))
    apiUploadMock.mockResolvedValueOnce(uploaded({ media_id: 'med_b', filename: 'b.webm', kind: 'video', status: 'ready' }))
    apiUploadMock.mockResolvedValueOnce(uploaded({ media_id: 'med_c', filename: 'c.svg', status: 'ready' }))
    apiMock.mockResolvedValueOnce({ media: media({ id: 'med_a', status: 'processing' }) })
    apiMock.mockResolvedValueOnce({ media: media({ id: 'med_a', status: 'ready' }) })
    apiMock.mockResolvedValueOnce({ items: [fresh], total: 12 })

    screen.search.value = 'cat & dog'
    screen.error.value = 'old'
    screen.loading.value = false
    const pending = screen.uploadFiles([first, skipped, second, svg])
    expect(screen.uploading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.loading.value).toBe(false)
    expect(apiUploadMock).toHaveBeenCalledTimes(1)
    expect(apiUploadMock).toHaveBeenCalledWith('/media', first, reasonFor('a.jpg'))
    expect(apiMock).not.toHaveBeenCalled()
    expect(onUploaded).not.toHaveBeenCalled()

    resolveFirst(uploaded({ media_id: 'med_a', filename: 'a.jpg', status: 'processing' }))
    await pending
    expect(apiUploadMock).toHaveBeenCalledTimes(3)
    expect(apiUploadMock).toHaveBeenNthCalledWith(2, '/media', second, reasonFor('b.webm'))
    expect(apiUploadMock).toHaveBeenNthCalledWith(3, '/media', svg, reasonFor('c.svg'))
    expect(apiMock).toHaveBeenNthCalledWith(1, '/media/med_a')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/media/med_a')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/media?search=cat+%26+dog&kind=image&pageSize=50')
    expect(onUploaded).toHaveBeenCalledTimes(1)
    expect(onUploaded).toHaveBeenCalledWith(fresh)
    expect(screen.items.value).toEqual([fresh])
    expect(screen.total.value).toBe(12)
    expect(screen.loading.value).toBe(false)
    expect(screen.uploading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('uploads documents and fonts by extension, and photos by type, when the grid is open', async () => {
    const { screen, onUploaded } = screenOf(() => undefined)
    const accepted = [
      file('a.pdf', 'application/pdf'),
      file('b.DOCX', ''),
      file('c.xlsx', ''),
      file('d.pptx', ''),
      file('e.odt', ''),
      file('f.csv', 'text/csv'),
      file('g.txt', 'text/plain'),
      file('h.woff2', 'font/woff2'),
      file('i.png', 'image/png'),
    ]
    accepted.forEach((item) => apiUploadMock.mockResolvedValueOnce(uploaded({ media_id: item.name, filename: item.name, status: 'ready' })))
    const fresh = media({ id: 'i.png', filename: 'i.png', alt: 'Fresh' })
    apiMock.mockResolvedValueOnce({ items: [fresh], total: 9 })

    await screen.uploadFiles([...accepted, file('run.exe', ''), file('bare', '')])
    expect(apiUploadMock).toHaveBeenCalledTimes(accepted.length)
    accepted.forEach((item, index) => expect(apiUploadMock).toHaveBeenNthCalledWith(index + 1, '/media', item, reasonFor(item.name)))
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media?pageSize=50')
    expect(onUploaded).toHaveBeenCalledTimes(1)
    expect(onUploaded).toHaveBeenCalledWith(fresh)
    expect(screen.items.value).toEqual([fresh])
    expect(screen.total.value).toBe(9)
    expect(screen.error.value).toBe('')
    expect(screen.uploading.value).toBe(false)

    const documentGrid = screenOf(() => 'document')
    const photo = file('photo.jpg', 'image/jpeg')
    const pdf = file('a.pdf', 'application/pdf')
    apiUploadMock.mockResolvedValueOnce(uploaded({ media_id: 'med_photo', filename: 'photo.jpg', status: 'ready' }))
    apiUploadMock.mockResolvedValueOnce(uploaded({ media_id: 'med_doc', filename: 'a.pdf', kind: 'document', status: 'ready' }))
    apiMock.mockResolvedValueOnce({ items: [], total: 0 })
    await documentGrid.screen.uploadFiles([photo, pdf])
    expect(apiUploadMock).toHaveBeenNthCalledWith(accepted.length + 1, '/media', photo, reasonFor('photo.jpg'))
    expect(apiUploadMock).toHaveBeenNthCalledWith(accepted.length + 2, '/media', pdf, reasonFor('a.pdf'))
    expect(documentGrid.onUploaded).toHaveBeenCalledWith(expect.objectContaining({ id: 'med_doc', filename: 'a.pdf', kind: 'document' }))
    expect(apiMock).toHaveBeenLastCalledWith('/media?kind=document&pageSize=50')
  })

  it('reports the uploaded file when the reload omits it, including when that reload fails', async () => {
    const { screen, onUploaded } = screenOf(() => 'video')
    const existing = media({ id: 'med_old', kind: 'video', filename: 'old.mp4', mime: 'video/mp4' })
    screen.items.value = [existing]
    screen.total.value = 1
    screen.loading.value = false
    const clip = file('new.mp4', 'video/mp4')
    apiUploadMock.mockResolvedValueOnce(uploaded({ media_id: 'med_new', filename: 'new.mp4', kind: 'video', status: 'ready' }))
    apiMock.mockResolvedValueOnce({ items: [existing], total: 1 })
    await screen.uploadFiles([clip])
    expect(apiUploadMock).toHaveBeenCalledWith('/media', clip, reasonFor('new.mp4'))
    expect(apiMock).toHaveBeenCalledWith('/media?kind=video&pageSize=50')
    expect(onUploaded).toHaveBeenCalledTimes(1)
    expect(onUploaded).toHaveBeenCalledWith(expect.objectContaining({ id: 'med_new', filename: 'new.mp4', kind: 'video' }))
    expect(screen.items.value).toEqual([existing])
    expect(screen.total.value).toBe(1)
    expect(screen.error.value).toBe('')
    expect(screen.uploading.value).toBe(false)

    apiUploadMock.mockResolvedValueOnce(uploaded({ media_id: 'med_again', filename: 'again.mp4', kind: 'video', status: 'ready' }))
    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Library is down.'))
    await screen.uploadFiles([file('again.mp4', 'video/mp4')])
    expect(screen.error.value).toBe('Library is down.')
    expect(screen.items.value).toEqual([existing])
    expect(screen.total.value).toBe(1)
    expect(onUploaded).toHaveBeenCalledTimes(2)
    expect(onUploaded).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'med_again', filename: 'again.mp4' }))
    expect(screen.loading.value).toBe(false)
    expect(screen.uploading.value).toBe(false)

    apiUploadMock.mockResolvedValueOnce(uploaded({ media_id: 'med_again', filename: 'again.mp4', kind: 'video', status: 'ready' }))
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.uploadFiles([file('again.mp4', 'video/mp4')])
    expect(screen.error.value).toBe('Could not load the media library.')
    expect(screen.items.value).toEqual([existing])
    expect(onUploaded).toHaveBeenCalledTimes(3)
    expect(onUploaded).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'med_again', filename: 'again.mp4' }))
    expect(screen.uploading.value).toBe(false)
    expect(screen.loading.value).toBe(false)
  })

  it('stops after a failed file or failed processing and does not reload or report a file', async () => {
    const { screen, onUploaded } = screenOf(() => 'image')
    const kept = media({ id: 'kept' })
    screen.items.value = [kept]
    screen.total.value = 4
    screen.loading.value = false
    const first = file('a.jpg', 'image/jpeg')
    const second = file('b.png', 'image/png')
    const third = file('c.webp', 'image/webp')
    apiUploadMock
      .mockResolvedValueOnce(uploaded({ media_id: 'med_a', filename: 'a.jpg', status: 'ready' }))
      .mockResolvedValueOnce(failedUpload('b.png', 'The video could not be prepared.'))

    await screen.uploadFiles([first, second, third])
    expect(apiUploadMock).toHaveBeenCalledTimes(2)
    expect(apiUploadMock).toHaveBeenNthCalledWith(1, '/media', first, reasonFor('a.jpg'))
    expect(apiUploadMock).toHaveBeenNthCalledWith(2, '/media', second, reasonFor('b.png'))
    expect(apiMock).not.toHaveBeenCalled()
    expect(onUploaded).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('The video could not be prepared.')
    expect(screen.items.value).toEqual([kept])
    expect(screen.total.value).toBe(4)
    expect(screen.uploading.value).toBe(false)
    expect(screen.loading.value).toBe(false)

    apiUploadMock.mockResolvedValueOnce(uploaded({ media_id: 'med_a', filename: 'a.jpg', status: 'processing' }))
    apiMock.mockResolvedValueOnce({ media: media({ id: 'med_a', status: 'failed' }) })
    await screen.uploadFiles([first])
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/media/med_a')
    expect(screen.error.value).toBe('Making web-friendly sizes failed.')
    expect(onUploaded).not.toHaveBeenCalled()
    expect(screen.uploading.value).toBe(false)
    expect(screen.items.value).toEqual([kept])
  })

  it('shows the server message when an upload fails, and a plain line for anything else', async () => {
    const { screen, onUploaded } = screenOf(() => 'image')
    const kept = media()
    const jpeg = file('photo.jpg', 'image/jpeg')
    const extra = file('other.png', 'image/png')
    screen.items.value = [kept]
    screen.total.value = 3
    screen.loading.value = false
    screen.error.value = 'old'

    let rejectUpload: (err: unknown) => void = () => {}
    apiUploadMock.mockReturnValueOnce(new Promise((_resolve, reject) => { rejectUpload = reject }))
    const pending = screen.uploadFiles([jpeg, extra])
    expect(screen.uploading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(apiUploadMock).toHaveBeenCalledTimes(1)
    expect(apiUploadMock).toHaveBeenCalledWith('/media', jpeg, reasonFor('photo.jpg'))
    rejectUpload(new ApiError(413, 'too_large', 'That file is too large.'))
    await pending
    expect(apiUploadMock).toHaveBeenCalledTimes(1)
    expect(apiMock).not.toHaveBeenCalled()
    expect(onUploaded).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('That file is too large.')
    expect(screen.items.value).toEqual([kept])
    expect(screen.total.value).toBe(3)
    expect(screen.uploading.value).toBe(false)
    expect(screen.loading.value).toBe(false)

    apiUploadMock.mockRejectedValueOnce(new Error('offline'))
    await screen.uploadFiles([jpeg])
    expect(screen.error.value).toBe('Could not upload that file.')
    expect(screen.items.value).toEqual([kept])
    expect(screen.uploading.value).toBe(false)
    expect(onUploaded).not.toHaveBeenCalled()

    vi.useFakeTimers()
    apiUploadMock.mockResolvedValueOnce(uploaded({ media_id: 'med_job', filename: 'photo.jpg', status: 'processing' }))
    apiMock.mockResolvedValue({ media: media({ id: 'med_job', status: 'processing' }) })
    const waiting = screen.uploadFiles([jpeg])
    await vi.advanceTimersByTimeAsync(21_000)
    await waiting
    expect(apiMock).toHaveBeenCalledWith('/media/med_job')
    expect(onUploaded).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('Making web-friendly sizes is taking longer than expected. Refresh in a moment.')
    expect(screen.uploading.value).toBe(false)
    expect(screen.items.value).toEqual([kept])
    vi.useRealTimers()

    apiUploadMock.mockResolvedValueOnce(uploaded({ media_id: 'med_job', filename: 'photo.jpg', status: 'processing' }))
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.uploadFiles([jpeg])
    expect(screen.error.value).toBe('Could not upload that file.')
    expect(screen.items.value).toEqual([kept])
    expect(screen.total.value).toBe(3)
    expect(screen.uploading.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(onUploaded).not.toHaveBeenCalled()
  })

  it('sends optional alt, decorative and focal with the reason', async () => {
    const { screen } = screenOf(() => 'image')
    const photo = file('hill.jpg', 'image/jpeg')
    apiUploadMock.mockResolvedValueOnce(uploaded({ media_id: 'med_hill', filename: 'hill.jpg', status: 'ready', alt: 'A green hill.' }))
    apiMock.mockResolvedValueOnce({ items: [], total: 0 })
    await screen.uploadFiles([photo], { alt: 'A green hill.', decorative: false, focal: { x: 10, y: 20 } })
    expect(apiUploadMock).toHaveBeenCalledWith('/media', photo, {
      reason: 'Uploaded hill.jpg in the media library',
      alt: 'A green hill.',
      decorative: false,
      focal: { x: 10, y: 20 },
    })
  })
})
