import { createRenderer, defineComponent } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CURATED_XAI_MODELS, PROVIDER_DEFAULT_MODELS } from '#shared/ai-models'
import { ApiError, api } from '../app/utils/api'
import { useAiSettings } from '../app/composables/useAiSettings'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const curated = [...CURATED_XAI_MODELS]
const curatedOptions = curated.map((id) => ({ value: id, name: id }))

function settings(over: {
  enabled?: boolean
  provider?: 'xai' | 'openai' | 'anthropic' | 'custom'
  baseUrl?: string | null
  model?: string
  smallModel?: string | null
  monthlyCapPence?: number
  sessionCapPence?: number
  requestCapPence?: number
  keySet?: boolean
  oauth?: { enabled?: boolean; connected?: boolean; account?: string | null } | null
} = {}) {
  const body: {
    settings: { ai: Record<string, unknown> }
    secretsSet: { ai_api_key: boolean }
    xaiOauth?: { enabled: boolean; connected: boolean; account: string | null }
  } = {
    settings: {
      ai: {
        enabled: over.enabled ?? false,
        provider: over.provider ?? 'xai',
        baseUrl: over.baseUrl === undefined ? null : over.baseUrl,
        model: over.model ?? 'grok-4.7',
        smallModel: over.smallModel === undefined ? null : over.smallModel,
        monthlyCapPence: over.monthlyCapPence ?? 2000,
        sessionCapPence: over.sessionCapPence ?? 200,
        requestCapPence: over.requestCapPence ?? 50,
      },
    },
    secretsSet: { ai_api_key: over.keySet ?? false },
  }
  if (over.oauth !== null) {
    body.xaiOauth = {
      enabled: over.oauth?.enabled ?? false,
      connected: over.oauth?.connected ?? false,
      account: over.oauth?.account === undefined ? null : over.oauth.account,
    }
  }
  return body
}

function models(source: 'live' | 'curated', ids: string[]) {
  return { source, models: ids.map((id) => ({ id })) }
}

const started = {
  pendingId: 'pend_1',
  userCode: 'ABCD-1234',
  verificationUri: 'https://x.ai/device',
  verificationUriComplete: 'https://x.ai/device?code=ABCD-1234',
  expiresIn: 600,
  interval: 1,
}

async function until(ready: () => boolean) {
  for (let i = 0; i < 20; i++) {
    if (ready()) return
    await Promise.resolve()
  }
  throw new Error('timed out waiting for the screen')
}

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  apiMock.mockReset()
})

describe('useAiSettings', () => {
  it('starts from the curated xAI list and the default caps', () => {
    const screen = useAiSettings()
    expect(screen.loading.value).toBe(true)
    expect(screen.saving.value).toBe(false)
    expect(screen.testing.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.testResult.value).toBe('')
    expect(screen.testError.value).toBe('')
    expect(screen.keySet.value).toBe(false)
    expect(screen.keyValue.value).toBe('')
    expect(screen.enabled.value).toBe(false)
    expect(screen.provider.value).toBe('xai')
    expect(screen.baseUrl.value).toBe('')
    expect(screen.model.value).toBe('grok-4.7')
    expect(screen.modelSource.value).toBe('curated')
    expect(screen.modelOptions.value).toEqual(curatedOptions)
    expect(screen.smallModel.value).toBe('')
    expect(screen.monthlyPounds.value).toBe('20')
    expect(screen.sessionPounds.value).toBe('2')
    expect(screen.requestPounds.value).toBe('0.50')
    expect(screen.monthUsedPounds.value).toBeNull()
    expect(screen.xaiOauthEnabled.value).toBe(false)
    expect(screen.xaiOauthConnected.value).toBe(false)
    expect(screen.xaiOauthAccount.value).toBeNull()
    expect(screen.xaiConnecting.value).toBe(false)
    expect(screen.xaiDisconnecting.value).toBe(false)
    expect(screen.xaiUserCode.value).toBe('')
    expect(screen.xaiVerificationUri.value).toBe('')
    expect(screen.xaiVerificationUriComplete.value).toBeNull()
    expect(screen.xaiPollError.value).toBe('')
  })

  it('loads settings, the live model list, and this month’s spend', async () => {
    apiMock
      .mockResolvedValueOnce(settings({
        enabled: true,
        baseUrl: 'https://api.x.ai/v1',
        model: 'grok-4.6',
        smallModel: 'grok-4.3',
        monthlyCapPence: 2050,
        sessionCapPence: 0,
        requestCapPence: 1,
        keySet: true,
        oauth: { enabled: true, connected: true, account: 'ada@x.ai' },
      }))
      .mockResolvedValueOnce(models('live', ['grok-4.7', 'grok-4.6']))
      .mockResolvedValueOnce({ caps: { monthUsedPence: 250 } })
    const screen = useAiSettings()
    screen.keyValue.value = 'typed-key'
    screen.error.value = 'Earlier problem.'
    screen.model.value = 'org-local'
    expect(screen.modelOptions.value).toEqual([...curatedOptions, { value: 'org-local', name: 'org-local' }])

    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/settings')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/ai/models')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/ai/status')
    expect(screen.enabled.value).toBe(true)
    expect(screen.provider.value).toBe('xai')
    expect(screen.baseUrl.value).toBe('https://api.x.ai/v1')
    expect(screen.model.value).toBe('grok-4.6')
    expect(screen.smallModel.value).toBe('grok-4.3')
    expect(screen.monthlyPounds.value).toBe('20.5')
    expect(screen.sessionPounds.value).toBe('0')
    expect(screen.requestPounds.value).toBe('0.01')
    expect(screen.keySet.value).toBe(true)
    expect(screen.keyValue.value).toBe('')
    expect(screen.xaiOauthEnabled.value).toBe(true)
    expect(screen.xaiOauthConnected.value).toBe(true)
    expect(screen.xaiOauthAccount.value).toBe('ada@x.ai')
    expect(screen.modelSource.value).toBe('live')
    expect(screen.modelOptions.value).toEqual([
      { value: 'grok-4.7', name: 'grok-4.7' },
      { value: 'grok-4.6', name: 'grok-4.6' },
    ])
    expect(screen.monthUsedPounds.value).toBe(2.5)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('keeps a saved model the live list does not know, and treats a blank base URL or small model as empty', async () => {
    apiMock
      .mockResolvedValueOnce(settings({ model: 'org-local', baseUrl: null, smallModel: null, oauth: null }))
      .mockResolvedValueOnce(models('curated', ['grok-4.7']))
      .mockResolvedValueOnce({ caps: { monthUsedPence: 0 } })
    const screen = useAiSettings()
    await screen.load()
    expect(screen.baseUrl.value).toBe('')
    expect(screen.smallModel.value).toBe('')
    expect(screen.xaiOauthEnabled.value).toBe(false)
    expect(screen.xaiOauthConnected.value).toBe(false)
    expect(screen.xaiOauthAccount.value).toBeNull()
    expect(screen.modelSource.value).toBe('curated')
    expect(screen.modelOptions.value.map((item) => item.value)).toEqual(['grok-4.7', 'org-local'])
    expect(screen.monthUsedPounds.value).toBe(0)
    expect(screen.error.value).toBe('')
  })

  it('skips the model list when the provider is not xAI', async () => {
    apiMock
      .mockResolvedValueOnce(settings({ provider: 'openai', model: 'gpt-4o', keySet: false }))
      .mockResolvedValueOnce({ caps: { monthUsedPence: 20 } })
    const screen = useAiSettings()
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/settings')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/ai/status')
    expect(screen.provider.value).toBe('openai')
    expect(screen.model.value).toBe('gpt-4o')
    expect(screen.modelSource.value).toBe('curated')
    expect(screen.keySet.value).toBe(false)
    expect(screen.monthUsedPounds.value).toBe(0.2)
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('falls back to the curated models when the live list fails, and still reads the month’s spend', async () => {
    apiMock
      .mockResolvedValueOnce(settings({ model: 'org-local' }))
      .mockRejectedValueOnce(new ApiError(502, 'bad_gateway', 'Models are down.'))
      .mockResolvedValueOnce({ caps: { monthUsedPence: 10 } })
    const screen = useAiSettings()
    screen.error.value = 'Earlier problem.'
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/ai/models')
    expect(screen.modelSource.value).toBe('curated')
    expect(screen.modelOptions.value.map((item) => item.value)).toEqual([...curated, 'org-local'])
    expect(screen.monthUsedPounds.value).toBe(0.1)
    expect(screen.error.value).toBe('')
    expect(screen.loading.value).toBe(false)

    apiMock
      .mockResolvedValueOnce(settings({ model: 'grok-4.7' }))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ caps: { monthUsedPence: 0 } })
    await screen.load()
    expect(screen.modelSource.value).toBe('curated')
    expect(screen.modelOptions.value).toEqual(curatedOptions)
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when settings fail, and a plain line for anything else, then still asks for the month’s spend', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.')).mockResolvedValueOnce({ caps: { monthUsedPence: 100 } })
    const screen = useAiSettings()
    screen.provider.value = 'openai'
    screen.model.value = 'gpt-4o'
    screen.monthUsedPounds.value = 9
    screen.keyValue.value = 'keep-me'
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/settings')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/ai/status')
    expect(screen.error.value).toBe('Sign in again.')
    expect(screen.provider.value).toBe('openai')
    expect(screen.model.value).toBe('gpt-4o')
    expect(screen.keyValue.value).toBe('keep-me')
    expect(screen.monthUsedPounds.value).toBe(1)
    expect(screen.loading.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new ApiError(500, 'internal', 'Status is down.'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load settings.')
    expect(screen.monthUsedPounds.value).toBeNull()
    expect(screen.provider.value).toBe('openai')
    expect(screen.loading.value).toBe(false)
  })

  it('clears an earlier error and stays loading until settings and spend have both settled', async () => {
    let resolveSettings: (value: ReturnType<typeof settings>) => void = () => {}
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolveSettings = resolve }))
      .mockResolvedValueOnce(models('live', ['grok-4.7']))
      .mockResolvedValueOnce({ caps: { monthUsedPence: 0 } })
    const screen = useAiSettings()
    screen.loading.value = false
    screen.error.value = 'Earlier problem.'
    const pending = screen.load()
    await until(() => apiMock.mock.calls.length === 1)
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(apiMock).toHaveBeenCalledWith('/settings')
    resolveSettings(settings())
    await pending
    expect(screen.loading.value).toBe(false)
    expect(screen.modelSource.value).toBe('live')
    expect(screen.monthUsedPounds.value).toBe(0)
  })

  it('leaves the month’s spend blank when that request fails, without failing the rest of the load', async () => {
    apiMock
      .mockResolvedValueOnce(settings({ enabled: true }))
      .mockResolvedValueOnce(models('live', ['grok-4.7']))
      .mockRejectedValueOnce(new Error('offline'))
    const screen = useAiSettings()
    screen.monthUsedPounds.value = 4
    await screen.load()
    expect(screen.enabled.value).toBe(true)
    expect(screen.modelSource.value).toBe('live')
    expect(screen.monthUsedPounds.value).toBeNull()
    expect(screen.error.value).toBe('')
    expect(screen.loading.value).toBe(false)

    apiMock
      .mockResolvedValueOnce(settings())
      .mockResolvedValueOnce(models('live', ['grok-4.7']))
      .mockRejectedValueOnce(new ApiError(500, 'internal', 'Status is down.'))
    screen.monthUsedPounds.value = 4
    await screen.load()
    expect(screen.monthUsedPounds.value).toBeNull()
    expect(screen.error.value).toBe('')
  })

  it('swaps a known model for the provider default, and keeps a model the list does not own', async () => {
    const screen = useAiSettings()
    screen.onProviderChange('openai')
    expect(screen.provider.value).toBe('openai')
    expect(screen.model.value).toBe(PROVIDER_DEFAULT_MODELS.openai)
    expect(apiMock).not.toHaveBeenCalled()

    screen.model.value = 'grok-4'
    screen.onProviderChange('anthropic')
    expect(screen.model.value).toBe(PROVIDER_DEFAULT_MODELS.anthropic)
    expect(screen.provider.value).toBe('anthropic')

    screen.onProviderChange('custom')
    expect(screen.provider.value).toBe('custom')
    expect(screen.model.value).toBe('')

    screen.model.value = '   '
    screen.onProviderChange('openai')
    expect(screen.model.value).toBe('gpt-4o')

    screen.model.value = ' org-local '
    screen.onProviderChange('openai')
    expect(screen.model.value).toBe(' org-local ')
    expect(screen.provider.value).toBe('openai')
    expect(apiMock).not.toHaveBeenCalled()
  })

  it('asks for the live list only when the provider becomes xAI', async () => {
    apiMock.mockResolvedValueOnce(models('live', ['grok-4.6']))
    const screen = useAiSettings()
    screen.model.value = 'org-local'
    screen.onProviderChange('xai')
    expect(screen.provider.value).toBe('xai')
    expect(screen.model.value).toBe('org-local')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/ai/models')
    await until(() => screen.modelSource.value === 'live')
    expect(screen.modelOptions.value.map((item) => item.value)).toEqual(['grok-4.6', 'org-local'])
    expect(screen.error.value).toBe('')

    screen.model.value = 'grok-4.7'
    screen.onProviderChange('openai')
    expect(screen.model.value).toBe('gpt-4o')
    expect(apiMock).toHaveBeenCalledTimes(1)
    apiMock.mockRejectedValueOnce(new Error('offline'))
    screen.onProviderChange('xai')
    await until(() => screen.modelSource.value === 'curated')
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(screen.provider.value).toBe('xai')
    expect(screen.model.value).toBe(PROVIDER_DEFAULT_MODELS.xai)
    expect(screen.modelOptions.value).toEqual(curatedOptions)
  })

  it('does not save until the caps, the custom URL, and the model are usable', async () => {
    const screen = useAiSettings()
    screen.saved.value = 'Saved.'
    screen.testResult.value = 'Connected.'
    screen.monthlyPounds.value = 'nope'
    await screen.save()
    expect(screen.error.value).toBe('The monthly cap must be a number in pounds, like 20 or 0.50.')
    expect(screen.saved.value).toBe('')
    expect(screen.testResult.value).toBe('')
    expect(screen.saving.value).toBe(false)
    expect(apiMock).not.toHaveBeenCalled()

    screen.monthlyPounds.value = '10'
    screen.sessionPounds.value = '-1'
    await screen.save()
    expect(screen.error.value).toBe('The session cap must be a number in pounds, like 20 or 0.50.')

    screen.sessionPounds.value = '1'
    screen.requestPounds.value = '10000.01'
    await screen.save()
    expect(screen.error.value).toBe('The request cap can be at most £10,000.')

    screen.requestPounds.value = '10000'
    screen.provider.value = 'custom'
    screen.baseUrl.value = '   '
    screen.model.value = 'local'
    await screen.save()
    expect(screen.error.value).toBe('A custom provider needs a base URL, like http://localhost:11434/v1.')

    screen.baseUrl.value = 'http://localhost:11434/v1'
    screen.model.value = '   '
    await screen.save()
    expect(screen.error.value).toBe('Choose a model.')
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.saving.value).toBe(false)
  })

  it('saves settings before a trimmed key, sends baseUrl: null for non-custom providers, then refreshes the xAI model list', async () => {
    let resolvePatch: (value: unknown) => void = () => {}
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolvePatch = resolve }))
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce(models('live', ['grok-4.7']))
    const screen = useAiSettings()
    screen.loading.value = false
    screen.enabled.value = true
    screen.provider.value = 'xai'
    screen.baseUrl.value = '  https://evil.example/v1  '
    screen.model.value = '  grok-4.7  '
    screen.smallModel.value = '  '
    screen.monthlyPounds.value = ' 12.5 '
    screen.sessionPounds.value = ''
    screen.requestPounds.value = '0.50'
    screen.keyValue.value = '  sk-live  '
    screen.error.value = 'Earlier problem.'
    screen.saved.value = 'Old.'

    const pending = screen.save()
    await until(() => screen.saving.value)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.keySet.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: {
        ai: {
          enabled: true,
          provider: 'xai',
          baseUrl: null,
          model: 'grok-4.7',
          smallModel: null,
          monthlyCapPence: 1250,
          sessionCapPence: 0,
          requestCapPence: 50,
        },
      },
    })

    resolvePatch({})
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/secrets/ai_api_key', { method: 'PUT', body: { value: 'sk-live' } })
    expect(apiMock).toHaveBeenNthCalledWith(3, '/settings/ai/models')
    expect(screen.keySet.value).toBe(true)
    expect(screen.keyValue.value).toBe('')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.modelSource.value).toBe('live')
    expect(screen.error.value).toBe('')
    expect(screen.saving.value).toBe(false)
  })

  it('sends PATCH /settings before PUT /settings/secrets/ai_api_key when saving a custom baseUrl and new key together, and clears baseUrl when switching away from custom', async () => {
    apiMock
      .mockResolvedValueOnce({ secretsSet: { ai_api_key: false } })
      .mockResolvedValueOnce({})
    const screen = useAiSettings()
    screen.provider.value = 'custom'
    screen.baseUrl.value = '  https://custom.example.org/v1  '
    screen.model.value = 'local-model'
    screen.keySet.value = true
    screen.keyValue.value = 'sk-new-custom'

    await screen.save()
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/settings', {
      method: 'PATCH',
      body: {
        ai: expect.objectContaining({
          provider: 'custom',
          baseUrl: 'https://custom.example.org/v1',
          model: 'local-model',
        }),
      },
    })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/secrets/ai_api_key', { method: 'PUT', body: { value: 'sk-new-custom' } })
    expect(screen.keySet.value).toBe(true)
    expect(screen.keyValue.value).toBe('')

    apiMock.mockResolvedValueOnce({ secretsSet: { ai_api_key: false } })
    screen.onProviderChange('openai')
    expect(screen.baseUrl.value).toBe('')
    await screen.save()
    expect(apiMock).toHaveBeenNthCalledWith(3, '/settings', {
      method: 'PATCH',
      body: {
        ai: expect.objectContaining({
          provider: 'openai',
          baseUrl: null,
        }),
      },
    })
    expect(screen.keySet.value).toBe(false)
  })

  it('skips the key and the model list when there is nothing new to store', async () => {
    apiMock.mockResolvedValueOnce({})
    const screen = useAiSettings()
    screen.provider.value = 'openai'
    screen.model.value = 'gpt-4o'
    screen.baseUrl.value = ''
    screen.smallModel.value = ' gpt-4o-mini '
    screen.keyValue.value = '   '
    screen.monthlyPounds.value = '10000'
    screen.sessionPounds.value = '2'
    screen.requestPounds.value = '0.5'
    await screen.save()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings', {
      method: 'PATCH',
      body: {
        ai: {
          enabled: false,
          provider: 'openai',
          baseUrl: null,
          model: 'gpt-4o',
          smallModel: 'gpt-4o-mini',
          monthlyCapPence: 1_000_000,
          sessionCapPence: 200,
          requestCapPence: 50,
        },
      },
    })
    expect(screen.keySet.value).toBe(false)
    expect(screen.keyValue.value).toBe('   ')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.saving.value).toBe(false)
  })

  it('shows the server message when a save fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'Settings changed.'))
    const screen = useAiSettings()
    screen.provider.value = 'openai'
    screen.model.value = 'gpt-4o'
    screen.keyValue.value = 'sk-bad'
    screen.keySet.value = false
    await screen.save()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings', expect.objectContaining({ method: 'PATCH' }))
    expect(screen.error.value).toBe('Settings changed.')
    expect(screen.saved.value).toBe('')
    expect(screen.keySet.value).toBe(false)
    expect(screen.keyValue.value).toBe('sk-bad')
    expect(screen.saving.value).toBe(false)

    apiMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiError(422, 'invalid', 'That key was rejected.'))
    await screen.save()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings', expect.objectContaining({ method: 'PATCH' }))
    expect(apiMock).toHaveBeenNthCalledWith(3, '/settings/secrets/ai_api_key', { method: 'PUT', body: { value: 'sk-bad' } })
    expect(screen.keySet.value).toBe(false)
    expect(screen.keyValue.value).toBe('sk-bad')
    expect(screen.error.value).toBe('That key was rejected.')
    expect(screen.saved.value).toBe('')
    expect(screen.saving.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    screen.keyValue.value = ''
    screen.keySet.value = true
    await screen.save()
    expect(screen.error.value).toBe('Could not save those settings.')
    expect(screen.saved.value).toBe('')
    expect(screen.keySet.value).toBe(true)
    expect(screen.saving.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(4)
  })

  it('keeps a saved confirmation when the model list fails after the settings are stored', async () => {
    apiMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiError(502, 'bad_gateway', 'Models are down.'))
    const screen = useAiSettings()
    screen.model.value = 'org-local'
    await screen.save()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/settings', expect.objectContaining({ method: 'PATCH' }))
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/ai/models')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.error.value).toBe('')
    expect(screen.modelSource.value).toBe('curated')
    expect(screen.modelOptions.value.map((item) => item.value)).toEqual([...curated, 'org-local'])
    expect(screen.saving.value).toBe(false)
  })

  it('tests the connection after a successful save', async () => {
    let resolvePatch: (value: unknown) => void = () => {}
    let resolveTest: (value: unknown) => void = () => {}
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolvePatch = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveTest = resolve }))
    const screen = useAiSettings()
    screen.provider.value = 'openai'
    screen.model.value = 'gpt-4o'
    screen.saved.value = 'Old.'
    screen.testResult.value = 'Old result.'
    screen.testError.value = 'Old error.'
    screen.error.value = 'Old problem.'

    const pending = screen.testConnection()
    await until(() => screen.saving.value)
    expect(screen.testing.value).toBe(false)
    expect(screen.saved.value).toBe('')
    expect(screen.testResult.value).toBe('')
    expect(screen.testError.value).toBe('')
    expect(screen.error.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(1)

    resolvePatch({})
    await until(() => screen.testing.value)
    expect(screen.saving.value).toBe(false)
    expect(screen.saved.value).toBe('Saved.')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/ai/test', { method: 'POST', body: {} })

    resolveTest({ ok: true, model: 'gpt-4o', reply: 'pong' })
    await pending
    expect(screen.testResult.value).toBe('Connected. gpt-4o replied: “pong”.')
    expect(screen.testError.value).toBe('')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.testing.value).toBe(false)
    expect(screen.saving.value).toBe(false)
  })

  it('does not test when the save did not stick', async () => {
    const screen = useAiSettings()
    screen.monthlyPounds.value = 'nope'
    screen.testResult.value = 'Old result.'
    await screen.testConnection()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('The monthly cap must be a number in pounds, like 20 or 0.50.')
    expect(screen.testResult.value).toBe('')
    expect(screen.testing.value).toBe(false)

    screen.monthlyPounds.value = '20'
    screen.provider.value = 'openai'
    screen.model.value = 'gpt-4o'
    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Settings are down.'))
    await screen.testConnection()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings', expect.objectContaining({ method: 'PATCH' }))
    expect(screen.error.value).toBe('Settings are down.')
    expect(screen.testError.value).toBe('')
    expect(screen.testing.value).toBe(false)
    expect(screen.saved.value).toBe('')
  })

  it('shows the server message when a test fails, and a plain line for anything else', async () => {
    apiMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiError(401, 'unauthorized', 'The key was refused.'))
    const screen = useAiSettings()
    screen.provider.value = 'openai'
    screen.model.value = 'gpt-4o'
    await screen.testConnection()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/ai/test', { method: 'POST', body: {} })
    expect(screen.testError.value).toBe('The key was refused.')
    expect(screen.testResult.value).toBe('')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.error.value).toBe('')
    expect(screen.testing.value).toBe(false)

    apiMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('offline'))
    await screen.testConnection()
    expect(screen.testError.value).toBe("The assistant isn't available right now. Everything else works as normal.")
    expect(screen.testResult.value).toBe('')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.testing.value).toBe(false)
  })

  it('starts sign-in, shows the code, and polls on the interval the server asked for', async () => {
    vi.useFakeTimers()
    apiMock.mockResolvedValueOnce({ ...started, interval: 0, verificationUriComplete: null })
    const screen = useAiSettings()
    screen.error.value = 'Earlier problem.'
    screen.saved.value = 'Saved.'
    screen.xaiPollError.value = 'Earlier sign-in problem.'
    await screen.startXaiSignIn()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/ai/xai/start', { method: 'POST', body: {} })
    expect(screen.xaiConnecting.value).toBe(true)
    expect(screen.xaiUserCode.value).toBe('ABCD-1234')
    expect(screen.xaiVerificationUri.value).toBe('https://x.ai/device')
    expect(screen.xaiVerificationUriComplete.value).toBeNull()
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.xaiPollError.value).toBe('')

    apiMock.mockResolvedValueOnce({ status: 'pending', interval: 2 })
    await vi.advanceTimersByTimeAsync(999)
    expect(apiMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/ai/xai/poll', { method: 'POST', body: { pendingId: 'pend_1' } })
    expect(screen.xaiConnecting.value).toBe(true)

    apiMock.mockResolvedValueOnce({ status: 'connected', account: 'ada@x.ai' })
    await vi.advanceTimersByTimeAsync(1999)
    expect(apiMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(apiMock).toHaveBeenNthCalledWith(3, '/settings/ai/xai/poll', { method: 'POST', body: { pendingId: 'pend_1' } })
    expect(screen.xaiConnecting.value).toBe(false)
    expect(screen.xaiUserCode.value).toBe('')
    expect(screen.xaiOauthConnected.value).toBe(true)
    expect(screen.xaiOauthAccount.value).toBe('ada@x.ai')
    expect(screen.provider.value).toBe('xai')
    expect(screen.saved.value).toBe('Signed in with xAI as ada@x.ai.')
    expect(screen.xaiPollError.value).toBe('')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(apiMock).toHaveBeenCalledTimes(3)
  })

  it('signs in without an account name, and switches the provider to xAI', async () => {
    vi.useFakeTimers()
    apiMock.mockResolvedValueOnce(started).mockResolvedValueOnce({ status: 'connected', account: null })
    const screen = useAiSettings()
    screen.provider.value = 'openai'
    screen.model.value = 'gpt-4o'
    await screen.startXaiSignIn()
    await vi.advanceTimersByTimeAsync(1000)
    expect(screen.saved.value).toBe('Signed in with xAI.')
    expect(screen.xaiOauthAccount.value).toBeNull()
    expect(screen.xaiOauthConnected.value).toBe(true)
    expect(screen.provider.value).toBe('xai')
    expect(screen.model.value).toBe('gpt-4o')
    expect(screen.xaiConnecting.value).toBe(false)
    expect(screen.xaiVerificationUri.value).toBe('')
  })

  it('waits five seconds when a pending poll does not say how long', async () => {
    vi.useFakeTimers()
    apiMock.mockResolvedValueOnce(started).mockResolvedValueOnce({ status: 'pending' }).mockResolvedValueOnce({ status: 'expired' })
    const screen = useAiSettings()
    await screen.startXaiSignIn()
    await vi.advanceTimersByTimeAsync(1000)
    expect(apiMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(4999)
    expect(apiMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(apiMock).toHaveBeenNthCalledWith(3, '/settings/ai/xai/poll', { method: 'POST', body: { pendingId: 'pend_1' } })
    expect(screen.xaiConnecting.value).toBe(false)
    expect(screen.xaiPollError.value).toBe('Sign-in with xAI did not finish.')
    expect(screen.saved.value).toBe('')
    expect(screen.xaiOauthConnected.value).toBe(false)
  })

  it('shows the server reason when sign-in stops, and a plain line when it does not say', async () => {
    vi.useFakeTimers()
    apiMock.mockResolvedValueOnce(started).mockResolvedValueOnce({ status: 'denied', message: 'That subscription cannot sign in.' })
    const screen = useAiSettings()
    await screen.startXaiSignIn()
    await vi.advanceTimersByTimeAsync(1000)
    expect(screen.xaiPollError.value).toBe('That subscription cannot sign in.')
    expect(screen.xaiConnecting.value).toBe(false)
    expect(screen.xaiUserCode.value).toBe('')

    apiMock.mockResolvedValueOnce(started).mockResolvedValueOnce({ status: 'error', message: '' })
    await screen.startXaiSignIn()
    await vi.advanceTimersByTimeAsync(1000)
    expect(screen.xaiPollError.value).toBe('Sign-in with xAI did not finish.')
    expect(screen.xaiOauthConnected.value).toBe(false)
  })

  it('shows the server message when starting or finishing sign-in fails, and a plain line for anything else', async () => {
    vi.useFakeTimers()
    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'Sign-in is off on this install.'))
    const screen = useAiSettings()
    screen.saved.value = 'Saved.'
    await screen.startXaiSignIn()
    expect(screen.xaiPollError.value).toBe('Sign-in is off on this install.')
    expect(screen.xaiConnecting.value).toBe(false)
    expect(screen.saved.value).toBe('')
    expect(screen.error.value).toBe('')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(apiMock).toHaveBeenCalledTimes(1)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.startXaiSignIn()
    expect(screen.xaiPollError.value).toBe('Could not start sign-in with xAI.')
    expect(screen.xaiConnecting.value).toBe(false)

    apiMock.mockResolvedValueOnce(started).mockRejectedValueOnce(new ApiError(410, 'gone', 'That code expired.'))
    await screen.startXaiSignIn()
    expect(screen.xaiConnecting.value).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(screen.xaiPollError.value).toBe('That code expired.')
    expect(screen.xaiConnecting.value).toBe(false)
    expect(screen.xaiUserCode.value).toBe('')

    apiMock.mockResolvedValueOnce(started).mockRejectedValueOnce(new Error('offline'))
    await screen.startXaiSignIn()
    await vi.advanceTimersByTimeAsync(1000)
    expect(screen.xaiPollError.value).toBe('Could not finish sign-in with xAI.')
    expect(screen.xaiConnecting.value).toBe(false)
    expect(screen.xaiOauthConnected.value).toBe(false)
  })

  it('cancels a sign-in locally even when the server does not, and does nothing without one', async () => {
    vi.useFakeTimers()
    apiMock.mockResolvedValueOnce(started).mockRejectedValueOnce(new ApiError(404, 'not_found', 'Already gone.'))
    const screen = useAiSettings()
    screen.xaiPollError.value = 'Earlier sign-in problem.'
    await screen.cancelXaiSignIn()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.xaiPollError.value).toBe('')
    expect(screen.xaiConnecting.value).toBe(false)

    await screen.startXaiSignIn()
    expect(screen.xaiConnecting.value).toBe(true)
    await screen.cancelXaiSignIn()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/ai/xai/cancel', { method: 'POST', body: { pendingId: 'pend_1' } })
    expect(screen.xaiConnecting.value).toBe(false)
    expect(screen.xaiUserCode.value).toBe('')
    expect(screen.xaiVerificationUri.value).toBe('')
    expect(screen.xaiPollError.value).toBe('')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(apiMock).toHaveBeenCalledTimes(2)

    apiMock.mockResolvedValueOnce(started).mockRejectedValueOnce(new Error('offline'))
    await screen.startXaiSignIn()
    await screen.cancelXaiSignIn()
    expect(screen.xaiConnecting.value).toBe(false)
    expect(screen.xaiPollError.value).toBe('')
    expect(apiMock).toHaveBeenLastCalledWith('/settings/ai/xai/cancel', { method: 'POST', body: { pendingId: 'pend_1' } })
  })

  it('disconnects xAI and clears the account', async () => {
    let resolveDisconnect: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveDisconnect = resolve }))
    const screen = useAiSettings()
    screen.xaiOauthConnected.value = true
    screen.xaiOauthAccount.value = 'ada@x.ai'
    screen.error.value = 'Earlier problem.'
    screen.xaiPollError.value = 'Earlier sign-in problem.'
    screen.saved.value = 'Saved.'

    const pending = screen.disconnectXai()
    await until(() => screen.xaiDisconnecting.value)
    expect(screen.error.value).toBe('')
    expect(screen.xaiPollError.value).toBe('')
    expect(screen.saved.value).toBe('Saved.')
    expect(apiMock).toHaveBeenCalledWith('/settings/ai/xai/disconnect', { method: 'POST', body: {} })
    resolveDisconnect({})
    await pending
    expect(screen.xaiOauthConnected.value).toBe(false)
    expect(screen.xaiOauthAccount.value).toBeNull()
    expect(screen.saved.value).toBe('Disconnected from xAI.')
    expect(screen.xaiDisconnecting.value).toBe(false)
    expect(screen.error.value).toBe('')
  })

  it('shows the server message when disconnecting fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'xAI did not disconnect.'))
    const screen = useAiSettings()
    screen.xaiOauthConnected.value = true
    screen.xaiOauthAccount.value = 'ada@x.ai'
    screen.saved.value = 'Saved.'
    await screen.disconnectXai()
    expect(screen.xaiPollError.value).toBe('xAI did not disconnect.')
    expect(screen.xaiOauthConnected.value).toBe(true)
    expect(screen.xaiOauthAccount.value).toBe('ada@x.ai')
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.error.value).toBe('')
    expect(screen.xaiDisconnecting.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.disconnectXai()
    expect(screen.xaiPollError.value).toBe('Could not disconnect xAI.')
    expect(screen.xaiOauthConnected.value).toBe(true)
    expect(screen.saved.value).toBe('Saved.')
    expect(screen.xaiDisconnecting.value).toBe(false)
  })

  it('does not schedule another poll if unmounted while an xAI poll request is in flight', async () => {
    vi.useFakeTimers()
    let resolvePoll: (value: unknown) => void = () => {}
    apiMock
      .mockResolvedValueOnce(started)
      .mockReturnValueOnce(new Promise((resolve) => { resolvePoll = resolve }))

    let screen!: ReturnType<typeof useAiSettings>
    const noop = () => {}
    const { createApp } = createRenderer<Record<string, unknown>, Record<string, unknown>>({
      patchProp: noop,
      insert: noop,
      remove: noop,
      createElement: () => ({}),
      createText: () => ({}),
      createComment: () => ({}),
      setText: noop,
      setElementText: noop,
      parentNode: () => null,
      nextSibling: () => null,
    })
    const app = createApp(defineComponent({
      setup() {
        screen = useAiSettings()
        return () => null
      },
    }))
    app.mount({})

    await screen.startXaiSignIn()
    expect(apiMock).toHaveBeenCalledTimes(1)

    // Advance timer to kick off the in-flight poll request.
    await vi.advanceTimersByTimeAsync(1000)
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/ai/xai/poll', { method: 'POST', body: { pendingId: 'pend_1' } })

    // Unmount while the poll request is still pending.
    app.unmount()

    // Now the in-flight poll resolves with status: 'pending'.
    resolvePoll({ status: 'pending', interval: 1 })
    await Promise.resolve()
    await Promise.resolve()

    // Advancing timers must not trigger any further polls.
    await vi.advanceTimersByTimeAsync(15_000)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })
})
