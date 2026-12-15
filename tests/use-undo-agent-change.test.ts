import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useUndoAgentChange } from '../app/composables/useAgentChange'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const live = 'Undone: "Rewrite the home page". The earlier version is going live now.'

afterEach(() => {
  apiMock.mockReset()
})

describe('useUndoAgentChange', () => {
  it('starts idle, with an empty reason', () => {
    const done = vi.fn()
    const screen = useUndoAgentChange(() => 'chg_1', () => 'Rewrite the home page', done)
    expect(screen.reason.value).toBe('')
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(done).not.toHaveBeenCalled()
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('posts the trimmed reason and says the earlier version is going live', async () => {
    const done = vi.fn()
    const screen = useUndoAgentChange(() => 'chg_1', () => 'Rewrite the home page', (message) => {
      expect(screen.busy.value).toBe(true)
      expect(screen.error.value).toBe('')
      done(message)
    })
    screen.reason.value = '  Wrong phone number  '
    screen.error.value = 'Earlier problem.'
    let resolveUndo: (value: { pagesTakenOffline?: string[] }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveUndo = resolve }))

    const pending = screen.undo()

    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.reason.value).toBe('  Wrong phone number  ')
    expect(done).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/changes/chg_1/undo', { method: 'POST', body: { reason: 'Wrong phone number' } })

    resolveUndo({})
    await pending
    expect(done).toHaveBeenCalledTimes(1)
    expect(done).toHaveBeenCalledWith(live)
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.reason.value).toBe('  Wrong phone number  ')

    apiMock.mockResolvedValueOnce({ pagesTakenOffline: [] })
    await screen.undo()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/changes/chg_1/undo', { method: 'POST', body: { reason: 'Wrong phone number' } })
    expect(done).toHaveBeenLastCalledWith(live)
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('names one new page taken offline, and counts several', async () => {
    const done = vi.fn()
    const screen = useUndoAgentChange(() => 'chg_9', () => 'Rewrite the home page', done)
    screen.reason.value = 'Wrong phone number'
    apiMock.mockResolvedValueOnce({ pagesTakenOffline: ['About us'] })
    await screen.undo()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/changes/chg_9/undo', { method: 'POST', body: { reason: 'Wrong phone number' } })
    expect(done).toHaveBeenCalledWith(`${live} The new page (About us) is being taken offline.`)
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.reason.value).toBe('Wrong phone number')

    screen.reason.value = '  put the menu back  '
    apiMock.mockResolvedValueOnce({ pagesTakenOffline: ['About us', 'Our team', 'Contact'] })
    await screen.undo()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/changes/chg_9/undo', { method: 'POST', body: { reason: 'put the menu back' } })
    expect(done).toHaveBeenLastCalledWith(`${live} The 3 new pages (About us, Our team, Contact) are being taken offline.`)
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.reason.value).toBe('  put the menu back  ')
  })

  it('reads the change and the title when the undo runs', async () => {
    let changeId = 'chg_1'
    let title = 'Rewrite the home page'
    const done = vi.fn()
    const screen = useUndoAgentChange(() => changeId, () => title, done)
    screen.reason.value = 'Bring the old copy back'
    changeId = 'chg_2'
    title = 'Fix the menu'
    apiMock.mockResolvedValueOnce({ pagesTakenOffline: ['Hours'] })
    await screen.undo()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/changes/chg_2/undo', { method: 'POST', body: { reason: 'Bring the old copy back' } })
    expect(done).toHaveBeenCalledWith('Undone: "Fix the menu". The earlier version is going live now. The new page (Hours) is being taken offline.')
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
  })

  it('shows the server message when an undo fails, and a plain line for anything else', async () => {
    const done = vi.fn()
    const screen = useUndoAgentChange(() => 'chg_1', () => 'Rewrite the home page', done)
    screen.reason.value = 'Wrong phone number'
    screen.error.value = 'Earlier problem.'
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'Someone has published those pages since.'))
    await screen.undo()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/changes/chg_1/undo', { method: 'POST', body: { reason: 'Wrong phone number' } })
    expect(screen.error.value).toBe('Someone has published those pages since.')
    expect(screen.busy.value).toBe(false)
    expect(screen.reason.value).toBe('Wrong phone number')
    expect(done).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.undo()
    expect(screen.error.value).toBe('Could not undo that change.')
    expect(screen.busy.value).toBe(false)
    expect(screen.reason.value).toBe('Wrong phone number')
    expect(done).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(2)

    apiMock.mockResolvedValueOnce({})
    await screen.undo()
    expect(done).toHaveBeenCalledTimes(1)
    expect(done).toHaveBeenCalledWith(live)
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
    expect(screen.reason.value).toBe('Wrong phone number')
  })
})
