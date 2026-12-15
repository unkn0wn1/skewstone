import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useInvite, type AcceptedInvite } from '../app/composables/useInvite'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function accepted(siteSlug?: string | null): AcceptedInvite {
  return { user: { siteSlug } }
}

function form() {
  const screen = useInvite()
  screen.token.value = 'invite-token'
  screen.name.value = '  Ada  '
  screen.password.value = '  a-long-password  '
  return screen
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useInvite', () => {
  it('checks a token and then shows the form', async () => {
    let resolveCheck: (value: { valid: true }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveCheck = resolve }))
    const screen = useInvite()
    expect(screen.checking.value).toBe(true)
    expect(screen.linkError.value).toBe('')
    screen.token.value = 'invite-token'
    const pending = screen.check()
    expect(screen.checking.value).toBe(true)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/auth/invite/check', { method: 'POST', body: { token: 'invite-token' } })
    resolveCheck({ valid: true })
    await pending
    expect(screen.checking.value).toBe(false)
    expect(screen.linkError.value).toBe('')
    expect(screen.error.value).toBe('')
  })

  it('skips the check when the link has no code', async () => {
    const screen = useInvite()
    await screen.check()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.checking.value).toBe(false)
    expect(screen.linkError.value).toBe('')
  })

  it('shows the server message when a link is dead, and stays quiet for a rate limit or anything else', async () => {
    const screen = useInvite()
    screen.token.value = 'invite-token'
    apiMock.mockRejectedValueOnce(new ApiError(410, 'gone', 'This invite expired or was already used.'))
    await screen.check()
    expect(screen.linkError.value).toBe('This invite expired or was already used.')
    expect(screen.checking.value).toBe(false)
    expect(apiMock).toHaveBeenCalledWith('/auth/invite/check', { method: 'POST', body: { token: 'invite-token' } })

    apiMock.mockRejectedValueOnce(new ApiError(429, 'rate_limited', 'Too many tries.'))
    screen.linkError.value = ''
    await screen.check()
    expect(screen.linkError.value).toBe('')
    expect(screen.checking.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.check()
    expect(screen.linkError.value).toBe('')
    expect(screen.checking.value).toBe(false)
    expect(screen.token.value).toBe('invite-token')
  })

  it('saves the name and password and sends a site #1 invite to the sign-in page', async () => {
    const screen = form()
    screen.error.value = 'old'
    let resolveSave: (value: AcceptedInvite) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))
    const pending = screen.accept()
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.done.value).toBe(false)
    resolveSave(accepted(null))
    await pending
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/auth/invite/accept', {
      method: 'POST',
      body: { token: 'invite-token', name: '  Ada  ', password: '  a-long-password  ' },
    })
    expect(screen.done.value).toBe(true)
    expect(screen.signInTo.value).toBe('/login')
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.name.value).toBe('  Ada  ')
  })

  it('points a multisite invite at that site after sign-in', async () => {
    const screen = form()
    apiMock.mockResolvedValueOnce(accepted('harbour'))
    await screen.accept()
    expect(screen.signInTo.value).toBe('/login?next=%2Fs%2Fharbour%2Fpages')
    expect(screen.done.value).toBe(true)
    expect(screen.busy.value).toBe(false)

    apiMock.mockResolvedValueOnce(accepted(''))
    await screen.accept()
    expect(screen.signInTo.value).toBe('/login?next=%2Fs%2Fharbour%2Fpages')
    expect(screen.done.value).toBe(true)
  })

  it('shows the server message when saving fails, and a plain line for anything else', async () => {
    const screen = form()
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'Password is too short.'))
    await screen.accept()
    expect(screen.error.value).toBe('Password is too short.')
    expect(screen.done.value).toBe(false)
    expect(screen.busy.value).toBe(false)
    expect(screen.signInTo.value).toBe('/login')
    expect(screen.name.value).toBe('  Ada  ')
    expect(screen.password.value).toBe('  a-long-password  ')
    expect(apiMock).toHaveBeenCalledTimes(1)

    apiMock.mockRejectedValueOnce(new ApiError(429, 'rate_limited', 'Too many tries.'))
    await screen.accept()
    expect(screen.error.value).toBe('Too many tries.')
    expect(screen.done.value).toBe(false)
    expect(screen.signInTo.value).toBe('/login')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.accept()
    expect(screen.error.value).toBe('Something went wrong. Try the link again.')
    expect(screen.done.value).toBe(false)
    expect(screen.busy.value).toBe(false)
    expect(screen.signInTo.value).toBe('/login')
    expect(screen.token.value).toBe('invite-token')
  })

  it('posts a sign-out and lets a failure reach the page', async () => {
    const screen = useInvite()
    screen.done.value = true
    apiMock.mockResolvedValueOnce({})
    await screen.signOut()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/auth/logout', { method: 'POST', body: {} })
    expect(screen.error.value).toBe('')
    expect(screen.done.value).toBe(true)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await expect(screen.signOut()).rejects.toThrow('offline')
    expect(screen.error.value).toBe('')
    expect(screen.done.value).toBe(true)
  })
})
