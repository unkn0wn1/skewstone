import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, waitForJob } from '../app/utils/api'
import { usePageActions } from '../app/composables/usePageActions'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn(), waitForJob: vi.fn() }
})

const apiMock = vi.mocked(api)
const waitForJobMock = vi.mocked(waitForJob)

function screenOf(pageId = () => 'pg_1') {
  const onChanged = vi.fn()
  const open = vi.fn(() => Promise.resolve())
  return { onChanged, open, screen: usePageActions(pageId, onChanged, open) }
}

afterEach(() => {
  apiMock.mockReset()
  waitForJobMock.mockReset()
})

describe('usePageActions', () => {
  it('starts idle', () => {
    const { screen } = screenOf()
    expect(screen.confirming.value).toBeNull()
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('posts unpublish, waits for the job, then reports the change', async () => {
    let resolvePost: (value: { jobId: string }) => void = () => {}
    let resolveJob: (value: { state: string; lastError: string | null }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePost = resolve }))
    waitForJobMock.mockReturnValueOnce(new Promise((resolve) => { resolveJob = resolve }))
    const { screen, onChanged, open } = screenOf()
    screen.confirming.value = 'offline'
    screen.error.value = 'Earlier problem.'

    const pending = screen.takeOffline()
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.confirming.value).toBe('offline')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/pg_1/unpublish', { method: 'POST', body: {} })
    expect(waitForJobMock).not.toHaveBeenCalled()
    expect(onChanged).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()

    resolvePost({ jobId: 'job_1' })
    await Promise.resolve()
    await Promise.resolve()
    expect(screen.busy.value).toBe(true)
    expect(screen.confirming.value).toBe('offline')
    expect(waitForJobMock).toHaveBeenCalledTimes(1)
    expect(waitForJobMock).toHaveBeenCalledWith('job_1', 60_000)
    expect(onChanged).not.toHaveBeenCalled()

    resolveJob({ state: 'done', lastError: null })
    await pending
    expect(screen.confirming.value).toBeNull()
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(onChanged).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
  })

  it('reads the page id when the action runs', async () => {
    let id = 'pg_1'
    apiMock.mockResolvedValueOnce({ jobId: 'job_2' })
    waitForJobMock.mockResolvedValueOnce({ state: 'done', lastError: 'stale' })
    const { screen } = screenOf(() => id)
    id = 'pg_2'
    await screen.takeOffline()
    expect(apiMock).toHaveBeenCalledWith('/pages/pg_2/unpublish', { method: 'POST', body: {} })
    expect(waitForJobMock).toHaveBeenCalledWith('job_2', 60_000)

    apiMock.mockResolvedValueOnce({})
    id = 'pg_3'
    await screen.deletePage()
    expect(apiMock).toHaveBeenLastCalledWith('/pages/pg_3', { method: 'DELETE' })
  })

  it('shows the job message when taking offline fails, and the plain line when the job gives none', async () => {
    apiMock.mockResolvedValueOnce({ jobId: 'job_bad' })
    waitForJobMock.mockResolvedValueOnce({ state: 'failed', lastError: 'Disk full.' })
    const { screen, onChanged, open } = screenOf()
    screen.confirming.value = 'offline'
    await screen.takeOffline()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/pg_1/unpublish', { method: 'POST', body: {} })
    expect(waitForJobMock).toHaveBeenCalledWith('job_bad', 60_000)
    expect(screen.error.value).toBe('Disk full.')
    expect(screen.confirming.value).toBeNull()
    expect(screen.busy.value).toBe(false)
    expect(onChanged).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()

    apiMock.mockResolvedValueOnce({ jobId: 'job_empty' })
    waitForJobMock.mockResolvedValueOnce({ state: 'failed', lastError: null })
    screen.confirming.value = 'offline'
    await screen.takeOffline()
    expect(screen.error.value).toBe('The page could not be taken offline.')
    expect(screen.confirming.value).toBeNull()
    expect(screen.busy.value).toBe(false)
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('shows the server message when unpublish fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'You cannot take this page offline.'))
    const { screen, onChanged, open } = screenOf()
    screen.confirming.value = 'offline'
    screen.error.value = 'old'
    await screen.takeOffline()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/pg_1/unpublish', { method: 'POST', body: {} })
    expect(waitForJobMock).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('You cannot take this page offline.')
    expect(screen.confirming.value).toBeNull()
    expect(screen.busy.value).toBe(false)
    expect(onChanged).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new Error('offline'))
    screen.confirming.value = 'offline'
    await screen.takeOffline()
    expect(screen.error.value).toBe('The page could not be taken offline.')
    expect(screen.confirming.value).toBeNull()
    expect(screen.busy.value).toBe(false)
    expect(waitForJobMock).not.toHaveBeenCalled()
    expect(onChanged).not.toHaveBeenCalled()

    apiMock.mockResolvedValueOnce({ jobId: 'job_9' })
    waitForJobMock.mockRejectedValueOnce(new ApiError(408, 'timeout', 'Making web-friendly sizes is taking longer than expected. Refresh in a moment.'))
    screen.confirming.value = 'offline'
    await screen.takeOffline()
    expect(waitForJobMock).toHaveBeenCalledWith('job_9', 60_000)
    expect(screen.error.value).toBe('Making web-friendly sizes is taking longer than expected. Refresh in a moment.')
    expect(screen.confirming.value).toBeNull()
    expect(onChanged).not.toHaveBeenCalled()

    apiMock.mockResolvedValueOnce({ jobId: 'job_10' })
    waitForJobMock.mockRejectedValueOnce(new Error('offline'))
    screen.confirming.value = 'offline'
    await screen.takeOffline()
    expect(screen.error.value).toBe('The page could not be taken offline.')
    expect(screen.confirming.value).toBeNull()
    expect(screen.busy.value).toBe(false)
    expect(onChanged).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
  })

  it('deletes the page and opens the pages list', async () => {
    let resolveDelete: (value: unknown) => void = () => {}
    let resolveOpen: () => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveDelete = resolve }))
    const { screen, onChanged, open } = screenOf()
    open.mockReturnValueOnce(new Promise((resolve) => { resolveOpen = resolve }))
    screen.confirming.value = 'delete'
    screen.error.value = 'Earlier problem.'

    const pending = screen.deletePage()
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.confirming.value).toBe('delete')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/pg_1', { method: 'DELETE' })
    expect(open).not.toHaveBeenCalled()
    expect(onChanged).not.toHaveBeenCalled()
    expect(waitForJobMock).not.toHaveBeenCalled()

    resolveDelete({})
    await Promise.resolve()
    await Promise.resolve()
    expect(screen.confirming.value).toBeNull()
    expect(screen.busy.value).toBe(true)
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith('/pages')
    expect(onChanged).not.toHaveBeenCalled()

    resolveOpen()
    await pending
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.confirming.value).toBeNull()
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('shows the server message when a delete fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'This page still has pages inside it.'))
    const { screen, onChanged, open } = screenOf()
    screen.confirming.value = 'delete'
    screen.error.value = 'old'
    await screen.deletePage()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/pg_1', { method: 'DELETE' })
    expect(screen.error.value).toBe('This page still has pages inside it.')
    expect(screen.confirming.value).toBeNull()
    expect(screen.busy.value).toBe(false)
    expect(open).not.toHaveBeenCalled()
    expect(onChanged).not.toHaveBeenCalled()
    expect(waitForJobMock).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new Error('offline'))
    screen.confirming.value = 'delete'
    await screen.deletePage()
    expect(screen.error.value).toBe('The page could not be deleted.')
    expect(screen.confirming.value).toBeNull()
    expect(screen.busy.value).toBe(false)
    expect(open).not.toHaveBeenCalled()

    apiMock.mockResolvedValueOnce({})
    open.mockRejectedValueOnce(new Error('navigation failed'))
    screen.confirming.value = 'delete'
    await screen.deletePage()
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith('/pages')
    expect(screen.error.value).toBe('The page could not be deleted.')
    expect(screen.confirming.value).toBeNull()
    expect(screen.busy.value).toBe(false)
    expect(onChanged).not.toHaveBeenCalled()
  })
})
