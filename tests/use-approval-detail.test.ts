import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReviewState } from '#shared/workflow'
import { ApiError, api, waitForJob } from '../app/utils/api'
import type { PageOption, SitePartListItem } from '../app/utils/site-parts'
import type { ReviewDetail } from '../app/utils/reviews'
import type { MenuDoc } from '../shared/site-parts'
import { useApprovalDetail } from '../app/composables/useApprovalDetail'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn(), waitForJob: vi.fn() }
})

const apiMock = vi.mocked(api)
const waitForJobMock = vi.mocked(waitForJob)

function review(over: {
  id?: string
  state?: ReviewState
  jobId?: string | null
  hasLive?: boolean
  target?: ReviewDetail['target']
  comments?: ReviewDetail['comments']
} = {}): ReviewDetail {
  const target = over.target ?? { type: 'page', id: 'page_1', title: 'Home', path: '/', template: 'page', state: 'published' }
  return {
    review: {
      id: over.id ?? 'rev_1',
      targetType: target.type,
      targetId: target.id,
      versionId: 'ver_1',
      state: over.state ?? 'published',
      note: 'Ready for the winter campaign.',
      changeSummary: 'Changed the title',
      submittedBy: 'user_1',
      decidedBy: null,
      decidedAt: null,
      decisionComment: null,
      overrideReason: null,
      jobId: over.jobId === undefined ? null : over.jobId,
      createdAt: '2026-01-02T03:04:05.000Z',
    },
    target,
    doc: { schemaVersion: 1 } as ReviewDetail['doc'],
    hasLive: over.hasLive ?? false,
    checks: { blocking: [], warnings: [] },
    draftChangedSinceSubmit: false,
    submittedByName: 'Ada',
    decidedByName: null,
    comments: over.comments ?? [],
  }
}

function part(id: string, kind: SitePartListItem['kind'], key: string, label: string): SitePartListItem {
  return { id, kind, key, label, state: 'published', isLive: true, hasUnpublishedChanges: false, updatedAt: '2026-01-01T00:00:00.000Z' }
}

const home: PageOption = { id: 'page_1', title: 'Home', path: '/', state: 'published' }
const about: PageOption = { id: 'page_2', title: 'About', path: '/about', state: 'draft' }
const header = part('sp_header', 'header', 'header', 'Header')
const main = part('sp_main', 'menu', 'main', 'Main')
const banner = part('sp_banner', 'banner', 'banner', 'Banner')
const footer = part('sp_footer', 'footer', 'footer', 'Footer')
const legal = part('sp_legal', 'menu', 'legal', 'Legal')
const mainDoc = { schemaVersion: 1, items: [{ id: 'main' }] } as MenuDoc
const legalDoc = { schemaVersion: 1, items: [{ id: 'legal' }] } as MenuDoc
const headerPart = { type: 'site_part', id: 'sp_header', title: 'Header', kind: 'header', state: 'published' } as const

afterEach(() => {
  apiMock.mockReset()
  waitForJobMock.mockReset()
})

describe('useApprovalDetail', () => {
  it('opens the review, shows changes only when a live version exists, and ignores a job that is not publishing', async () => {
    let id = 'rev_1'
    const screen = useApprovalDetail(() => id)
    expect(screen.loading.value).toBe(true)
    expect(screen.detail.value).toBeNull()
    expect(screen.loadError.value).toBe('')
    expect(screen.actionError.value).toBe('')
    expect(screen.mode.value).toBe('preview')
    expect(screen.comment.value).toBe('')
    expect(screen.sending.value).toBe(false)
    expect(screen.job.value).toBeNull()
    expect(screen.pages.value).toEqual([])
    expect(screen.menuDocs.value).toEqual({})

    const pending = review({ state: 'pending', jobId: 'job_x' })
    apiMock.mockResolvedValueOnce(pending)
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/reviews/rev_1')
    expect(screen.detail.value).toEqual(pending)
    expect(screen.mode.value).toBe('preview')
    expect(screen.loading.value).toBe(false)
    expect(screen.loadError.value).toBe('')
    expect(screen.job.value).toBeNull()

    for (const state of ['sent_back', 'withdrawn'] as const) {
      apiMock.mockResolvedValueOnce(review({ state, jobId: 'job_x', hasLive: true }))
      await screen.load()
      expect(apiMock).toHaveBeenLastCalledWith('/reviews/rev_1')
      expect(screen.mode.value).toBe('changes')
      expect(screen.job.value).toBeNull()
    }
    expect(apiMock).toHaveBeenCalledTimes(3)

    id = 'rev_2'
    const again = review({ id: 'rev_2', hasLive: false })
    apiMock.mockResolvedValueOnce(again)
    await screen.load()
    expect(apiMock).toHaveBeenLastCalledWith('/reviews/rev_2')
    expect(screen.detail.value).toEqual(again)
    expect(screen.mode.value).toBe('preview')
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(4)
  })

  it('keeps the open record until the next one arrives, and clears an earlier error while it waits', async () => {
    let resolveReview: (value: ReviewDetail) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveReview = resolve }))
    const screen = useApprovalDetail(() => 'rev_1')
    const earlier = review({ id: 'rev_0', hasLive: true })
    screen.loading.value = false
    screen.loadError.value = 'Earlier problem.'
    screen.actionError.value = 'Leave this.'
    screen.detail.value = earlier
    screen.mode.value = 'changes'
    screen.pages.value = [home]
    screen.menuDocs.value = { main: mainDoc }

    const pending = screen.load()
    expect(screen.loading.value).toBe(true)
    expect(screen.loadError.value).toBe('')
    expect(screen.actionError.value).toBe('Leave this.')
    expect(screen.detail.value).toEqual(earlier)
    expect(screen.mode.value).toBe('changes')
    expect(screen.pages.value).toEqual([home])
    expect(screen.menuDocs.value).toEqual({ main: mainDoc })
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/reviews/rev_1')

    const next = review({ hasLive: false })
    resolveReview(next)
    await pending
    expect(screen.detail.value).toEqual(next)
    expect(screen.mode.value).toBe('preview')
    expect(screen.loading.value).toBe(false)
    expect(screen.loadError.value).toBe('')
    expect(screen.actionError.value).toBe('Leave this.')
    expect(screen.pages.value).toEqual([home])
    expect(screen.menuDocs.value).toEqual({ main: mainDoc })
    expect(apiMock).toHaveBeenCalledTimes(1)
  })

  it('shows the server message when the review fails, and a plain line for anything else', async () => {
    const screen = useApprovalDetail(() => 'rev_1')
    const earlier = review({ id: 'rev_0', hasLive: true })
    screen.detail.value = earlier
    screen.mode.value = 'changes'
    screen.pages.value = [home]
    screen.loading.value = false
    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That publish record is gone.'))
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/reviews/rev_1')
    expect(screen.loadError.value).toBe('That publish record is gone.')
    expect(screen.detail.value).toEqual(earlier)
    expect(screen.mode.value).toBe('changes')
    expect(screen.pages.value).toEqual([home])
    expect(screen.loading.value).toBe(false)

    const opened = review()
    apiMock.mockResolvedValueOnce(opened)
    await screen.load()
    expect(screen.detail.value).toEqual(opened)
    expect(screen.loadError.value).toBe('')
    expect(screen.mode.value).toBe('preview')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.loadError.value).toBe('Could not open this review.')
    expect(screen.detail.value).toEqual(opened)
    expect(screen.mode.value).toBe('preview')
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(3)
  })

  it('loads pages and menu documents for a site part, and skips parts that are not menus', async () => {
    const screen = useApprovalDetail(() => 'rev_1')
    const opened = review({ hasLive: true, target: headerPart, state: 'pending' })
    screen.pages.value = [home]
    screen.menuDocs.value = { old: mainDoc }
    apiMock
      .mockResolvedValueOnce(opened)
      .mockResolvedValueOnce({ items: [home, about] })
      .mockResolvedValueOnce({ items: [header, main, banner, footer, legal] })
      .mockResolvedValueOnce({ doc: mainDoc })
      .mockResolvedValueOnce({ doc: legalDoc })
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/reviews/rev_1')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/pages?page=1&pageSize=100')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/site-parts')
    expect(apiMock).toHaveBeenNthCalledWith(4, '/site-parts/sp_main')
    expect(apiMock).toHaveBeenNthCalledWith(5, '/site-parts/sp_legal')
    expect(apiMock).toHaveBeenCalledTimes(5)
    expect(screen.detail.value).toEqual(opened)
    expect(screen.pages.value).toEqual([home, about])
    expect(screen.menuDocs.value).toEqual({ main: mainDoc, legal: legalDoc })
    expect(screen.mode.value).toBe('changes')
    expect(screen.loading.value).toBe(false)
    expect(screen.loadError.value).toBe('')
    expect(screen.job.value).toBeNull()

    const bare = review({ hasLive: false, target: headerPart, state: 'pending' })
    apiMock.mockResolvedValueOnce(bare).mockResolvedValueOnce({ items: [] }).mockResolvedValueOnce({ items: [header, footer, banner] })
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(8)
    expect(screen.detail.value).toEqual(bare)
    expect(screen.pages.value).toEqual([])
    expect(screen.menuDocs.value).toEqual({})
    expect(screen.mode.value).toBe('preview')
    expect(screen.loading.value).toBe(false)

    const pageReview = review({ hasLive: false })
    apiMock.mockResolvedValueOnce(pageReview)
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(9)
    expect(apiMock).toHaveBeenLastCalledWith('/reviews/rev_1')
    expect(screen.detail.value).toEqual(pageReview)
    expect(screen.pages.value).toEqual([])
    expect(screen.menuDocs.value).toEqual({})
  })

  it('stays loading until the menus arrive', async () => {
    let resolveMenu: (value: { doc: MenuDoc }) => void = () => {}
    const screen = useApprovalDetail(() => 'rev_1')
    const opened = review({ target: headerPart, state: 'pending', hasLive: true })
    apiMock
      .mockResolvedValueOnce(opened)
      .mockResolvedValueOnce({ items: [about] })
      .mockResolvedValueOnce({ items: [main] })
      .mockReturnValueOnce(new Promise((resolve) => { resolveMenu = resolve }))
    const pending = screen.load()
    await vi.waitFor(() => expect(apiMock).toHaveBeenCalledTimes(4))
    expect(screen.loading.value).toBe(true)
    expect(screen.detail.value).toEqual(opened)
    expect(screen.pages.value).toEqual([about])
    expect(screen.menuDocs.value).toEqual({})
    resolveMenu({ doc: mainDoc })
    await pending
    expect(screen.loading.value).toBe(false)
    expect(screen.menuDocs.value).toEqual({ main: mainDoc })
    expect(screen.loadError.value).toBe('')
  })

  it('shows the server message when a site part cannot be opened, and a plain line for anything else', async () => {
    const screen = useApprovalDetail(() => 'rev_1')
    const opened = review({ target: headerPart, state: 'pending', hasLive: true })
    screen.pages.value = [home]
    screen.menuDocs.value = { old: mainDoc }
    apiMock
      .mockResolvedValueOnce(opened)
      .mockResolvedValueOnce({ items: [about] })
      .mockRejectedValueOnce(new ApiError(500, 'internal', 'Menus are down.'))
    await screen.load()
    expect(screen.loadError.value).toBe('Menus are down.')
    expect(screen.detail.value).toEqual(opened)
    expect(screen.mode.value).toBe('changes')
    expect(screen.pages.value).toEqual([home])
    expect(screen.menuDocs.value).toEqual({ old: mainDoc })
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/pages?page=1&pageSize=100')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/site-parts')

    apiMock
      .mockResolvedValueOnce(opened)
      .mockResolvedValueOnce({ items: [about] })
      .mockResolvedValueOnce({ items: [main, legal] })
      .mockRejectedValueOnce(new ApiError(404, 'not_found', 'That menu is gone.'))
      .mockResolvedValueOnce({ doc: legalDoc })
    await screen.load()
    expect(screen.loadError.value).toBe('That menu is gone.')
    expect(screen.pages.value).toEqual([about])
    expect(screen.menuDocs.value).toEqual({ old: mainDoc })
    expect(screen.detail.value).toEqual(opened)
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenNthCalledWith(7, '/site-parts/sp_main')
    expect(apiMock).toHaveBeenNthCalledWith(8, '/site-parts/sp_legal')

    apiMock
      .mockResolvedValueOnce(opened)
      .mockResolvedValueOnce({ items: [home] })
      .mockResolvedValueOnce({ items: [main] })
      .mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.loadError.value).toBe('Could not open this review.')
    expect(screen.pages.value).toEqual([home])
    expect(screen.menuDocs.value).toEqual({ old: mainDoc })
    expect(screen.detail.value).toEqual(opened)
    expect(screen.loading.value).toBe(false)
  })

  it('follows a publish job for a record that is publishing, live, or failed, then refreshes without covering the screen', async () => {
    const screen = useApprovalDetail(() => 'rev_1')
    screen.loading.value = false
    for (const state of ['approved', 'published', 'failed'] as const) {
      const opened = review({ state, jobId: 'job_9', hasLive: state !== 'approved' })
      const refreshed = review({ state: 'published', jobId: 'job_9', hasLive: true })
      apiMock.mockResolvedValueOnce(opened).mockResolvedValueOnce(refreshed)
      waitForJobMock.mockResolvedValueOnce({ state: 'done', lastError: null })
      screen.job.value = null
      await screen.load()
      await vi.waitFor(() => expect(screen.detail.value).toEqual(refreshed))
      expect(screen.job.value).toEqual({ state: 'done', lastError: null })
      expect(screen.loading.value).toBe(false)
      expect(screen.loadError.value).toBe('')
      expect(screen.mode.value).toBe(state === 'approved' ? 'preview' : 'changes')
      expect(apiMock).toHaveBeenCalledWith('/reviews/rev_1')
      expect(waitForJobMock).toHaveBeenLastCalledWith('job_9', 60_000)
    }
    expect(apiMock).toHaveBeenCalledTimes(6)
    expect(waitForJobMock).toHaveBeenCalledTimes(3)
  })

  it('shows a failed job and keeps the record if the refresh after it fails', async () => {
    const screen = useApprovalDetail(() => 'rev_1')
    const opened = review({ state: 'approved', jobId: 'job_1', hasLive: false })
    const refreshed = review({ state: 'published', jobId: 'job_1', hasLive: true })
    apiMock.mockResolvedValueOnce(opened).mockResolvedValueOnce(refreshed)
    waitForJobMock.mockResolvedValueOnce({ state: 'failed', lastError: 'Disk full.' })
    await screen.load()
    await vi.waitFor(() => expect(screen.detail.value).toEqual(refreshed))
    expect(screen.job.value).toEqual({ state: 'failed', lastError: 'Disk full.' })
    expect(screen.loadError.value).toBe('')

    apiMock.mockResolvedValueOnce(opened).mockRejectedValueOnce(new Error('offline'))
    waitForJobMock.mockResolvedValueOnce({ state: 'done', lastError: null })
    screen.job.value = null
    await screen.load()
    await vi.waitFor(() => expect(screen.job.value).toEqual({ state: 'done', lastError: null }))
    expect(screen.detail.value).toEqual(opened)
    expect(screen.loadError.value).toBe('')
    expect(screen.actionError.value).toBe('')
    expect(screen.loading.value).toBe(false)
  })

  it('shows the server message when the job request fails, and the wait line when it never finishes', async () => {
    const screen = useApprovalDetail(() => 'rev_1')
    const opened = review({ state: 'published', jobId: 'job_1', hasLive: true })
    apiMock.mockResolvedValue(opened)

    waitForJobMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'The publisher stopped.'))
    await screen.load()
    await vi.waitFor(() => expect(screen.job.value).toEqual({ state: 'failed', lastError: 'The publisher stopped.' }))
    expect(screen.detail.value).toEqual(opened)
    expect(screen.loading.value).toBe(false)
    expect(screen.loadError.value).toBe('')

    waitForJobMock.mockRejectedValueOnce(new Error('offline'))
    screen.job.value = null
    await screen.load()
    await vi.waitFor(() => expect(screen.job.value).toEqual({ state: 'failed', lastError: 'Publishing is taking longer than expected.' }))
    expect(screen.detail.value).toEqual(opened)

    waitForJobMock.mockRejectedValueOnce(new ApiError(408, 'timeout', 'Making web-friendly sizes is taking longer than expected. Refresh in a moment.'))
    screen.job.value = null
    await screen.load()
    await vi.waitFor(() => expect(screen.job.value).toEqual({ state: 'failed', lastError: 'Making web-friendly sizes is taking longer than expected. Refresh in a moment.' }))
    expect(screen.loadError.value).toBe('')
  })

  it('does not comment until there is text and an open review', async () => {
    const screen = useApprovalDetail(() => 'rev_1')
    screen.actionError.value = 'keep'
    screen.comment.value = '   '
    screen.detail.value = review()
    await screen.addComment()
    screen.comment.value = ''
    await screen.addComment()
    screen.detail.value = null
    screen.comment.value = 'Hello'
    await screen.addComment()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.actionError.value).toBe('keep')
    expect(screen.sending.value).toBe(false)
    expect(screen.comment.value).toBe('Hello')
    expect(screen.loading.value).toBe(true)
  })

  it('posts the trimmed comment and refreshes the record', async () => {
    const screen = useApprovalDetail(() => 'route_1')
    const opened = review({ id: 'rev_9' })
    const refreshed = review({
      id: 'rev_9',
      comments: [{ id: 'com_1', blockId: null, authorId: 'user_1', authorName: 'Ada', body: 'Ship it.', createdAt: '2026-01-02T03:04:05.000Z' }],
    })
    screen.detail.value = opened
    screen.loading.value = false
    screen.comment.value = '  Ship it.  '
    screen.actionError.value = 'old'
    let resolvePost: (value: unknown) => void = () => {}
    apiMock.mockImplementation((path: string) => {
      if (path === '/reviews/rev_9/comments') return new Promise((resolve) => { resolvePost = resolve })
      if (path === '/reviews/route_1') return Promise.resolve(refreshed)
      return Promise.reject(new Error(String(path)))
    })
    const pending = screen.addComment()
    expect(screen.sending.value).toBe(true)
    expect(screen.actionError.value).toBe('')
    expect(screen.comment.value).toBe('  Ship it.  ')
    expect(screen.detail.value).toEqual(opened)
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/reviews/rev_9/comments', { method: 'POST', body: { body: 'Ship it.' } })
    resolvePost({})
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(2, '/reviews/route_1')
    expect(screen.comment.value).toBe('')
    expect(screen.sending.value).toBe(false)
    expect(screen.actionError.value).toBe('')
    expect(screen.detail.value).toEqual(refreshed)
    expect(screen.loading.value).toBe(false)
    expect(screen.loadError.value).toBe('')
  })

  it('shows the server message when a comment fails, and a plain line for anything else', async () => {
    const screen = useApprovalDetail(() => 'route_1')
    const opened = review({ id: 'rev_9', hasLive: true })
    screen.detail.value = opened
    screen.loading.value = false
    screen.mode.value = 'changes'
    screen.comment.value = 'Ship it.'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'Say a bit more.'))
    await screen.addComment()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/reviews/rev_9/comments', { method: 'POST', body: { body: 'Ship it.' } })
    expect(screen.actionError.value).toBe('Say a bit more.')
    expect(screen.comment.value).toBe('Ship it.')
    expect(screen.detail.value).toEqual(opened)
    expect(screen.sending.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.mode.value).toBe('changes')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.addComment()
    expect(screen.actionError.value).toBe('Could not add that comment.')
    expect(screen.comment.value).toBe('Ship it.')
    expect(screen.detail.value).toEqual(opened)
    expect(screen.sending.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)

    apiMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('offline'))
    await screen.addComment()
    expect(apiMock).toHaveBeenNthCalledWith(3, '/reviews/rev_9/comments', { method: 'POST', body: { body: 'Ship it.' } })
    expect(apiMock).toHaveBeenNthCalledWith(4, '/reviews/route_1')
    expect(screen.comment.value).toBe('')
    expect(screen.actionError.value).toBe('')
    expect(screen.detail.value).toEqual(opened)
    expect(screen.sending.value).toBe(false)
    expect(screen.loadError.value).toBe('')
    expect(screen.loading.value).toBe(false)
  })
})
