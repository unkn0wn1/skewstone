import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import type { ReviewListItem } from '../app/utils/reviews'
import { useApprovalsList } from '../app/composables/useApprovalsList'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function review(id: string, state: ReviewListItem['state'], title = 'Home'): ReviewListItem {
  return {
    id,
    targetType: 'page',
    targetId: `target_${id}`,
    versionId: `ver_${id}`,
    state,
    note: null,
    changeSummary: null,
    submittedBy: 'user_1',
    submittedByName: 'Ada',
    decidedBy: null,
    decidedByName: null,
    decidedAt: null,
    jobId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    title,
  }
}

const published = review('rev_live', 'published', 'Home')
const failed = review('rev_bad', 'failed', 'About')
const pending = review('rev_wait', 'pending', 'Contact')

afterEach(() => {
  apiMock.mockReset()
})

describe('useApprovalsList', () => {
  it('loads the review list', async () => {
    apiMock.mockResolvedValueOnce({ items: [published, failed] })
    const screen = useApprovalsList()
    expect(screen.loading.value).toBe(true)
    expect(screen.items.value).toEqual([])
    expect(screen.shown.value).toEqual([])
    expect(screen.error.value).toBe('')
    expect(screen.filter.value).toBe('all')

    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/reviews')
    expect(screen.items.value).toEqual([published, failed])
    expect(screen.shown.value).toEqual([published, failed])
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('stays loading until the list returns, and clears an earlier error while it waits', async () => {
    let resolveList: (value: { items: ReviewListItem[] }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))
    const screen = useApprovalsList()
    screen.error.value = 'Earlier problem.'
    screen.items.value = [published]

    const pendingLoad = screen.load()

    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.items.value).toEqual([published])
    resolveList({ items: [published, failed] })
    await pendingLoad
    expect(screen.loading.value).toBe(false)
    expect(screen.items.value).toEqual([published, failed])
    expect(screen.shown.value).toEqual([published, failed])
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))
    const screen = useApprovalsList()
    await screen.load()
    expect(screen.error.value).toBe('Sign in again.')
    expect(screen.items.value).toEqual([])
    expect(screen.shown.value).toEqual([])
    expect(screen.loading.value).toBe(false)

    apiMock.mockResolvedValueOnce({ items: [published] })
    await screen.load()
    expect(screen.items.value).toEqual([published])
    expect(screen.error.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load reviews.')
    expect(screen.items.value).toEqual([published])
    expect(screen.shown.value).toEqual([published])
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/reviews')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/reviews')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/reviews')
  })

  it('shows the rows for the selected state from the list already loaded', async () => {
    apiMock.mockResolvedValueOnce({ items: [published, failed, pending] })
    const screen = useApprovalsList()
    await screen.load()

    screen.filter.value = 'published'
    expect(screen.shown.value).toEqual([published])
    screen.filter.value = 'failed'
    expect(screen.shown.value).toEqual([failed])
    screen.filter.value = 'all'
    expect(screen.shown.value).toEqual([published, failed, pending])
    expect(screen.items.value).toEqual([published, failed, pending])
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/reviews')
  })
})
