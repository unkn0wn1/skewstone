import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useTwoFactor } from '../app/composables/useTwoFactor'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const secret = 'FAKESECRETBASE32'
const uri = 'otpauth://totp/example:ada@example.com?secret=FAKESECRETBASE32'
const recovery = ['FAKE-RECOVERY-1', 'FAKE-RECOVERY-2']

afterEach(() => {
  apiMock.mockReset()
})

describe('useTwoFactor', () => {
  it('loads whether two-factor sign-in is on, and stays loading until the status returns', async () => {
    const screen = useTwoFactor()
    expect(screen.enabled.value).toBe(false)
    expect(screen.loading.value).toBe(true)
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.secret.value).toBe('')
    expect(screen.uri.value).toBe('')
    expect(screen.confirmCode.value).toBe('')
    expect(screen.recoveryCodes.value).toEqual([])
    expect(screen.password.value).toBe('')
    expect(screen.offCode.value).toBe('')

    let resolveLoad: (value: { enabled: boolean }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    screen.error.value = 'Earlier problem.'
    screen.secret.value = secret
    const pending = screen.load()
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.enabled.value).toBe(false)
    expect(screen.secret.value).toBe(secret)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/auth/totp')

    resolveLoad({ enabled: true })
    await pending
    expect(screen.enabled.value).toBe(true)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.secret.value).toBe(secret)
    expect(screen.busy.value).toBe(false)

    apiMock.mockResolvedValueOnce({ enabled: false })
    await screen.load()
    expect(apiMock).toHaveBeenLastCalledWith('/auth/totp')
    expect(screen.enabled.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.secret.value).toBe(secret)
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    const screen = useTwoFactor()
    screen.enabled.value = true
    screen.secret.value = secret
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/auth/totp')
    expect(screen.error.value).toBe('Sign in again.')
    expect(screen.enabled.value).toBe(true)
    expect(screen.secret.value).toBe(secret)
    expect(screen.loading.value).toBe(false)

    apiMock.mockResolvedValueOnce({ enabled: false })
    await screen.load()
    expect(screen.enabled.value).toBe(false)
    expect(screen.error.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load two-factor sign-in.')
    expect(screen.enabled.value).toBe(false)
    expect(screen.secret.value).toBe(secret)
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(3)
  })

  it('starts enrolment, stores the secret and address, and clears the code box', async () => {
    const screen = useTwoFactor()
    screen.loading.value = false
    screen.confirmCode.value = '111111'
    screen.error.value = 'old'
    screen.password.value = 'keep-me'
    let resolveStart: (value: { secret: string; uri: string }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveStart = resolve }))
    const pending = screen.start()
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.loading.value).toBe(false)
    expect(screen.confirmCode.value).toBe('111111')
    expect(screen.secret.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/auth/totp/start', { method: 'POST', body: {} })

    resolveStart({ secret, uri })
    await pending
    expect(screen.secret.value).toBe(secret)
    expect(screen.uri.value).toBe(uri)
    expect(screen.confirmCode.value).toBe('')
    expect(screen.enabled.value).toBe(false)
    expect(screen.password.value).toBe('keep-me')
    expect(screen.recoveryCodes.value).toEqual([])
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)
    expect(screen.loading.value).toBe(false)
  })

  it('shows the server message when starting fails, and a plain line for anything else', async () => {
    const screen = useTwoFactor()
    screen.secret.value = secret
    screen.uri.value = uri
    screen.confirmCode.value = '111111'
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'The demo cannot turn on two-factor sign-in.'))
    await screen.start()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/auth/totp/start', { method: 'POST', body: {} })
    expect(screen.error.value).toBe('The demo cannot turn on two-factor sign-in.')
    expect(screen.secret.value).toBe(secret)
    expect(screen.uri.value).toBe(uri)
    expect(screen.confirmCode.value).toBe('111111')
    expect(screen.enabled.value).toBe(false)
    expect(screen.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.start()
    expect(screen.error.value).toBe('Could not start two-factor sign-in.')
    expect(screen.secret.value).toBe(secret)
    expect(screen.uri.value).toBe(uri)
    expect(screen.confirmCode.value).toBe('111111')
    expect(screen.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('confirms the trimmed code, stores the recovery codes, and turns two-factor on', async () => {
    const screen = useTwoFactor()
    screen.secret.value = secret
    screen.uri.value = uri
    screen.confirmCode.value = '  123456  '
    screen.error.value = 'old'
    screen.password.value = 'keep-me'
    let resolveConfirm: (value: { recoveryCodes: string[] }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveConfirm = resolve }))
    const pending = screen.confirm()
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.secret.value).toBe(secret)
    expect(screen.uri.value).toBe(uri)
    expect(screen.enabled.value).toBe(false)
    expect(screen.recoveryCodes.value).toEqual([])
    expect(screen.confirmCode.value).toBe('  123456  ')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/auth/totp/confirm', { method: 'POST', body: { code: '123456' } })

    resolveConfirm({ recoveryCodes: recovery })
    await pending
    expect(screen.recoveryCodes.value).toEqual(recovery)
    expect(screen.secret.value).toBe('')
    expect(screen.uri.value).toBe('')
    expect(screen.enabled.value).toBe(true)
    expect(screen.confirmCode.value).toBe('  123456  ')
    expect(screen.password.value).toBe('keep-me')
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)

    screen.secret.value = secret
    screen.uri.value = uri
    screen.confirmCode.value = '   '
    screen.enabled.value = false
    apiMock.mockResolvedValueOnce({ recoveryCodes: ['FAKE-RECOVERY-3'] })
    await screen.confirm()
    expect(apiMock).toHaveBeenLastCalledWith('/auth/totp/confirm', { method: 'POST', body: { code: '' } })
    expect(screen.recoveryCodes.value).toEqual(['FAKE-RECOVERY-3'])
    expect(screen.secret.value).toBe('')
    expect(screen.uri.value).toBe('')
    expect(screen.enabled.value).toBe(true)
    expect(screen.busy.value).toBe(false)
  })

  it('shows the server message when the code is refused, and a plain line for anything else', async () => {
    const screen = useTwoFactor()
    screen.secret.value = secret
    screen.uri.value = uri
    screen.confirmCode.value = '000000'
    screen.recoveryCodes.value = ['FAKE-OLD']
    apiMock.mockRejectedValueOnce(new ApiError(400, 'invalid', 'That code has expired.'))
    await screen.confirm()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/auth/totp/confirm', { method: 'POST', body: { code: '000000' } })
    expect(screen.error.value).toBe('That code has expired.')
    expect(screen.secret.value).toBe(secret)
    expect(screen.uri.value).toBe(uri)
    expect(screen.enabled.value).toBe(false)
    expect(screen.confirmCode.value).toBe('000000')
    expect(screen.recoveryCodes.value).toEqual(['FAKE-OLD'])
    expect(screen.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.confirm()
    expect(screen.error.value).toBe('That code is not right.')
    expect(screen.secret.value).toBe(secret)
    expect(screen.uri.value).toBe(uri)
    expect(screen.enabled.value).toBe(false)
    expect(screen.recoveryCodes.value).toEqual(['FAKE-OLD'])
    expect(screen.confirmCode.value).toBe('000000')
    expect(screen.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('turns two-factor off with a password, a code, or both, and omits blanks', async () => {
    const screen = useTwoFactor()
    screen.enabled.value = true
    screen.password.value = '  correct-horse  '
    screen.offCode.value = '  654321  '
    screen.recoveryCodes.value = recovery
    screen.error.value = 'old'
    let resolveOff: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveOff = resolve }))
    const pending = screen.disable()
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.enabled.value).toBe(true)
    expect(screen.password.value).toBe('  correct-horse  ')
    expect(screen.offCode.value).toBe('  654321  ')
    expect(screen.recoveryCodes.value).toEqual(recovery)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/auth/totp/disable', {
      method: 'POST',
      body: { password: '  correct-horse  ', code: '654321' },
    })

    resolveOff({})
    await pending
    expect(screen.enabled.value).toBe(false)
    expect(screen.password.value).toBe('')
    expect(screen.offCode.value).toBe('')
    expect(screen.recoveryCodes.value).toEqual([])
    expect(screen.error.value).toBe('')
    expect(screen.busy.value).toBe(false)

    screen.enabled.value = true
    screen.password.value = 'correct-horse'
    screen.offCode.value = ''
    screen.recoveryCodes.value = recovery
    apiMock.mockResolvedValueOnce({})
    await screen.disable()
    expect(apiMock).toHaveBeenLastCalledWith('/auth/totp/disable', { method: 'POST', body: { password: 'correct-horse' } })
    expect(screen.enabled.value).toBe(false)
    expect(screen.password.value).toBe('')
    expect(screen.offCode.value).toBe('')
    expect(screen.recoveryCodes.value).toEqual([])

    screen.enabled.value = true
    screen.password.value = ''
    screen.offCode.value = ' 654321 '
    apiMock.mockResolvedValueOnce({})
    await screen.disable()
    expect(apiMock).toHaveBeenLastCalledWith('/auth/totp/disable', { method: 'POST', body: { code: '654321' } })
    expect(screen.enabled.value).toBe(false)
    expect(screen.password.value).toBe('')
    expect(screen.offCode.value).toBe('')

    screen.enabled.value = true
    screen.password.value = '   '
    screen.offCode.value = '   '
    screen.recoveryCodes.value = ['FAKE-STILL']
    apiMock.mockResolvedValueOnce({})
    await screen.disable()
    expect(apiMock).toHaveBeenLastCalledWith('/auth/totp/disable', { method: 'POST', body: { password: '   ' } })
    expect(screen.enabled.value).toBe(false)
    expect(screen.password.value).toBe('')
    expect(screen.offCode.value).toBe('')
    expect(screen.recoveryCodes.value).toEqual([])

    screen.enabled.value = true
    screen.password.value = ''
    screen.offCode.value = ''
    apiMock.mockResolvedValueOnce({})
    await screen.disable()
    expect(apiMock).toHaveBeenLastCalledWith('/auth/totp/disable', { method: 'POST', body: {} })
    expect(screen.enabled.value).toBe(false)
    expect(screen.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(5)
  })

  it('shows the server message when turning off fails, and a plain line for anything else', async () => {
    const screen = useTwoFactor()
    screen.enabled.value = true
    screen.password.value = 'wrong-horse'
    screen.offCode.value = '000000'
    screen.recoveryCodes.value = recovery
    apiMock.mockRejectedValueOnce(new ApiError(401, 'unauthenticated', 'That password or code is not right.'))
    await screen.disable()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/auth/totp/disable', { method: 'POST', body: { password: 'wrong-horse', code: '000000' } })
    expect(screen.error.value).toBe('That password or code is not right.')
    expect(screen.enabled.value).toBe(true)
    expect(screen.password.value).toBe('wrong-horse')
    expect(screen.offCode.value).toBe('000000')
    expect(screen.recoveryCodes.value).toEqual(recovery)
    expect(screen.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.disable()
    expect(screen.error.value).toBe('Could not turn off two-factor sign-in.')
    expect(screen.enabled.value).toBe(true)
    expect(screen.password.value).toBe('wrong-horse')
    expect(screen.offCode.value).toBe('000000')
    expect(screen.recoveryCodes.value).toEqual(recovery)
    expect(screen.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })
})
