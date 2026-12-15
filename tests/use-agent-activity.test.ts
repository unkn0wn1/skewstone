import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import type { AgentAuditItem } from '../app/utils/agents'
import { useAgentActivity } from '../app/composables/useAgentActivity'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function entry(over: Partial<AgentAuditItem> = {}): AgentAuditItem {
  return {
    id: 'aud_1',
    at: '2026-01-01T00:00:00.000Z',
    actorType: 'token',
    actorId: 'tok_1',
    action: 'agent.call',
    targetType: 'page',
    targetId: 'page_1',
    details: { title: 'Home' },
    tokenName: 'Claude at 3am',
    ...over,
  }
}

const newest = entry()
const older = entry({ id: 'aud_2', action: 'agent.token.auto_paused', details: { message: 'Too many calls.' }, tokenName: null })

afterEach(() => {
  apiMock.mockReset()
})

describe('useAgentActivity', () => {
  it('loads the newest page and stores the rows and the total', async () => {
    const onError = vi.fn()
    const screen = useAgentActivity(onError)
    expect(screen.loading.value).toBe(true)
    expect(screen.items.value).toEqual([])
    expect(screen.total.value).toBe(0)
    expect(screen.page.value).toBe(1)
    expect(screen.PAGE_SIZE).toBe(25)

    let resolveLoad: (value: { items: AgentAuditItem[]; total: number }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const pending = screen.load()
    expect(screen.loading.value).toBe(true)
    expect(screen.items.value).toEqual([])
    expect(screen.total.value).toBe(0)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/audit?page=1&pageSize=25')

    resolveLoad({ items: [newest], total: 40 })
    await pending
    expect(screen.items.value).toEqual([newest])
    expect(screen.total.value).toBe(40)
    expect(screen.page.value).toBe(1)
    expect(screen.loading.value).toBe(false)
    expect(onError).not.toHaveBeenCalled()
  })

  it('requests the page that go() selects, and replaces the rows when it arrives', async () => {
    const onError = vi.fn()
    const screen = useAgentActivity(onError)
    screen.items.value = [newest]
    screen.total.value = 40
    let resolveLoad: (value: { items: AgentAuditItem[]; total: number }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))

    screen.go(2)

    expect(screen.page.value).toBe(2)
    expect(screen.loading.value).toBe(true)
    expect(screen.items.value).toEqual([newest])
    expect(screen.total.value).toBe(40)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/audit?page=2&pageSize=25')
    resolveLoad({ items: [older], total: 40 })
    await vi.waitFor(() => {
      expect(screen.loading.value).toBe(false)
    })
    expect(screen.items.value).toEqual([older])
    expect(screen.total.value).toBe(40)
    expect(screen.page.value).toBe(2)
    expect(onError).not.toHaveBeenCalled()
  })

  it('reports the server message when loading fails, and a plain line for anything else', async () => {
    const onError = vi.fn()
    const screen = useAgentActivity(onError)
    screen.items.value = [newest]
    screen.total.value = 40
    screen.page.value = 2

    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'The activity log is down.'))
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/audit?page=2&pageSize=25')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('The activity log is down.')
    expect(screen.items.value).toEqual([newest])
    expect(screen.total.value).toBe(40)
    expect(screen.page.value).toBe(2)
    expect(screen.loading.value).toBe(false)

    apiMock.mockResolvedValueOnce({ items: [older], total: 41 })
    await screen.load()
    expect(screen.items.value).toEqual([older])
    expect(screen.total.value).toBe(41)
    expect(screen.loading.value).toBe(false)
    expect(onError).toHaveBeenCalledTimes(1)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(onError).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenLastCalledWith('Could not load the activity log.')
    expect(screen.items.value).toEqual([older])
    expect(screen.total.value).toBe(41)
    expect(screen.page.value).toBe(2)
    expect(screen.loading.value).toBe(false)
  })
})
