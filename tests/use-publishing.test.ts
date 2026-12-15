import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { usePublishing, type AuditItem, type ReleaseItem } from '../app/composables/usePublishing'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const release: ReleaseItem = {
  id: 'rel_1',
  kind: 'publish',
  state: 'live',
  createdBy: 'user_1',
  reviewId: null,
  reason: null,
  error: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  finishedAt: null,
}

const auditItem: AuditItem = {
  id: 'aud_1',
  actorId: 'user_1',
  action: 'release.rollback',
  targetType: 'release',
  targetId: 'rel_1',
  at: '2026-01-01T00:00:00.000Z',
}

const confirmMessage = 'Roll the whole site back to this release? This is an emergency action and does not need a second person.'

afterEach(() => {
  vi.unstubAllGlobals()
  apiMock.mockReset()
})

describe('usePublishing', () => {
  it('loads releases and skips the audit log when the person cannot read it', async () => {
    apiMock.mockResolvedValueOnce({ items: [release] })
    const screen = usePublishing(() => false)
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/releases')
    expect(screen.releases.value).toEqual([release])
    expect(screen.audit.value).toEqual([])
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('loads the latest audit page when the person can read it', async () => {
    apiMock.mockResolvedValueOnce({ items: [release] }).mockResolvedValueOnce({ items: [auditItem] })
    const screen = usePublishing(() => true)
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/releases')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/audit?pageSize=20')
    expect(screen.audit.value).toEqual([auditItem])
  })

  it('shows the server message when history fails, and a plain line for anything else', async () => {
    apiMock.mockResolvedValueOnce({ items: [release] }).mockRejectedValueOnce(new ApiError(500, 'internal', 'Audit is down.'))
    const screen = usePublishing(() => true)
    await screen.load()
    expect(screen.releases.value).toEqual([release])
    expect(screen.audit.value).toEqual([])
    expect(screen.error.value).toBe('Audit is down.')
    expect(screen.loading.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load publishing history.')
    expect(screen.loading.value).toBe(false)
  })

  it('does not ask or post until a release and a reason of five characters are set', async () => {
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    const screen = usePublishing(() => false)
    await screen.rollback()
    screen.rollbackId.value = 'rel_9'
    screen.rollbackReason.value = 'nope'
    await screen.rollback()
    screen.rollbackReason.value = '  ab  '
    await screen.rollback()
    expect(confirm).not.toHaveBeenCalled()
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('does not post when the person cancels the rollback', async () => {
    vi.stubGlobal('confirm', () => false)
    const screen = usePublishing(() => false)
    screen.rollbackId.value = 'rel_9'
    screen.rollbackReason.value = 'keep this one'
    await screen.rollback()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.rolling.value).toBe(false)
    expect(screen.saved.value).toBe('')
  })

  it('posts the trimmed reason and reloads, including audit when that is allowed now', async () => {
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    let allowAudit = false
    const screen = usePublishing(() => allowAudit)
    screen.rollbackId.value = 'rel_9'
    screen.rollbackReason.value = '  bad deploy  '
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce({ items: [release] })
    await screen.rollback()
    expect(confirm).toHaveBeenCalledWith(confirmMessage)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/releases/rel_9/rollback', { method: 'POST', body: { reason: 'bad deploy' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/releases')
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(screen.saved.value).toBe('Rollback started. The site is being restored to that release.')
    expect(screen.rollbackReason.value).toBe('')
    expect(screen.rolling.value).toBe(false)
    expect(screen.releases.value).toEqual([release])

    allowAudit = true
    screen.rollbackId.value = 'rel_2'
    screen.rollbackReason.value = 'again now'
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce({ items: [] }).mockResolvedValueOnce({ items: [auditItem] })
    await screen.rollback()
    expect(apiMock).toHaveBeenNthCalledWith(3, '/releases/rel_2/rollback', { method: 'POST', body: { reason: 'again now' } })
    expect(apiMock).toHaveBeenNthCalledWith(4, '/releases')
    expect(apiMock).toHaveBeenNthCalledWith(5, '/audit?pageSize=20')
    expect(screen.audit.value).toEqual([auditItem])
  })

  it('shows the server message when a rollback fails, and a plain line for anything else', async () => {
    vi.stubGlobal('confirm', () => true)
    const screen = usePublishing(() => false)
    screen.rollbackId.value = 'rel_9'
    screen.rollbackReason.value = 'broken release'
    apiMock.mockRejectedValueOnce(new ApiError(409, 'invalid_state', 'A publish is already running.'))
    await screen.rollback()
    expect(screen.error.value).toBe('A publish is already running.')
    expect(screen.saved.value).toBe('')
    expect(screen.rollbackReason.value).toBe('broken release')
    expect(screen.rolling.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(1)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.rollback()
    expect(screen.error.value).toBe('Could not roll back.')
    expect(screen.saved.value).toBe('')
    expect(screen.rollbackReason.value).toBe('broken release')
  })
})
