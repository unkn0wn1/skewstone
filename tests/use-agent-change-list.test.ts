import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import type { AgentChangeItem } from '../app/utils/agents'
import { useAgentChangeList } from '../app/composables/useAgentChange'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function change(over: Partial<AgentChangeItem> = {}): AgentChangeItem {
  return {
    id: 'chg_1',
    title: 'Rewrite the home page',
    status: 'published',
    reason: 'The owner asked for a shorter intro.',
    tokenId: 'tok_1',
    tokenName: 'Claude at 3am',
    createdAt: '2026-01-01T00:00:00.000Z',
    publishedAt: '2026-01-02T00:00:00.000Z',
    undoOf: null,
    undoable: true,
    targets: [{ type: 'page', id: 'page_home', label: 'Home', path: '/' }],
    ...over,
  }
}

const newest = change()
const older = change({
  id: 'chg_2',
  title: 'Add a contact page',
  status: 'open',
  reason: 'The owner asked for a way to get in touch.',
  publishedAt: null,
  undoable: false,
  targets: [],
})

afterEach(() => {
  apiMock.mockReset()
})

describe('useAgentChangeList', () => {
  it('loads the newest changes and stores the rows', async () => {
    const onError = vi.fn()
    const screen = useAgentChangeList(onError)
    expect(screen.loading.value).toBe(true)
    expect(screen.changes.value).toEqual([])

    let resolveLoad: (value: { changes: AgentChangeItem[] }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const pending = screen.load()
    expect(screen.loading.value).toBe(true)
    expect(screen.changes.value).toEqual([])
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/changes?limit=50')

    resolveLoad({ changes: [newest] })
    await pending
    expect(screen.changes.value).toEqual([newest])
    expect(screen.loading.value).toBe(false)
    expect(onError).not.toHaveBeenCalled()
  })

  it('replaces the rows when a later load arrives', async () => {
    const onError = vi.fn()
    const screen = useAgentChangeList(onError)
    screen.changes.value = [newest]
    let resolveLoad: (value: { changes: AgentChangeItem[] }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))

    const pending = screen.load()

    expect(screen.loading.value).toBe(true)
    expect(screen.changes.value).toEqual([newest])
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/changes?limit=50')
    resolveLoad({ changes: [older] })
    await pending
    expect(screen.changes.value).toEqual([older])
    expect(screen.loading.value).toBe(false)
    expect(onError).not.toHaveBeenCalled()
  })

  it('reports the server message when loading fails, and a plain line for anything else', async () => {
    const onError = vi.fn()
    const screen = useAgentChangeList(onError)
    screen.changes.value = [newest]

    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'The change list is down.'))
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/changes?limit=50')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('The change list is down.')
    expect(screen.changes.value).toEqual([newest])
    expect(screen.loading.value).toBe(false)

    apiMock.mockResolvedValueOnce({ changes: [older] })
    await screen.load()
    expect(screen.changes.value).toEqual([older])
    expect(screen.loading.value).toBe(false)
    expect(onError).toHaveBeenCalledTimes(1)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(onError).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenLastCalledWith('Could not load changes.')
    expect(screen.changes.value).toEqual([older])
    expect(screen.loading.value).toBe(false)
  })

  it('publishes the selected open changes together', async () => {
    const onError = vi.fn()
    const onMessage = vi.fn()
    const screen = useAgentChangeList(onError, onMessage)
    screen.changes.value = [older]
    screen.toggle(older.id, true)
    apiMock.mockResolvedValueOnce({ message: 'Publishing now', status: 'publishing', change_ids: [older.id] })
    apiMock.mockResolvedValueOnce({ changes: [{ ...older, status: 'publishing', publishMessage: 'Publishing now' }] })

    await screen.publishSelected()

    expect(apiMock).toHaveBeenNthCalledWith(1, '/agent/changes/publish', { method: 'POST', body: { change_ids: [older.id] } })
    expect(onMessage).toHaveBeenCalledWith('Publishing now')
    expect(screen.selected.value).toEqual([])
    expect(onError).not.toHaveBeenCalled()
  })
})
