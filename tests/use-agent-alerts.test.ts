import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useAgentAlerts, type AgentAlertsHook } from '../app/composables/useAgentAlerts'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const allEvents = [
  { key: 'published', label: 'An agent published a change (or an admin undid one)' },
  { key: 'blocked', label: 'An agent tried something it may not do (a deny rule, no permission)' },
  { key: 'token_paused', label: 'A token was paused automatically after repeated blocked attempts' },
]

function hook(over: Partial<AgentAlertsHook> = {}): AgentAlertsHook {
  return {
    url: 'https://hooks.example.org/agent-alerts',
    events: ['published'],
    secretSet: true,
    allEvents,
    ...over,
  }
}

function screenOf() {
  const onMessage = vi.fn()
  const onError = vi.fn()
  return { alerts: useAgentAlerts(onMessage, onError), onMessage, onError }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useAgentAlerts', () => {
  it('starts blank and fills the form from the webhook', async () => {
    const loaded = hook()
    apiMock.mockResolvedValueOnce(loaded)
    const { alerts, onMessage, onError } = screenOf()
    expect(alerts.loading.value).toBe(true)
    expect(alerts.saving.value).toBe(false)
    expect(alerts.hook.value).toBeNull()
    expect(alerts.view.value).toEqual({ url: null, events: [], secretSet: false, allEvents: [], volumeAlerts: [] })
    expect(alerts.url.value).toBe('')
    expect(alerts.events.value).toEqual([])
    expect(alerts.secret.value).toBe('')
    expect(alerts.clearSecret.value).toBe(false)

    await alerts.load()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/webhook')
    expect(alerts.hook.value).toEqual(loaded)
    expect(alerts.view.value).toBe(alerts.hook.value)
    expect(alerts.url.value).toBe('https://hooks.example.org/agent-alerts')
    expect(alerts.events.value).toEqual(['published'])
    expect(alerts.events.value).not.toBe(loaded.events)
    expect(alerts.loading.value).toBe(false)
    expect(alerts.saving.value).toBe(false)
    expect(alerts.secret.value).toBe('')
    expect(alerts.clearSecret.value).toBe(false)
    expect(onMessage).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it('uses an empty address when the webhook has none, and keeps a secret already typed', async () => {
    const loaded = hook({ url: null, events: [], secretSet: false })
    apiMock.mockResolvedValueOnce(loaded)
    const { alerts, onMessage, onError } = screenOf()
    alerts.secret.value = 'already-typed'
    alerts.clearSecret.value = true
    alerts.url.value = 'leave-until-load'
    await alerts.load()
    expect(apiMock).toHaveBeenCalledWith('/agent/webhook')
    expect(alerts.url.value).toBe('')
    expect(alerts.events.value).toEqual([])
    expect(alerts.events.value).not.toBe(loaded.events)
    expect(alerts.secret.value).toBe('already-typed')
    expect(alerts.clearSecret.value).toBe(true)
    expect(alerts.hook.value).toEqual(loaded)
    expect(alerts.view.value).toBe(alerts.hook.value)
    expect(alerts.loading.value).toBe(false)
    expect(onMessage).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it('stays loading until the webhook returns, and keeps the form until then', async () => {
    let resolveLoad: (value: AgentAlertsHook) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const { alerts, onMessage, onError } = screenOf()
    alerts.loading.value = false
    alerts.hook.value = hook({ url: 'https://old.example/hook', events: ['blocked'] })
    alerts.url.value = 'https://old.example/hook'
    alerts.events.value = ['blocked']
    alerts.secret.value = 'typed'

    const pending = alerts.load()
    expect(alerts.loading.value).toBe(true)
    expect(alerts.hook.value?.url).toBe('https://old.example/hook')
    expect(alerts.url.value).toBe('https://old.example/hook')
    expect(alerts.events.value).toEqual(['blocked'])
    expect(alerts.secret.value).toBe('typed')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/webhook')
    expect(onMessage).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()

    const loaded = hook({ events: ['token_paused'] })
    resolveLoad(loaded)
    await pending
    expect(alerts.loading.value).toBe(false)
    expect(alerts.hook.value).toEqual(loaded)
    expect(alerts.url.value).toBe(loaded.url)
    expect(alerts.events.value).toEqual(['token_paused'])
    expect(alerts.events.value).not.toBe(loaded.events)
    expect(alerts.secret.value).toBe('typed')
    expect(onError).not.toHaveBeenCalled()
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    const { alerts, onMessage, onError } = screenOf()
    const before = hook()
    alerts.hook.value = before
    alerts.url.value = 'https://hooks.example.org/agent-alerts'
    alerts.events.value = ['published']
    alerts.secret.value = 'typed'
    alerts.clearSecret.value = true
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))
    await alerts.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/webhook')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('Sign in again.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(alerts.loading.value).toBe(false)
    expect(alerts.hook.value).toEqual(before)
    expect(alerts.url.value).toBe('https://hooks.example.org/agent-alerts')
    expect(alerts.events.value).toEqual(['published'])
    expect(alerts.secret.value).toBe('typed')
    expect(alerts.clearSecret.value).toBe(true)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await alerts.load()
    expect(onError).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenLastCalledWith('Could not load alert settings.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(alerts.loading.value).toBe(false)
    expect(alerts.hook.value).toEqual(before)
    expect(alerts.url.value).toBe('https://hooks.example.org/agent-alerts')
    expect(alerts.secret.value).toBe('typed')
  })

  it('saves a trimmed address, the chosen events, and a new secret', async () => {
    const saved = hook({ url: 'https://hooks.example.org/normalized', events: ['token_paused'], secretSet: true })
    let resolveSave: (value: AgentAlertsHook) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))
    const { alerts, onMessage, onError } = screenOf()
    alerts.loading.value = false
    alerts.url.value = '  https://hooks.example.org/agent-alerts  '
    alerts.events.value = ['published', 'blocked']
    alerts.secret.value = 'new-secret'
    alerts.clearSecret.value = true
    const before = hook({ url: 'https://old.example/hook', secretSet: false, events: [] })
    alerts.hook.value = before

    const pending = alerts.save()
    expect(alerts.saving.value).toBe(true)
    expect(alerts.loading.value).toBe(false)
    expect(alerts.secret.value).toBe('new-secret')
    expect(alerts.clearSecret.value).toBe(true)
    expect(alerts.hook.value).toEqual(before)
    expect(onMessage).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/webhook', {
      method: 'PUT',
      body: { url: 'https://hooks.example.org/agent-alerts', events: ['published', 'blocked'], secret: 'new-secret' },
    })

    resolveSave(saved)
    await pending
    expect(alerts.saving.value).toBe(false)
    expect(alerts.loading.value).toBe(false)
    expect(alerts.hook.value).toEqual(saved)
    expect(alerts.view.value).toBe(alerts.hook.value)
    expect(alerts.secret.value).toBe('')
    expect(alerts.clearSecret.value).toBe(false)
    expect(alerts.url.value).toBe('  https://hooks.example.org/agent-alerts  ')
    expect(alerts.events.value).toEqual(['published', 'blocked'])
    expect(onMessage).toHaveBeenCalledTimes(1)
    expect(onMessage).toHaveBeenCalledWith('Alert settings saved.')
    expect(onError).not.toHaveBeenCalled()
  })

  it('sends null to clear the secret, omits it when it stays, and says alerts are off for an empty address', async () => {
    const { alerts, onMessage, onError } = screenOf()
    alerts.url.value = '   '
    alerts.events.value = []
    alerts.secret.value = ''
    alerts.clearSecret.value = true
    apiMock.mockResolvedValueOnce(hook({ url: '', events: [], secretSet: false }))
    await alerts.save()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/webhook', {
      method: 'PUT',
      body: { url: null, events: [], secret: null },
    })
    expect(onMessage).toHaveBeenCalledTimes(1)
    expect(onMessage).toHaveBeenCalledWith('Alerts are off.')
    expect(onError).not.toHaveBeenCalled()
    expect(alerts.saving.value).toBe(false)
    expect(alerts.clearSecret.value).toBe(false)
    expect(alerts.secret.value).toBe('')
    expect(alerts.url.value).toBe('   ')

    alerts.url.value = 'https://hooks.example.org/agent-alerts'
    alerts.events.value = ['blocked']
    alerts.secret.value = ''
    alerts.clearSecret.value = false
    apiMock.mockResolvedValueOnce(hook({ url: null, events: ['blocked'], secretSet: true }))
    await alerts.save()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/webhook', {
      method: 'PUT',
      body: { url: 'https://hooks.example.org/agent-alerts', events: ['blocked'] },
    })
    expect(onMessage).toHaveBeenLastCalledWith('Alerts are off.')
    expect(onError).not.toHaveBeenCalled()
    expect(alerts.hook.value?.url).toBeNull()
    expect(alerts.events.value).toEqual(['blocked'])
    expect(alerts.clearSecret.value).toBe(false)
    expect(alerts.saving.value).toBe(false)
  })

  it('shows the server message when saving fails, and a plain line for anything else', async () => {
    const { alerts, onMessage, onError } = screenOf()
    const before = hook()
    alerts.hook.value = before
    alerts.url.value = 'https://hooks.example.org/agent-alerts'
    alerts.events.value = ['published']
    alerts.secret.value = 'new-secret'
    alerts.clearSecret.value = true
    alerts.loading.value = false
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That address is not public.'))
    await alerts.save()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/webhook', {
      method: 'PUT',
      body: { url: 'https://hooks.example.org/agent-alerts', events: ['published'], secret: 'new-secret' },
    })
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('That address is not public.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(alerts.saving.value).toBe(false)
    expect(alerts.loading.value).toBe(false)
    expect(alerts.hook.value).toEqual(before)
    expect(alerts.secret.value).toBe('new-secret')
    expect(alerts.clearSecret.value).toBe(true)
    expect(alerts.url.value).toBe('https://hooks.example.org/agent-alerts')
    expect(alerts.events.value).toEqual(['published'])

    alerts.secret.value = ''
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await alerts.save()
    expect(onError).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenLastCalledWith('Could not save alert settings.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(alerts.saving.value).toBe(false)
    expect(alerts.hook.value).toEqual(before)
    expect(alerts.secret.value).toBe('')
    expect(alerts.clearSecret.value).toBe(true)
    expect(apiMock).toHaveBeenLastCalledWith('/agent/webhook', {
      method: 'PUT',
      body: { url: 'https://hooks.example.org/agent-alerts', events: ['published'], secret: null },
    })
  })

  it('posts a test alert and leaves the form as it is', async () => {
    let resolveTest: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveTest = resolve }))
    const { alerts, onMessage, onError } = screenOf()
    const before = hook()
    alerts.hook.value = before
    alerts.url.value = 'https://hooks.example.org/agent-alerts'
    alerts.events.value = ['published']
    alerts.secret.value = 'typed'
    alerts.clearSecret.value = true
    alerts.loading.value = false

    const pending = alerts.sendTest()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/webhook/test', { method: 'POST', body: {} })
    expect(onMessage).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
    expect(alerts.saving.value).toBe(false)
    expect(alerts.loading.value).toBe(false)
    expect(alerts.hook.value).toEqual(before)

    resolveTest({})
    await pending
    expect(onMessage).toHaveBeenCalledTimes(1)
    expect(onMessage).toHaveBeenCalledWith('A test alert is on its way. It can take a few seconds.')
    expect(onError).not.toHaveBeenCalled()
    expect(alerts.hook.value).toEqual(before)
    expect(alerts.url.value).toBe('https://hooks.example.org/agent-alerts')
    expect(alerts.events.value).toEqual(['published'])
    expect(alerts.secret.value).toBe('typed')
    expect(alerts.clearSecret.value).toBe(true)
    expect(alerts.saving.value).toBe(false)
    expect(alerts.loading.value).toBe(false)
  })

  it('shows the server message when a test fails, and a plain line for anything else', async () => {
    const { alerts, onMessage, onError } = screenOf()
    const before = hook()
    alerts.hook.value = before
    alerts.url.value = 'https://hooks.example.org/agent-alerts'
    alerts.secret.value = 'typed'
    apiMock.mockRejectedValueOnce(new ApiError(400, 'invalid', 'Save an address before sending a test.'))
    await alerts.sendTest()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/webhook/test', { method: 'POST', body: {} })
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('Save an address before sending a test.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(alerts.hook.value).toEqual(before)
    expect(alerts.secret.value).toBe('typed')
    expect(alerts.saving.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await alerts.sendTest()
    expect(onError).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenLastCalledWith('Could not send a test.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(alerts.hook.value).toEqual(before)
    expect(alerts.url.value).toBe('https://hooks.example.org/agent-alerts')
    expect(alerts.saving.value).toBe(false)
    expect(alerts.loading.value).toBe(true)
  })

  it('turns an event on once, and off, without a request', () => {
    const { alerts, onMessage, onError } = screenOf()
    alerts.events.value = ['published']
    alerts.toggle('published', true)
    expect(alerts.events.value).toEqual(['published'])
    alerts.toggle('blocked', true)
    expect(alerts.events.value).toEqual(['published', 'blocked'])
    alerts.toggle('published', false)
    expect(alerts.events.value).toEqual(['blocked'])
    alerts.toggle('missing', false)
    expect(alerts.events.value).toEqual(['blocked'])
    expect(apiMock).not.toHaveBeenCalled()
    expect(onMessage).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })
})
