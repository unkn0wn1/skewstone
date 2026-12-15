import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { usePagesBin, type BinItem } from '../app/composables/usePagesBin'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function item(id: string, title: string, path: string | null): BinItem {
  return { id, title, path, deletedAt: '2026-01-01T00:00:00.000Z' }
}

const home = item('page_home', 'Home', '/home')
const about = item('page_about', 'About us', '/about')

afterEach(() => {
  apiMock.mockReset()
})

describe('usePagesBin', () => {
  it('loads deleted pages', async () => {
    apiMock.mockResolvedValueOnce({ items: [home, about] })
    const screen = usePagesBin()
    expect(screen.loading.value).toBe(true)
    expect(screen.items.value).toEqual([])
    expect(screen.error.value).toBe('')
    expect(screen.notice.value).toBe('')
    expect(screen.restoring.value).toBeNull()

    screen.notice.value = 'Already restored.'
    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/bin')
    expect(screen.items.value).toEqual([home, about])
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.notice.value).toBe('Already restored.')
    expect(screen.restoring.value).toBeNull()
  })

  it('stays loading until the bin returns, and clears an earlier error while it waits', async () => {
    let resolveList: (value: { items: BinItem[] }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))
    const screen = usePagesBin()
    screen.error.value = 'Earlier problem.'
    screen.items.value = [home]
    screen.notice.value = 'Already restored.'

    const pending = screen.load()

    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.items.value).toEqual([home])
    expect(screen.notice.value).toBe('Already restored.')
    resolveList({ items: [home, about] })
    await pending
    expect(screen.loading.value).toBe(false)
    expect(screen.items.value).toEqual([home, about])
    expect(screen.error.value).toBe('')
    expect(screen.notice.value).toBe('Already restored.')
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'You may not see the page bin.'))
    const screen = usePagesBin()
    screen.notice.value = 'Already restored.'
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/bin')
    expect(screen.error.value).toBe('You may not see the page bin.')
    expect(screen.items.value).toEqual([])
    expect(screen.loading.value).toBe(false)
    expect(screen.notice.value).toBe('Already restored.')

    apiMock.mockResolvedValueOnce({ items: [home, about] })
    await screen.load()
    expect(screen.items.value).toEqual([home, about])
    expect(screen.error.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load the bin.')
    expect(screen.items.value).toEqual([home, about])
    expect(screen.loading.value).toBe(false)
    expect(screen.notice.value).toBe('Already restored.')
  })

  it('restores a page in place, or as a draft when the old address was taken', async () => {
    const screen = usePagesBin()
    screen.items.value = [home, about]
    screen.error.value = 'old'
    screen.notice.value = 'old notice'
    let resolveRestore: (value: { page: { id: string; path: string }; moved: boolean }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveRestore = resolve }))

    const pending = screen.restore(home)

    expect(screen.restoring.value).toBe('page_home')
    expect(screen.error.value).toBe('')
    expect(screen.notice.value).toBe('')
    expect(screen.items.value).toEqual([home, about])
    resolveRestore({ page: { id: 'page_home', path: '/home' }, moved: false })
    await pending
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/page_home/restore', { method: 'POST', body: {} })
    expect(screen.notice.value).toBe('“Home” is back.')
    expect(screen.error.value).toBe('')
    expect(screen.items.value).toEqual([about])
    expect(screen.restoring.value).toBeNull()

    apiMock.mockResolvedValueOnce({ page: { id: 'page_about', path: '/about-draft' }, moved: true })
    await screen.restore(about)
    expect(apiMock).toHaveBeenLastCalledWith('/pages/page_about/restore', { method: 'POST', body: {} })
    expect(screen.notice.value).toBe('“About us” is back as a draft at /about-draft, because its old address or parent was taken.')
    expect(screen.error.value).toBe('')
    expect(screen.items.value).toEqual([])
    expect(screen.restoring.value).toBeNull()
  })

  it('shows the server message when a restore fails, and a plain line for anything else', async () => {
    const screen = usePagesBin()
    screen.items.value = [home, about]
    screen.notice.value = '“Home” is back.'
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'That address is taken.'))
    await screen.restore(about)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/page_about/restore', { method: 'POST', body: {} })
    expect(screen.error.value).toBe('That address is taken.')
    expect(screen.notice.value).toBe('')
    expect(screen.items.value).toEqual([home, about])
    expect(screen.restoring.value).toBeNull()

    screen.notice.value = '“Home” is back.'
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.restore(home)
    expect(apiMock).toHaveBeenLastCalledWith('/pages/page_home/restore', { method: 'POST', body: {} })
    expect(screen.error.value).toBe('Could not restore that page.')
    expect(screen.notice.value).toBe('')
    expect(screen.items.value).toEqual([home, about])
    expect(screen.restoring.value).toBeNull()
  })
})
