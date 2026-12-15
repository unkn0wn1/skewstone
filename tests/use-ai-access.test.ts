import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useAiAccess, type AiAccessToken } from '../app/composables/useAiAccess'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const claude: AiAccessToken = {
  id: 'agt_1',
  name: 'Claude',
  prefix: 'sbt_cla',
  access: 'draft',
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastUsedAt: null,
  expiresAt: '2026-04-01T00:00:00.000Z',
}

const reader: AiAccessToken = {
  id: 'agt_2',
  name: 'Reader',
  prefix: 'sbt_rea',
  access: 'read',
  status: 'paused',
  createdAt: '2026-02-01T00:00:00.000Z',
  lastUsedAt: '2026-03-01T00:00:00.000Z',
  expiresAt: null,
}

function screenFor(id = 'user_1') {
  let current = id
  return { screen: useAiAccess(() => current), setUserId: (next: string) => { current = next } }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useAiAccess', () => {
  it('loads that person\'s tokens, replaces the list, and leaves a secret that is already showing', async () => {
    const { screen, setUserId } = screenFor()
    expect(screen.tokens.value).toEqual([])
    expect(screen.secret.value).toBe('')
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)

    let resolveLoad: (value: { tokens: AiAccessToken[] }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    screen.secret.value = 'sbt_shown_once'
    screen.error.value = 'Earlier problem.'
    screen.tokens.value = [reader]
    const pending = screen.load()
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.tokens.value).toEqual([reader])
    expect(screen.secret.value).toBe('sbt_shown_once')
    await vi.waitFor(() => {
      expect(apiMock).toHaveBeenCalledTimes(1)
    })
    expect(apiMock).toHaveBeenCalledWith('/users/user_1/tokens')
    expect(screen.busy.value).toBe(true)
    expect(screen.tokens.value).toEqual([reader])
    expect(screen.secret.value).toBe('sbt_shown_once')

    resolveLoad({ tokens: [claude, reader] })
    await pending
    expect(screen.tokens.value).toEqual([claude, reader])
    expect(screen.secret.value).toBe('sbt_shown_once')
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)

    setUserId('user_2')
    apiMock.mockResolvedValueOnce({ tokens: [] })
    await screen.load()
    expect(apiMock).toHaveBeenLastCalledWith('/users/user_2/tokens')
    expect(screen.tokens.value).toEqual([])
    expect(screen.secret.value).toBe('sbt_shown_once')
    expect(screen.busy.value).toBe(false)
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    const { screen } = screenFor()
    screen.tokens.value = [claude]
    screen.secret.value = 'sbt_shown_once'
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'You cannot see these tokens.'))
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/users/user_1/tokens')
    expect(screen.error.value).toBe('You cannot see these tokens.')
    expect(screen.tokens.value).toEqual([claude])
    expect(screen.secret.value).toBe('sbt_shown_once')
    expect(screen.busy.value).toBe(false)

    apiMock.mockResolvedValueOnce({ tokens: [reader] })
    await screen.load()
    expect(screen.tokens.value).toEqual([reader])
    expect(screen.error.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Something went wrong.')
    expect(screen.tokens.value).toEqual([reader])
    expect(screen.secret.value).toBe('sbt_shown_once')
    expect(screen.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(3)
  })

  it('issues a token, shows the secret as soon as it arrives, then reloads the list', async () => {
    const { screen } = screenFor()
    screen.tokens.value = [reader]
    screen.secret.value = 'sbt_old'
    screen.error.value = 'Earlier problem.'
    let resolvePost: (value: { secret: string }) => void = () => {}
    let resolveList: (value: { tokens: AiAccessToken[] }) => void = () => {}
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolvePost = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveList = resolve }))

    const pending = screen.issue()
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.secret.value).toBe('sbt_old')
    expect(screen.tokens.value).toEqual([reader])
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/users/user_1/tokens', { method: 'POST', body: {} })

    resolvePost({ secret: 'sbt_shown_once' })
    await vi.waitFor(() => {
      expect(apiMock).toHaveBeenCalledTimes(2)
    })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/users/user_1/tokens')
    expect(screen.secret.value).toBe('sbt_shown_once')
    expect(screen.tokens.value).toEqual([reader])
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')

    resolveList({ tokens: [claude, reader] })
    await pending
    expect(screen.tokens.value).toEqual([claude, reader])
    expect(screen.secret.value).toBe('sbt_shown_once')
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
  })

  it('shows the server message when issuing fails, and a plain line for anything else', async () => {
    const { screen } = screenFor()
    screen.tokens.value = [reader]
    screen.secret.value = 'sbt_old'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'This person cannot have a token.'))
    await screen.issue()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/users/user_1/tokens', { method: 'POST', body: {} })
    expect(screen.error.value).toBe('This person cannot have a token.')
    expect(screen.secret.value).toBe('sbt_old')
    expect(screen.tokens.value).toEqual([reader])
    expect(screen.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.issue()
    expect(screen.error.value).toBe('Something went wrong.')
    expect(screen.secret.value).toBe('sbt_old')
    expect(screen.tokens.value).toEqual([reader])
    expect(screen.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('keeps the new secret when the reload after issuing fails', async () => {
    const { screen } = screenFor()
    screen.tokens.value = [reader]
    apiMock.mockResolvedValueOnce({ secret: 'sbt_shown_once' }).mockRejectedValueOnce(new ApiError(500, 'internal', 'The token list is down.'))
    await screen.issue()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/users/user_1/tokens', { method: 'POST', body: {} })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/users/user_1/tokens')
    expect(screen.secret.value).toBe('sbt_shown_once')
    expect(screen.tokens.value).toEqual([reader])
    expect(screen.error.value).toBe('The token list is down.')
    expect(screen.busy.value).toBe(false)

    apiMock.mockResolvedValueOnce({ secret: 'sbt_shown_again' }).mockRejectedValueOnce(new Error('offline'))
    await screen.issue()
    expect(screen.secret.value).toBe('sbt_shown_again')
    expect(screen.tokens.value).toEqual([reader])
    expect(screen.error.value).toBe('Something went wrong.')
    expect(screen.busy.value).toBe(false)
  })

  it('regenerates one token, stores the new secret, and reloads that person’s list', async () => {
    const { screen, setUserId } = screenFor()
    screen.tokens.value = [claude, reader]
    screen.secret.value = 'sbt_old'
    screen.error.value = 'Earlier problem.'
    let resolvePost: (value: { secret: string }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePost = resolve }))
    apiMock.mockResolvedValueOnce({ tokens: [claude] })

    const pending = screen.regenerate(claude)
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.secret.value).toBe('sbt_old')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens/agt_1/regenerate', { method: 'POST' })

    setUserId('user_2')
    resolvePost({ secret: 'sbt_shown_again' })
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(2, '/users/user_2/tokens')
    expect(screen.secret.value).toBe('sbt_shown_again')
    expect(screen.tokens.value).toEqual([claude])
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
  })

  it('shows the server message when regenerating fails, and a plain line for anything else', async () => {
    const { screen } = screenFor()
    screen.tokens.value = [claude]
    screen.secret.value = 'sbt_old'
    apiMock.mockRejectedValueOnce(new ApiError(409, 'invalid_state', 'That token was revoked.'))
    await screen.regenerate(claude)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens/agt_1/regenerate', { method: 'POST' })
    expect(screen.error.value).toBe('That token was revoked.')
    expect(screen.secret.value).toBe('sbt_old')
    expect(screen.tokens.value).toEqual([claude])
    expect(screen.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.regenerate(reader)
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens/agt_2/regenerate', { method: 'POST' })
    expect(screen.error.value).toBe('Something went wrong.')
    expect(screen.secret.value).toBe('sbt_old')
    expect(screen.tokens.value).toEqual([claude])
    expect(screen.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('revokes a token and reloads the list without clearing the secret', async () => {
    const { screen } = screenFor()
    screen.tokens.value = [claude, reader]
    screen.secret.value = 'sbt_shown_once'
    screen.error.value = 'Earlier problem.'
    let resolveDelete: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveDelete = resolve }))
    apiMock.mockResolvedValueOnce({ tokens: [reader] })

    const pending = screen.revoke(claude)
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.secret.value).toBe('sbt_shown_once')
    expect(screen.tokens.value).toEqual([claude, reader])
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens/agt_1', { method: 'DELETE' })

    resolveDelete({})
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(2, '/users/user_1/tokens')
    expect(screen.tokens.value).toEqual([reader])
    expect(screen.secret.value).toBe('sbt_shown_once')
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
  })

  it('shows the server message when revoking fails, and a plain line for anything else', async () => {
    const { screen } = screenFor()
    screen.tokens.value = [claude, reader]
    screen.secret.value = 'sbt_shown_once'
    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That token is already gone.'))
    await screen.revoke(claude)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens/agt_1', { method: 'DELETE' })
    expect(screen.error.value).toBe('That token is already gone.')
    expect(screen.tokens.value).toEqual([claude, reader])
    expect(screen.secret.value).toBe('sbt_shown_once')
    expect(screen.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.revoke(reader)
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens/agt_2', { method: 'DELETE' })
    expect(screen.error.value).toBe('Something went wrong.')
    expect(screen.tokens.value).toEqual([claude, reader])
    expect(screen.secret.value).toBe('sbt_shown_once')
    expect(screen.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })
})
