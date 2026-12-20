import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useIntegrations } from '../app/composables/useIntegrations'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)
const open = vi.fn()

const savedToken = 'Cloudflare token saved. The zone is set when the site is installed, not on this screen.'

function screenOf() {
  return useIntegrations(open)
}

function loaded(over: {
  transport?: 'gmail' | 'outbox' | 'none'
  googleConnected?: boolean
  googleAccount?: string | null
  mailFrom?: string | null
  secretsSet?: Record<string, boolean>
  googleClientId?: string | null
  from?: string | null
  googleWorkspaceDomain?: string | null
  googleRedirectUri?: string
} = {}) {
  return {
    mail: {
      transport: over.transport ?? 'none',
      googleConnected: over.googleConnected ?? false,
      googleAccount: over.googleAccount ?? null,
      from: over.mailFrom ?? null,
      googleRedirectUri: over.googleRedirectUri ?? 'https://builder.example.org/api/v1/settings/mail/google/callback',
      googleWorkspaceDomain: over.googleWorkspaceDomain ?? null,
      affordances: { copyGoogleRedirectUri: true },
    },
    secretsSet: over.secretsSet ?? {},
    settings: {
      mail: {
        googleClientId: over.googleClientId ?? null,
        googleWorkspaceDomain: over.googleWorkspaceDomain ?? null,
        from: over.from ?? null,
      },
    },
  }
}

const connected = loaded({
  transport: 'gmail',
  googleConnected: true,
  googleAccount: 'ada@example.org',
  mailFrom: 'ada@example.org',
  secretsSet: { cloudflare_token: true, google_oauth_client_secret: true },
  googleClientId: 'client-id',
  from: 'hello@example.org',
})

afterEach(() => {
  open.mockReset()
  apiMock.mockReset()
})

describe('useIntegrations', () => {
  it('starts empty, then loads mail, secrets and the form', async () => {
    const screen = screenOf()
    expect(screen.loading.value).toBe(true)
    expect(screen.saving.value).toBe(false)
    expect(screen.connecting.value).toBe(false)
    expect(screen.testing.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.testResult.value).toBe('')
    expect(screen.mail.value).toBeNull()
    expect(screen.secretsSet.value).toEqual({})
    expect(screen.googleClientId.value).toBe('')
    expect(screen.googleSecret.value).toBe('')
    expect(screen.googleWorkspaceDomain.value).toBe('')
    expect(screen.from.value).toBe('')
    expect(screen.cloudflareToken.value).toBe('')
    expect(screen.testTo.value).toBe('')

    apiMock.mockResolvedValueOnce(connected)
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings')
    expect(screen.mail.value).toEqual(connected.mail)
    expect(screen.secretsSet.value).toEqual({ cloudflare_token: true, google_oauth_client_secret: true })
    expect(screen.googleClientId.value).toBe('client-id')
    expect(screen.googleWorkspaceDomain.value).toBe('')
    expect(screen.from.value).toBe('hello@example.org')
    expect(screen.googleSecret.value).toBe('')
    expect(screen.cloudflareToken.value).toBe('')
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')

    screen.googleSecret.value = 'typed-secret'
    screen.cloudflareToken.value = 'typed-token'
    screen.testResult.value = 'keep'
    const next = loaded({ transport: 'outbox', googleClientId: null, from: null, secretsSet: {} })
    apiMock.mockResolvedValueOnce(next)
    await screen.load()
    expect(screen.mail.value).toEqual(next.mail)
    expect(screen.secretsSet.value).toEqual({})
    expect(screen.googleClientId.value).toBe('')
    expect(screen.from.value).toBe('')
    expect(screen.googleSecret.value).toBe('')
    expect(screen.cloudflareToken.value).toBe('')
    expect(screen.testResult.value).toBe('keep')
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('stays loading until settings return, and clears an earlier error while it waits', async () => {
    let resolveLoad: (value: ReturnType<typeof loaded>) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const screen = screenOf()
    screen.error.value = 'Earlier problem.'
    screen.mail.value = connected.mail
    screen.googleClientId.value = 'keep-until-success'

    const pending = screen.load()
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.mail.value).toEqual(connected.mail)
    expect(screen.googleClientId.value).toBe('keep-until-success')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings')

    resolveLoad(connected)
    await pending
    expect(screen.loading.value).toBe(false)
    expect(screen.mail.value).toEqual(connected.mail)
    expect(screen.googleClientId.value).toBe('client-id')
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when settings fail to load, and a plain line for anything else', async () => {
    apiMock.mockResolvedValueOnce(connected)
    const screen = screenOf()
    await screen.load()

    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Settings are down.'))
    await screen.load()
    expect(screen.error.value).toBe('Settings are down.')
    expect(screen.loading.value).toBe(false)
    expect(screen.mail.value).toEqual(connected.mail)
    expect(screen.secretsSet.value).toEqual(connected.secretsSet)
    expect(screen.googleClientId.value).toBe('client-id')
    expect(screen.from.value).toBe('hello@example.org')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load settings.')
    expect(screen.loading.value).toBe(false)
    expect(screen.mail.value).toEqual(connected.mail)
    expect(screen.googleClientId.value).toBe('client-id')
  })

  it('saves a trimmed Cloudflare token, then reloads', async () => {
    let resolvePut: (value: unknown) => void = () => {}
    let resolveLoad: (value: ReturnType<typeof loaded>) => void = () => {}
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolvePut = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const screen = screenOf()
    screen.loading.value = false
    screen.cloudflareToken.value = '  tok  '
    screen.googleSecret.value = 'typed-secret'
    screen.error.value = 'old'
    screen.saved.value = 'old'
    screen.testResult.value = 'keep'

    const pending = screen.saveCloudflare()
    expect(screen.saving.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.cloudflareToken.value).toBe('  tok  ')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/secrets/cloudflare_token', { method: 'PUT', body: { value: 'tok' } })

    resolvePut({})
    await Promise.resolve()
    expect(screen.cloudflareToken.value).toBe('')
    expect(screen.saved.value).toBe(savedToken)
    expect(screen.saving.value).toBe(true)
    expect(screen.loading.value).toBe(true)
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings')

    resolveLoad(connected)
    await pending
    expect(screen.saving.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe(savedToken)
    expect(screen.googleSecret.value).toBe('')
    expect(screen.googleClientId.value).toBe('client-id')
    expect(screen.secretsSet.value).toEqual(connected.secretsSet)
    expect(screen.testResult.value).toBe('keep')
    expect(open).not.toHaveBeenCalled()
  })

  it('still reports the token saved and reloads when the field is blank', async () => {
    apiMock.mockResolvedValueOnce(loaded())
    const screen = screenOf()
    screen.cloudflareToken.value = '   '
    screen.saved.value = 'old'
    await screen.saveCloudflare()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings')
    expect(screen.saved.value).toBe(savedToken)
    expect(screen.cloudflareToken.value).toBe('')
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.loading.value).toBe(false)
  })

  it('shows the server message when the Cloudflare token fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That token was rejected.'))
    const screen = screenOf()
    screen.cloudflareToken.value = ' tok '
    screen.saved.value = 'old'
    screen.mail.value = connected.mail
    await screen.saveCloudflare()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/secrets/cloudflare_token', { method: 'PUT', body: { value: 'tok' } })
    expect(screen.error.value).toBe('That token was rejected.')
    expect(screen.saved.value).toBe('')
    expect(screen.cloudflareToken.value).toBe(' tok ')
    expect(screen.mail.value).toEqual(connected.mail)
    expect(screen.saving.value).toBe(false)
    expect(screen.loading.value).toBe(true)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.saveCloudflare()
    expect(screen.error.value).toBe('Could not save the Cloudflare token.')
    expect(screen.cloudflareToken.value).toBe(' tok ')
    expect(screen.saving.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)

    apiMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiError(500, 'internal', 'Settings are down.'))
    screen.cloudflareToken.value = 'tok'
    await screen.saveCloudflare()
    expect(apiMock).toHaveBeenNthCalledWith(3, '/settings/secrets/cloudflare_token', { method: 'PUT', body: { value: 'tok' } })
    expect(apiMock).toHaveBeenNthCalledWith(4, '/settings')
    expect(screen.error.value).toBe('Settings are down.')
    expect(screen.saved.value).toBe(savedToken)
    expect(screen.cloudflareToken.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.loading.value).toBe(false)
  })

  it('saves trimmed email settings, stores a trimmed secret, then reloads', async () => {
    let resolvePatch: (value: unknown) => void = () => {}
    let resolveSecret: (value: unknown) => void = () => {}
    let resolveLoad: (value: ReturnType<typeof loaded>) => void = () => {}
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolvePatch = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveSecret = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const screen = screenOf()
    screen.loading.value = false
    screen.googleClientId.value = '  client  '
    screen.from.value = '  hello@example.org  '
    screen.googleSecret.value = '  secret  '
    screen.cloudflareToken.value = 'typed-token'
    screen.error.value = 'old'
    screen.saved.value = 'old'
    screen.testResult.value = 'keep'

    const pending = screen.saveMail()
    expect(screen.saving.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.googleSecret.value).toBe('  secret  ')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: { mail: { googleClientId: 'client', googleWorkspaceDomain: null, from: 'hello@example.org' } },
    })

    resolvePatch({})
    await Promise.resolve()
    expect(screen.googleSecret.value).toBe('  secret  ')
    expect(screen.saved.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/secrets/google_oauth_client_secret', { method: 'PUT', body: { value: 'secret' } })

    resolveSecret({})
    await Promise.resolve()
    expect(screen.googleSecret.value).toBe('')
    expect(screen.saved.value).toBe('Email settings saved.')
    expect(screen.saving.value).toBe(true)
    expect(screen.loading.value).toBe(true)
    expect(apiMock).toHaveBeenNthCalledWith(3, '/settings')

    resolveLoad(connected)
    await pending
    expect(screen.saving.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('Email settings saved.')
    expect(screen.googleClientId.value).toBe('client-id')
    expect(screen.from.value).toBe('hello@example.org')
    expect(screen.googleSecret.value).toBe('')
    expect(screen.cloudflareToken.value).toBe('')
    expect(screen.mail.value).toEqual(connected.mail)
    expect(screen.testResult.value).toBe('keep')
  })

  it('skips the secret when it is blank, and sends null for blank mail fields', async () => {
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(loaded())
    const screen = screenOf()
    screen.googleClientId.value = '   '
    screen.from.value = ''
    screen.googleSecret.value = '   '
    await screen.saveMail()
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/settings', {
      method: 'PATCH',
      body: { mail: { googleClientId: null, googleWorkspaceDomain: null, from: null } },
    })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings')
    expect(screen.saved.value).toBe('Email settings saved.')
    expect(screen.googleSecret.value).toBe('')
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
  })

  it('shows the server message when email settings fail, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That address is not allowed.'))
    const screen = screenOf()
    screen.googleClientId.value = 'client'
    screen.from.value = 'hello@example.org'
    screen.googleSecret.value = 'secret'
    screen.saved.value = 'old'
    screen.mail.value = connected.mail
    await screen.saveMail()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: { mail: { googleClientId: 'client', googleWorkspaceDomain: null, from: 'hello@example.org' } },
    })
    expect(screen.error.value).toBe('That address is not allowed.')
    expect(screen.saved.value).toBe('')
    expect(screen.googleSecret.value).toBe('secret')
    expect(screen.googleClientId.value).toBe('client')
    expect(screen.mail.value).toEqual(connected.mail)
    expect(screen.saving.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.saveMail()
    expect(screen.error.value).toBe('Could not save email settings.')
    expect(screen.googleSecret.value).toBe('secret')
    expect(screen.saving.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)

    apiMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiError(422, 'invalid', 'That secret was rejected.'))
    await screen.saveMail()
    expect(apiMock).toHaveBeenNthCalledWith(4, '/settings/secrets/google_oauth_client_secret', { method: 'PUT', body: { value: 'secret' } })
    expect(screen.error.value).toBe('That secret was rejected.')
    expect(screen.saved.value).toBe('')
    expect(screen.googleSecret.value).toBe('secret')
    expect(screen.saving.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(4)

    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('offline'))
    await screen.saveMail()
    expect(screen.error.value).toBe('Could not load settings.')
    expect(screen.saved.value).toBe('Email settings saved.')
    expect(screen.googleSecret.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(screen.loading.value).toBe(false)
  })

  it('opens the Google address and stays connecting', async () => {
    let resolveStart: (value: { url: string }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveStart = resolve }))
    const screen = screenOf()
    screen.error.value = 'old'
    screen.saved.value = 'keep'
    screen.loading.value = false

    const pending = screen.connect()
    expect(screen.connecting.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('keep')
    expect(open).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/mail/google/start', { method: 'POST', body: {} })

    resolveStart({ url: 'https://accounts.google.com/o/oauth' })
    await pending
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith('https://accounts.google.com/o/oauth')
    expect(screen.connecting.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('keep')
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(1)
  })

  it('shows the server message when Google sign-in fails to start, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(503, 'unavailable', 'Google is not configured.'))
    const screen = screenOf()
    screen.saved.value = 'keep'
    await screen.connect()
    expect(apiMock).toHaveBeenCalledWith('/settings/mail/google/start', { method: 'POST', body: {} })
    expect(open).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('Google is not configured.')
    expect(screen.connecting.value).toBe(false)
    expect(screen.saved.value).toBe('keep')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.connect()
    expect(screen.error.value).toBe('Could not start Google sign-in.')
    expect(screen.connecting.value).toBe(false)
    expect(open).not.toHaveBeenCalled()

    open.mockImplementationOnce(() => { throw new Error('navigation failed') })
    apiMock.mockResolvedValueOnce({ url: 'https://accounts.google.com/o/oauth' })
    await screen.connect()
    expect(open).toHaveBeenCalledWith('https://accounts.google.com/o/oauth')
    expect(screen.error.value).toBe('Could not start Google sign-in.')
    expect(screen.connecting.value).toBe(false)
  })

  it('disconnects Google Workspace and reloads', async () => {
    let resolveDisconnect: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveDisconnect = resolve })).mockResolvedValueOnce(loaded({ transport: 'none' }))
    const screen = screenOf()
    screen.loading.value = false
    screen.mail.value = connected.mail
    screen.error.value = 'old'
    screen.saved.value = 'old'
    screen.testResult.value = 'keep'

    const pending = screen.disconnect()
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('old')
    expect(screen.mail.value).toEqual(connected.mail)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/mail/google/disconnect', { method: 'POST', body: {} })

    resolveDisconnect({})
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings')
    expect(screen.saved.value).toBe('Google Workspace is disconnected.')
    expect(screen.error.value).toBe('')
    expect(screen.mail.value).toEqual(loaded({ transport: 'none' }).mail)
    expect(screen.loading.value).toBe(false)
    expect(screen.testResult.value).toBe('keep')
    expect(open).not.toHaveBeenCalled()
  })

  it('shows the server message when disconnect fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'Mail is still sending.'))
    const screen = screenOf()
    screen.saved.value = 'old'
    screen.mail.value = connected.mail
    await screen.disconnect()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/mail/google/disconnect', { method: 'POST', body: {} })
    expect(screen.error.value).toBe('Mail is still sending.')
    expect(screen.saved.value).toBe('old')
    expect(screen.mail.value).toEqual(connected.mail)
    expect(screen.loading.value).toBe(true)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.disconnect()
    expect(screen.error.value).toBe('Could not disconnect Google Workspace.')
    expect(screen.saved.value).toBe('old')
    expect(screen.mail.value).toEqual(connected.mail)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('sends a test email to the address, or to you when the address is blank', async () => {
    let resolveSend: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSend = resolve }))
    const screen = screenOf()
    screen.testTo.value = '  you@example.org  '
    screen.error.value = 'old'
    screen.saved.value = 'keep'
    screen.testResult.value = 'old'
    screen.loading.value = false

    const pending = screen.sendTest()
    expect(screen.testing.value).toBe(true)
    expect(screen.testResult.value).toBe('')
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('keep')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/mail/test', { method: 'POST', body: { to: 'you@example.org' } })

    screen.testTo.value = 'later@example.org'
    resolveSend({})
    await pending
    expect(screen.testResult.value).toBe('A test email was sent to later@example.org.')
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('keep')
    expect(screen.testing.value).toBe(false)
    expect(screen.loading.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(1)

    screen.testTo.value = '   '
    apiMock.mockResolvedValueOnce({})
    await screen.sendTest()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/mail/test', { method: 'POST', body: {} })
    expect(screen.testResult.value).toBe('A test email was sent to you.')
    expect(screen.testing.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when a test email fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(400, 'invalid', 'That address bounced.'))
    const screen = screenOf()
    screen.testTo.value = 'you@example.org'
    screen.saved.value = 'keep'
    screen.testResult.value = 'old'
    await screen.sendTest()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/mail/test', { method: 'POST', body: { to: 'you@example.org' } })
    expect(screen.error.value).toBe('That address bounced.')
    expect(screen.testResult.value).toBe('')
    expect(screen.saved.value).toBe('keep')
    expect(screen.testTo.value).toBe('you@example.org')
    expect(screen.testing.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.sendTest()
    expect(screen.error.value).toBe('Could not send a test email.')
    expect(screen.testResult.value).toBe('')
    expect(screen.testing.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('copies the Google redirect URI the server sent, and saves a Workspace domain', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    apiMock.mockResolvedValueOnce(loaded({ googleWorkspaceDomain: 'example.org' }))
    const screen = screenOf()
    await screen.load()
    expect(screen.googleWorkspaceDomain.value).toBe('example.org')
    expect(screen.mail.value?.googleRedirectUri).toBe('https://builder.example.org/api/v1/settings/mail/google/callback')
    await screen.copyRedirectUri()
    expect(writeText).toHaveBeenCalledWith('https://builder.example.org/api/v1/settings/mail/google/callback')
    expect(screen.copiedRedirect.value).toBe(true)

    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(loaded({ googleWorkspaceDomain: 'example.org' }))
    screen.googleWorkspaceDomain.value = '  example.org  '
    await screen.saveMail()
    expect(apiMock).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: { mail: { googleClientId: null, googleWorkspaceDomain: 'example.org', from: null } },
    })
    vi.unstubAllGlobals()
  })
})
