import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ActionInfo, AgentTokenItem, RulePreset } from '../app/utils/agents'
import { ApiError, api } from '../app/utils/api'
import { useAgentTokenList, type AgentTokenList, type AgentTokenPresets } from '../app/composables/useAgentTokens'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function token(over: Partial<AgentTokenItem> = {}): AgentTokenItem {
  return {
    id: 'agt_1',
    name: 'Night editor',
    prefix: 'sbt_abcd',
    access: 'draft',
    status: 'active',
    pausedReason: null,
    rules: [],
    limits: {},
    ipAllow: null,
    expiresAt: '2026-06-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    lastUsedAt: null,
    lastUsedIp: null,
    ...over,
  }
}

const preset: RulePreset = { key: 'safe', label: 'Safe', access: 'draft', description: 'Drafts only', rules: [] }
const action: ActionInfo = { key: 'page.write', label: 'Write pages' }
const night = token()
const spare = token({ id: 'agt_2', name: 'Reader', access: 'read', status: 'paused' })

function listPayload(over: Partial<AgentTokenList> = {}): AgentTokenList {
  return { tokens: [night], gatewayEnabled: true, allPaused: false, agentOrigin: 'https://agents.example', privateDoor: false, ...over }
}

function presetPayload(over: Partial<AgentTokenPresets> = {}): AgentTokenPresets {
  return { presets: [preset], actions: [action], ...over }
}

function screenOf() {
  const onMessage = vi.fn()
  const onError = vi.fn()
  return { list: useAgentTokenList(onMessage, onError), onMessage, onError }
}

function queueReload(over: Partial<AgentTokenList> = {}) {
  const loaded = listPayload(over)
  const presets = presetPayload()
  apiMock.mockResolvedValueOnce(loaded).mockResolvedValueOnce(presets)
  return { loaded, presets }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useAgentTokenList', () => {
  it('loads tokens and presets and stores the rows the server sent', async () => {
    const loaded = listPayload({ tokens: [night, spare], gatewayEnabled: false, allPaused: true, agentOrigin: 'https://agents.example', privateDoor: true })
    const presets = presetPayload()
    apiMock.mockResolvedValueOnce(loaded).mockResolvedValueOnce(presets)
    const { list, onMessage, onError } = screenOf()
    expect(list.loading.value).toBe(true)
    expect(list.pausing.value).toBe(false)
    expect(list.tokens.value).toEqual([])
    expect(list.gatewayEnabled.value).toBe(true)
    expect(list.allPaused.value).toBe(false)
    expect(list.agentOrigin.value).toBeNull()
    expect(list.privateDoor.value).toBe(false)
    expect(list.presets.value).toEqual([])
    expect(list.actions.value).toEqual([])

    await list.load()

    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/agent/tokens')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/agent/presets')
    expect(list.tokens.value).toEqual(loaded.tokens)
    expect(list.gatewayEnabled.value).toBe(false)
    expect(list.allPaused.value).toBe(true)
    expect(list.agentOrigin.value).toBe('https://agents.example')
    expect(list.privateDoor.value).toBe(true)
    expect(list.presets.value).toEqual(presets.presets)
    expect(list.actions.value).toEqual(presets.actions)
    expect(list.loading.value).toBe(false)
    expect(list.pausing.value).toBe(false)
    expect(onMessage).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it('treats a missing origin as none and a private door as on only when the server says true', async () => {
    const { list, onMessage, onError } = screenOf()
    const kept = [night]
    const keptPresets = [preset]
    const keptActions = [action]
    apiMock.mockResolvedValueOnce({ tokens: kept, gatewayEnabled: true, allPaused: false }).mockResolvedValueOnce({ presets: keptPresets, actions: keptActions })
    await list.load()
    expect(list.agentOrigin.value).toBeNull()
    expect(list.privateDoor.value).toBe(false)
    expect(list.tokens.value).toEqual(kept)
    expect(list.presets.value).toEqual(keptPresets)
    expect(list.actions.value).toEqual(keptActions)

    apiMock.mockResolvedValueOnce(listPayload({ agentOrigin: null, privateDoor: false, gatewayEnabled: false })).mockResolvedValueOnce(presetPayload())
    await list.load()
    expect(list.agentOrigin.value).toBeNull()
    expect(list.privateDoor.value).toBe(false)
    expect(list.gatewayEnabled.value).toBe(false)
    expect(list.loading.value).toBe(false)
    expect(onMessage).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it('stays loading until both requests finish, and keeps the previous rows until then', async () => {
    let resolveTokens: (value: AgentTokenList) => void = () => {}
    let resolvePresets: (value: AgentTokenPresets) => void = () => {}
    apiMock
      .mockReturnValueOnce(new Promise((resolve) => { resolveTokens = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolvePresets = resolve }))
    const { list, onMessage, onError } = screenOf()
    list.loading.value = false
    list.tokens.value = [spare]
    list.gatewayEnabled.value = false
    list.allPaused.value = true
    list.agentOrigin.value = 'https://old.example'
    list.privateDoor.value = true
    list.presets.value = []
    list.actions.value = []

    const pending = list.load()
    expect(list.loading.value).toBe(true)
    expect(list.tokens.value).toEqual([spare])
    expect(list.gatewayEnabled.value).toBe(false)
    expect(list.allPaused.value).toBe(true)
    expect(list.agentOrigin.value).toBe('https://old.example')
    expect(list.privateDoor.value).toBe(true)
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/agent/tokens')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/agent/presets')
    expect(onMessage).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()

    const loaded = listPayload({ tokens: [night] })
    resolveTokens(loaded)
    await Promise.resolve()
    expect(list.loading.value).toBe(true)
    expect(list.tokens.value).toEqual([spare])
    expect(list.agentOrigin.value).toBe('https://old.example')

    const presets = presetPayload({ actions: [action, { key: 'page.read', label: 'Read pages' }] })
    resolvePresets(presets)
    await pending
    expect(list.loading.value).toBe(false)
    expect(list.tokens.value).toEqual(loaded.tokens)
    expect(list.gatewayEnabled.value).toBe(true)
    expect(list.allPaused.value).toBe(false)
    expect(list.agentOrigin.value).toBe('https://agents.example')
    expect(list.privateDoor.value).toBe(false)
    expect(list.presets.value).toEqual(presets.presets)
    expect(list.actions.value).toEqual(presets.actions)
    expect(onError).not.toHaveBeenCalled()
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    const { list, onMessage, onError } = screenOf()
    list.tokens.value = [night]
    list.gatewayEnabled.value = false
    list.allPaused.value = true
    list.agentOrigin.value = 'https://agents.example'
    list.privateDoor.value = true
    list.presets.value = [preset]
    list.actions.value = [action]
    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Tokens are down.')).mockResolvedValueOnce(presetPayload())
    await list.load()
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/agent/tokens')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/agent/presets')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('Tokens are down.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(list.loading.value).toBe(false)
    expect(list.tokens.value).toEqual([night])
    expect(list.gatewayEnabled.value).toBe(false)
    expect(list.allPaused.value).toBe(true)
    expect(list.agentOrigin.value).toBe('https://agents.example')
    expect(list.privateDoor.value).toBe(true)
    expect(list.presets.value).toEqual([preset])
    expect(list.actions.value).toEqual([action])

    apiMock.mockResolvedValueOnce(listPayload({ tokens: [spare] })).mockRejectedValueOnce(new ApiError(503, 'unavailable', 'Presets are down.'))
    await list.load()
    expect(onError).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenLastCalledWith('Presets are down.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(list.loading.value).toBe(false)
    expect(list.tokens.value).toEqual([night])
    expect(list.presets.value).toEqual([preset])

    apiMock.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(presetPayload())
    await list.load()
    expect(onError).toHaveBeenCalledTimes(3)
    expect(onError).toHaveBeenLastCalledWith('Could not load tokens.')
    expect(list.loading.value).toBe(false)
    expect(list.tokens.value).toEqual([night])
    expect(list.gatewayEnabled.value).toBe(false)
    expect(list.pausing.value).toBe(false)
  })

  it('pauses every token, tells the screen, and reloads, then resumes the same way', async () => {
    const { list, onMessage, onError } = screenOf()
    list.loading.value = false
    list.tokens.value = [night]
    let resolvePause: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePause = resolve }))
    const pending = list.setAllPaused(true)
    expect(list.pausing.value).toBe(true)
    expect(list.loading.value).toBe(false)
    expect(list.tokens.value).toEqual([night])
    expect(onMessage).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/pause', { method: 'POST', body: { paused: true } })

    const paused = queueReload({ allPaused: true, tokens: [token({ status: 'paused' })] })
    resolvePause({})
    await pending
    expect(onMessage).toHaveBeenCalledTimes(1)
    expect(onMessage).toHaveBeenCalledWith('All agents are paused.')
    expect(onError).not.toHaveBeenCalled()
    expect(list.pausing.value).toBe(false)
    expect(list.loading.value).toBe(false)
    expect(list.allPaused.value).toBe(true)
    expect(list.tokens.value).toEqual(paused.loaded.tokens)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/agent/tokens')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/agent/presets')

    apiMock.mockResolvedValueOnce({})
    const running = queueReload({ allPaused: false, tokens: [night] })
    await list.setAllPaused(false)
    expect(apiMock).toHaveBeenNthCalledWith(4, '/agent/pause', { method: 'POST', body: { paused: false } })
    expect(apiMock).toHaveBeenNthCalledWith(5, '/agent/tokens')
    expect(apiMock).toHaveBeenNthCalledWith(6, '/agent/presets')
    expect(onMessage).toHaveBeenNthCalledWith(2, 'Agents are running again.')
    expect(onError).not.toHaveBeenCalled()
    expect(list.pausing.value).toBe(false)
    expect(list.loading.value).toBe(false)
    expect(list.allPaused.value).toBe(false)
    expect(list.tokens.value).toEqual(running.loaded.tokens)
  })

  it('posts the app-connections switch and keeps the value the server returns', async () => {
    const { list, onMessage } = screenOf()
    list.loading.value = false
    apiMock.mockResolvedValueOnce({})
    const closed = queueReload({ appConnections: false })
    await list.setAppConnections(false)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/agent/app-connections', { method: 'POST', body: { enabled: false, reason: 'Changed in Settings, Agents.' } })
    expect(onMessage).toHaveBeenCalledWith('AI apps cannot connect to this site.')
    expect(list.appConnections.value).toBe(false)
    expect(list.switching.value).toBe(false)
    expect(closed.loaded.appConnections).toBe(false)
  })

  it('shows the server message when pausing fails, and a plain line for anything else', async () => {
    const { list, onMessage, onError } = screenOf()
    list.loading.value = false
    list.tokens.value = [night]
    list.allPaused.value = false
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'Already changing.'))
    await list.setAllPaused(true)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/pause', { method: 'POST', body: { paused: true } })
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('Already changing.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(list.pausing.value).toBe(false)
    expect(list.loading.value).toBe(false)
    expect(list.tokens.value).toEqual([night])
    expect(list.allPaused.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await list.setAllPaused(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenLastCalledWith('/agent/pause', { method: 'POST', body: { paused: false } })
    expect(onError).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenLastCalledWith('Could not change that.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(list.pausing.value).toBe(false)
    expect(list.loading.value).toBe(false)
    expect(list.tokens.value).toEqual([night])
    expect(list.allPaused.value).toBe(false)
  })

  it('pauses one token or resumes it, tells the screen, and reloads', async () => {
    const { list, onMessage, onError } = screenOf()
    list.loading.value = false
    list.pausing.value = false
    let resolvePatch: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePatch = resolve }))
    const pending = list.setStatus(night, 'paused')
    expect(list.pausing.value).toBe(false)
    expect(list.loading.value).toBe(false)
    expect(onMessage).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens/agt_1', { method: 'PATCH', body: { status: 'paused' } })

    const paused = queueReload({ tokens: [token({ status: 'paused' })] })
    resolvePatch({})
    await pending
    expect(onMessage).toHaveBeenCalledTimes(1)
    expect(onMessage).toHaveBeenCalledWith('Paused "Night editor".')
    expect(onError).not.toHaveBeenCalled()
    expect(list.pausing.value).toBe(false)
    expect(list.loading.value).toBe(false)
    expect(list.tokens.value).toEqual(paused.loaded.tokens)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/agent/tokens')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/agent/presets')

    apiMock.mockResolvedValueOnce({})
    const active = queueReload({ tokens: [night] })
    await list.setStatus(spare, 'active')
    expect(apiMock).toHaveBeenNthCalledWith(4, '/agent/tokens/agt_2', { method: 'PATCH', body: { status: 'active' } })
    expect(onMessage).toHaveBeenNthCalledWith(2, '"Reader" is active again.')
    expect(onError).not.toHaveBeenCalled()
    expect(list.pausing.value).toBe(false)
    expect(list.tokens.value).toEqual(active.loaded.tokens)
    expect(list.loading.value).toBe(false)
  })

  it('shows the server message when a status change fails, and a plain line for anything else', async () => {
    const { list, onMessage, onError } = screenOf()
    list.loading.value = false
    list.tokens.value = [night]
    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That token is gone.'))
    await list.setStatus(night, 'paused')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens/agt_1', { method: 'PATCH', body: { status: 'paused' } })
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('That token is gone.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(list.pausing.value).toBe(false)
    expect(list.loading.value).toBe(false)
    expect(list.tokens.value).toEqual([night])

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await list.setStatus(night, 'active')
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens/agt_1', { method: 'PATCH', body: { status: 'active' } })
    expect(onError).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenLastCalledWith('Could not change that token.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(list.tokens.value).toEqual([night])
    expect(list.loading.value).toBe(false)
    expect(list.pausing.value).toBe(false)
  })

  it('revokes a token, tells the screen, and reloads', async () => {
    const { list, onMessage, onError } = screenOf()
    list.loading.value = false
    list.tokens.value = [night, spare]
    let resolveRevoke: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveRevoke = resolve }))
    const pending = list.revoke(night)
    expect(list.pausing.value).toBe(false)
    expect(list.loading.value).toBe(false)
    expect(list.tokens.value).toEqual([night, spare])
    expect(onMessage).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens/agt_1', { method: 'DELETE' })

    const next = queueReload({ tokens: [token({ status: 'revoked' })] })
    resolveRevoke({})
    await pending
    expect(onMessage).toHaveBeenCalledTimes(1)
    expect(onMessage).toHaveBeenCalledWith('Revoked "Night editor".')
    expect(onError).not.toHaveBeenCalled()
    expect(list.pausing.value).toBe(false)
    expect(list.loading.value).toBe(false)
    expect(list.tokens.value).toEqual(next.loaded.tokens)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/agent/tokens')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/agent/presets')
  })

  it('shows the server message when a revoke fails, and a plain line for anything else', async () => {
    const { list, onMessage, onError } = screenOf()
    list.loading.value = false
    list.tokens.value = [night]
    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That token is already gone.'))
    await list.revoke(night)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens/agt_1', { method: 'DELETE' })
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('That token is already gone.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(list.tokens.value).toEqual([night])
    expect(list.loading.value).toBe(false)
    expect(list.pausing.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await list.revoke(spare)
    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens/agt_2', { method: 'DELETE' })
    expect(onError).toHaveBeenCalledTimes(2)
    expect(onError).toHaveBeenLastCalledWith('Could not revoke it.')
    expect(onMessage).not.toHaveBeenCalled()
    expect(list.tokens.value).toEqual([night])
    expect(list.loading.value).toBe(false)
  })

  it('reports the success line, then the load error, when the reload after an action fails', async () => {
    const { list, onMessage, onError } = screenOf()
    list.loading.value = false
    list.tokens.value = [night]
    list.allPaused.value = false
    apiMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiError(500, 'internal', 'Tokens are down.')).mockResolvedValueOnce(presetPayload())
    await list.revoke(night)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/agent/tokens/agt_1', { method: 'DELETE' })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/agent/tokens')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/agent/presets')
    expect(onMessage).toHaveBeenCalledTimes(1)
    expect(onMessage).toHaveBeenCalledWith('Revoked "Night editor".')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('Tokens are down.')
    expect(onMessage.mock.invocationCallOrder[0]).toBeLessThan(onError.mock.invocationCallOrder[0]!)
    expect(list.loading.value).toBe(false)
    expect(list.pausing.value).toBe(false)
    expect(list.tokens.value).toEqual([night])
    expect(list.allPaused.value).toBe(false)
  })
})
