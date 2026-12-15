import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import type { PreviewLinkSubject } from '#shared/preview-links'
import { usePreviewLinks, type PreviewLinkList, type PreviewLinkView } from '../app/composables/usePreviewLinks'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const link: PreviewLinkView = {
  id: 'pvl_1',
  prefix: 'abcd1234',
  label: 'Trustees',
  createdBy: { id: 'user_1', name: 'Ada' },
  createdAt: '2026-01-01T00:00:00.000Z',
  expiresAt: '2026-01-08T00:00:00.000Z',
  lastViewedAt: null,
  viewCount: 0,
  state: 'active',
  newerDraft: false,
}

function list(links: PreviewLinkView[] = [link], over: Partial<PreviewLinkList> = {}): PreviewLinkList {
  return { enabled: true, serverOff: false, configured: true, links, ...over }
}

function openScreen(type: PreviewLinkSubject = 'page', id = 'page_1') {
  const subject: { type: PreviewLinkSubject; id: string } = { type, id }
  const onMade = vi.fn()
  const screen = usePreviewLinks(() => subject.type, () => subject.id, onMade)
  return { subject, onMade, screen }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('usePreviewLinks', () => {
  it('starts idle, then loads the links for the current subject', async () => {
    const { screen } = openScreen('page', 'page 1')
    expect(screen.loading.value).toBe(false)
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.data.value).toBeNull()
    expect(screen.days.value).toBe(7)
    expect(screen.label.value).toBe('')
    expect(screen.made.value).toBeNull()

    apiMock.mockResolvedValueOnce(list())
    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/preview-links?subject_type=page&subject_id=page%201')
    expect(screen.data.value).toEqual(list())
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
  })

  it('asks again with the subject as it is now', async () => {
    const { screen, subject } = openScreen()
    apiMock.mockResolvedValueOnce(list())
    await screen.load()

    subject.type = 'change'
    subject.id = 'chg/1'
    apiMock.mockResolvedValueOnce(list([], { enabled: false }))
    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/preview-links?subject_type=change&subject_id=chg%2F1')
    expect(screen.data.value).toEqual(list([], { enabled: false }))
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('stays loading until the list returns, and clears an earlier error while it waits', async () => {
    let resolveList: (value: PreviewLinkList) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))
    const { screen } = openScreen()
    screen.error.value = 'Earlier problem.'
    screen.data.value = list()

    const pending = screen.load()

    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.data.value).toEqual(list())
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/preview-links?subject_type=page&subject_id=page_1')

    const next = list([], { configured: false })
    resolveList(next)
    await pending
    expect(screen.loading.value).toBe(false)
    expect(screen.data.value).toEqual(next)
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    const { screen } = openScreen()
    screen.data.value = list()
    screen.made.value = 'https://preview.example/s/kept'
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'You may not see these links.'))
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/preview-links?subject_type=page&subject_id=page_1')
    expect(screen.error.value).toBe('You may not see these links.')
    expect(screen.data.value).toEqual(list())
    expect(screen.made.value).toBe('https://preview.example/s/kept')
    expect(screen.loading.value).toBe(false)
    expect(screen.busy.value).toBe(false)

    apiMock.mockResolvedValueOnce(list([], { serverOff: true }))
    await screen.load()
    expect(screen.data.value).toEqual(list([], { serverOff: true }))
    expect(screen.error.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load the preview links.')
    expect(screen.data.value).toEqual(list([], { serverOff: true }))
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(3)
  })

  it('posts the trimmed label, shows the url, then reloads the list', async () => {
    const { screen, onMade } = openScreen()
    screen.days.value = 30
    screen.label.value = '  Trustees  '
    screen.error.value = 'old'
    screen.made.value = 'https://preview.example/s/old'
    let resolvePost: (value: { url: string }) => void = () => {}
    let resolveList: (value: PreviewLinkList) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePost = resolve }))
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))

    const pending = screen.make()

    expect(screen.busy.value).toBe(true)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.made.value).toBe('https://preview.example/s/old')
    expect(screen.label.value).toBe('  Trustees  ')
    expect(screen.days.value).toBe(30)
    expect(onMade).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/preview-links', {
      method: 'POST',
      body: { subject_type: 'page', subject_id: 'page_1', days: 30, label: 'Trustees' },
    })

    resolvePost({ url: 'https://preview.example/s/secret' })
    await Promise.resolve()
    expect(screen.made.value).toBe('https://preview.example/s/secret')
    expect(screen.label.value).toBe('')
    expect(screen.days.value).toBe(30)
    expect(onMade).toHaveBeenCalledTimes(1)
    expect(screen.busy.value).toBe(true)
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/preview-links?subject_type=page&subject_id=page_1')

    const next = list()
    resolveList(next)
    await pending
    expect(screen.data.value).toEqual(next)
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.made.value).toBe('https://preview.example/s/secret')
    expect(screen.label.value).toBe('')
    expect(onMade).toHaveBeenCalledTimes(1)
  })

  it('sends a null label when the name is blank', async () => {
    const { screen, onMade } = openScreen('change', 'chg/1')
    screen.label.value = '   '
    screen.days.value = 1
    apiMock.mockResolvedValueOnce({ url: 'https://preview.example/s/new' })
    apiMock.mockResolvedValueOnce(list([]))
    await screen.make()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/preview-links', {
      method: 'POST',
      body: { subject_type: 'change', subject_id: 'chg/1', days: 1, label: null },
    })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/preview-links?subject_type=change&subject_id=chg%2F1')
    expect(screen.made.value).toBe('https://preview.example/s/new')
    expect(screen.label.value).toBe('')
    expect(screen.days.value).toBe(1)
    expect(screen.data.value).toEqual(list([]))
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(onMade).toHaveBeenCalledTimes(1)
  })

  it('shows the server message when a link cannot be made, and a plain line for anything else', async () => {
    const { screen, onMade } = openScreen()
    screen.label.value = 'Trustees'
    screen.days.value = 7
    screen.data.value = list()
    screen.made.value = 'https://preview.example/s/kept'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'Preview links are switched off.'))
    await screen.make()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/preview-links', {
      method: 'POST',
      body: { subject_type: 'page', subject_id: 'page_1', days: 7, label: 'Trustees' },
    })
    expect(screen.error.value).toBe('Preview links are switched off.')
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.label.value).toBe('Trustees')
    expect(screen.days.value).toBe(7)
    expect(screen.made.value).toBe('https://preview.example/s/kept')
    expect(screen.data.value).toEqual(list())
    expect(onMade).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.make()
    expect(screen.error.value).toBe('Could not make the link.')
    expect(screen.label.value).toBe('Trustees')
    expect(screen.made.value).toBe('https://preview.example/s/kept')
    expect(screen.data.value).toEqual(list())
    expect(screen.busy.value).toBe(false)
    expect(onMade).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('keeps the new url when the reload after making it fails', async () => {
    const { screen, onMade } = openScreen()
    screen.label.value = 'Trustees'
    apiMock.mockResolvedValueOnce({ url: 'https://preview.example/s/secret' })
    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'The list is down.'))
    await screen.make()
    expect(screen.made.value).toBe('https://preview.example/s/secret')
    expect(screen.label.value).toBe('')
    expect(screen.error.value).toBe('The list is down.')
    expect(screen.data.value).toBeNull()
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(onMade).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/preview-links?subject_type=page&subject_id=page_1')

    screen.label.value = 'Again'
    apiMock.mockResolvedValueOnce({ url: 'https://preview.example/s/next' })
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.make()
    expect(screen.made.value).toBe('https://preview.example/s/next')
    expect(screen.label.value).toBe('')
    expect(screen.error.value).toBe('Could not load the preview links.')
    expect(screen.busy.value).toBe(false)
    expect(onMade).toHaveBeenCalledTimes(2)
  })

  it('ends a link and reloads the list', async () => {
    const { screen, onMade } = openScreen()
    screen.data.value = list()
    screen.made.value = 'https://preview.example/s/secret'
    screen.error.value = 'old'
    let resolveDelete: (value: unknown) => void = () => {}
    let resolveList: (value: PreviewLinkList) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveDelete = resolve }))
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))

    const pending = screen.revoke('pvl_1')

    expect(screen.busy.value).toBe(true)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.data.value).toEqual(list())
    expect(screen.made.value).toBe('https://preview.example/s/secret')
    expect(onMade).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/preview-links/pvl_1', { method: 'DELETE' })

    resolveDelete({})
    await Promise.resolve()
    expect(screen.busy.value).toBe(true)
    expect(screen.loading.value).toBe(true)
    expect(screen.made.value).toBe('https://preview.example/s/secret')
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/preview-links?subject_type=page&subject_id=page_1')

    const next = list([])
    resolveList(next)
    await pending
    expect(screen.data.value).toEqual(next)
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.made.value).toBe('https://preview.example/s/secret')
    expect(onMade).not.toHaveBeenCalled()
  })

  it('shows the server message when a link cannot be ended, and a plain line for anything else', async () => {
    const { screen } = openScreen()
    screen.data.value = list()
    screen.made.value = 'https://preview.example/s/secret'
    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That link has already ended.'))
    await screen.revoke('pvl_1')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/preview-links/pvl_1', { method: 'DELETE' })
    expect(screen.error.value).toBe('That link has already ended.')
    expect(screen.data.value).toEqual(list())
    expect(screen.made.value).toBe('https://preview.example/s/secret')
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.revoke('pvl_9')
    expect(apiMock).toHaveBeenLastCalledWith('/preview-links/pvl_9', { method: 'DELETE' })
    expect(screen.error.value).toBe('Could not end the link.')
    expect(screen.data.value).toEqual(list())
    expect(screen.made.value).toBe('https://preview.example/s/secret')
    expect(screen.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })
})
