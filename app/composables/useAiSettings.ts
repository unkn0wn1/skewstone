import { computed, getCurrentInstance, onBeforeUnmount, ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { SettingsPayload } from '../utils/settings'
import { penceToPounds, poundsToPence } from '#shared/ai-pricing'
import { CURATED_XAI_MODELS, DEFAULT_XAI_MODEL, LEGACY_DEFAULT_MODELS, PROVIDER_DEFAULT_MODELS } from '#shared/ai-models'
import type { SiteSettings } from '#shared/settings'

const SWAPPABLE_MODELS = new Set<string>([...Object.values(PROVIDER_DEFAULT_MODELS), ...LEGACY_DEFAULT_MODELS, ...CURATED_XAI_MODELS])

interface XaiStart {
  pendingId: string
  userCode: string
  verificationUri: string
  verificationUriComplete: string | null
  expiresIn: number
  interval: number
}

interface XaiPoll {
  status: 'pending' | 'connected' | 'expired' | 'denied' | 'error'
  interval?: number
  account?: string | null
  message?: string
}

function newState() {
  return {
    loading: ref(true),
    saving: ref(false),
    testing: ref(false),
    error: ref(''),
    saved: ref(''),
    testResult: ref(''),
    testError: ref(''),
    keySet: ref(false),
    keyValue: ref(''),
    enabled: ref(false),
    provider: ref<SiteSettings['ai']['provider']>('xai'),
    baseUrl: ref(''),
    model: ref(DEFAULT_XAI_MODEL),
    modelIds: ref<string[]>([...CURATED_XAI_MODELS]),
    modelSource: ref<'live' | 'curated'>('curated'),
    smallModel: ref(''),
    monthlyPounds: ref('20'),
    sessionPounds: ref('2'),
    requestPounds: ref('0.50'),
    monthUsedPounds: ref<number | null>(null),
    aiAvailable: ref(false),
    xaiOauthEnabled: ref(false),
    xaiOauthConnected: ref(false),
    xaiOauthAccount: ref<string | null>(null),
    xaiConnecting: ref(false),
    xaiDisconnecting: ref(false),
    xaiPendingId: ref(''),
    xaiUserCode: ref(''),
    xaiVerificationUri: ref(''),
    xaiVerificationUriComplete: ref<string | null>(null),
    xaiExpiresAt: ref(0),
    xaiPollError: ref(''),
    pollTimer: null as ReturnType<typeof setTimeout> | null,
    disposed: false,
  }
}

type State = ReturnType<typeof newState>

function poundsField(value: string, label: string): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label} must be a number in pounds, like 20 or 0.50.`)
  const pence = poundsToPence(n)
  if (pence > 1_000_000) throw new Error(`${label} can be at most £10,000.`)
  return pence
}

async function loadModels(state: State) {
  if (state.provider.value !== 'xai') return
  try {
    const data = await api<{ source: 'live' | 'curated'; models: { id: string }[] }>('/settings/ai/models')
    state.modelSource.value = data.source
    const ids = data.models.map((item) => item.id)
    if (state.model.value && !ids.includes(state.model.value)) ids.push(state.model.value)
    state.modelIds.value = ids
  } catch {
    state.modelSource.value = 'curated'
    const ids: string[] = [...CURATED_XAI_MODELS]
    if (state.model.value && !ids.includes(state.model.value)) ids.push(state.model.value)
    state.modelIds.value = ids
  }
}

async function refreshAiStatus(state: State) {
  try {
    const status = await api<{ available?: boolean; caps?: { monthUsedPence: number } }>('/ai/status')
    state.monthUsedPounds.value = status.caps ? penceToPounds(status.caps.monthUsedPence) : null
    state.aiAvailable.value = status.available === true
  } catch {
    state.monthUsedPounds.value = null
    state.aiAvailable.value = false
  }
}

async function load(state: State) {
  state.loading.value = true
  state.error.value = ''
  try {
    const data = await api<SettingsPayload>('/settings')
    const ai = data.settings.ai
    state.enabled.value = ai.enabled
    state.provider.value = ai.provider
    state.baseUrl.value = ai.baseUrl ?? ''
    state.model.value = ai.model
    state.smallModel.value = ai.smallModel ?? ''
    state.monthlyPounds.value = String(penceToPounds(ai.monthlyCapPence))
    state.sessionPounds.value = String(penceToPounds(ai.sessionCapPence))
    state.requestPounds.value = String(penceToPounds(ai.requestCapPence))
    state.keySet.value = !!data.secretsSet.ai_api_key
    state.keyValue.value = ''
    state.xaiOauthEnabled.value = !!data.xaiOauth?.enabled
    state.xaiOauthConnected.value = !!data.xaiOauth?.connected
    state.xaiOauthAccount.value = data.xaiOauth?.account ?? null
    await loadModels(state)
  } catch (err) {
    state.error.value = err instanceof ApiError ? err.message : 'Could not load settings.'
  }
  await refreshAiStatus(state)
  state.loading.value = false
}

function onProviderChange(state: State, value: string) {
  const next = value as SiteSettings['ai']['provider']
  if (!state.model.value.trim() || SWAPPABLE_MODELS.has(state.model.value)) {
    state.model.value = PROVIDER_DEFAULT_MODELS[next] ?? state.model.value
  }
  state.provider.value = next
  if (next !== 'custom') state.baseUrl.value = ''
  if (next === 'xai') void loadModels(state)
}

async function save(state: State) {
  state.error.value = ''
  state.saved.value = ''
  state.testResult.value = ''
  state.testError.value = ''
  let monthlyCapPence: number
  let sessionCapPence: number
  let requestCapPence: number
  try {
    monthlyCapPence = poundsField(state.monthlyPounds.value, 'The monthly cap')
    sessionCapPence = poundsField(state.sessionPounds.value, 'The session cap')
    requestCapPence = poundsField(state.requestPounds.value, 'The request cap')
  } catch (err) {
    state.error.value = err instanceof Error ? err.message : 'Check the caps and try again.'
    return
  }
  if (state.provider.value === 'custom' && !state.baseUrl.value.trim()) {
    state.error.value = 'A custom provider needs a base URL, like http://localhost:11434/v1.'
    return
  }
  if (!state.model.value.trim()) {
    state.error.value = 'Choose a model.'
    return
  }
  state.saving.value = true
  try {
    const nextBaseUrl = state.provider.value === 'custom' ? (state.baseUrl.value.trim() || null) : null
    const updated = await api<Partial<SettingsPayload>>('/settings', {
      method: 'PATCH',
      body: {
        ai: {
          enabled: state.enabled.value,
          provider: state.provider.value,
          baseUrl: nextBaseUrl,
          model: state.model.value.trim(),
          smallModel: state.smallModel.value.trim() || null,
          monthlyCapPence,
          sessionCapPence,
          requestCapPence,
        },
      },
    })
    if (updated?.secretsSet && typeof updated.secretsSet.ai_api_key === 'boolean') {
      state.keySet.value = updated.secretsSet.ai_api_key
    }
    if (state.keyValue.value.trim()) {
      await api('/settings/secrets/ai_api_key', { method: 'PUT', body: { value: state.keyValue.value.trim() } })
      state.keySet.value = true
      state.keyValue.value = ''
    }
    state.saved.value = 'Saved.'
    if (state.provider.value === 'xai') await loadModels(state)
  } catch (err) {
    state.error.value = err instanceof ApiError ? err.message : 'Could not save those settings.'
  } finally {
    state.saving.value = false
  }
}

async function testConnection(state: State) {
  state.testResult.value = ''
  state.testError.value = ''
  state.error.value = ''
  await save(state)
  if (state.error.value) return
  state.testing.value = true
  try {
    const result = await api<{ ok: true; model: string; reply: string }>('/settings/ai/test', { method: 'POST', body: {} })
    state.testResult.value = `Connected. ${result.model} replied: “${result.reply}”.`
  } catch (err) {
    state.testError.value = err instanceof ApiError ? err.message : "The assistant isn't available right now. Everything else works as normal."
  } finally {
    state.testing.value = false
  }
}

function clearPoll(state: State) {
  if (state.pollTimer) {
    clearTimeout(state.pollTimer)
    state.pollTimer = null
  }
}

function resetDeviceFlow(state: State) {
  clearPoll(state)
  state.xaiConnecting.value = false
  state.xaiPendingId.value = ''
  state.xaiUserCode.value = ''
  state.xaiVerificationUri.value = ''
  state.xaiVerificationUriComplete.value = null
  state.xaiExpiresAt.value = 0
}

async function startXaiSignIn(state: State) {
  state.xaiPollError.value = ''
  state.error.value = ''
  state.saved.value = ''
  try {
    const data = await api<XaiStart>('/settings/ai/xai/start', { method: 'POST', body: {} })
    if (state.disposed) return
    state.xaiPendingId.value = data.pendingId
    state.xaiUserCode.value = data.userCode
    state.xaiVerificationUri.value = data.verificationUri
    state.xaiVerificationUriComplete.value = data.verificationUriComplete
    state.xaiExpiresAt.value = Date.now() + data.expiresIn * 1000
    state.xaiConnecting.value = true
    schedulePoll(state, data.interval)
  } catch (err) {
    if (state.disposed) return
    state.xaiPollError.value = err instanceof ApiError ? err.message : 'Could not start sign-in with xAI.'
  }
}

function schedulePoll(state: State, interval: number) {
  clearPoll(state)
  if (state.disposed) return
  state.pollTimer = setTimeout(() => void pollXaiSignIn(state), Math.max(1, interval) * 1000)
}

async function pollXaiSignIn(state: State) {
  if (state.disposed || !state.xaiPendingId.value) return
  try {
    const data = await api<XaiPoll>('/settings/ai/xai/poll', { method: 'POST', body: { pendingId: state.xaiPendingId.value } })
    if (state.disposed) return
    if (data.status === 'pending') {
      schedulePoll(state, data.interval ?? 5)
      return
    }
    if (data.status === 'connected') {
      resetDeviceFlow(state)
      state.xaiOauthConnected.value = true
      state.xaiOauthAccount.value = data.account ?? null
      if (state.provider.value !== 'xai') state.provider.value = 'xai'
      state.saved.value = data.account ? `Signed in with xAI as ${data.account}.` : 'Signed in with xAI.'
      return
    }
    resetDeviceFlow(state)
    state.xaiPollError.value = data.message || 'Sign-in with xAI did not finish.'
  } catch (err) {
    if (state.disposed) return
    resetDeviceFlow(state)
    state.xaiPollError.value = err instanceof ApiError ? err.message : 'Could not finish sign-in with xAI.'
  }
}

async function cancelXaiSignIn(state: State) {
  const pendingId = state.xaiPendingId.value
  resetDeviceFlow(state)
  state.xaiPollError.value = ''
  if (!pendingId) return
  try {
    await api('/settings/ai/xai/cancel', { method: 'POST', body: { pendingId } })
  } catch {
    // Already cancelled locally.
  }
}

async function disconnectXai(state: State) {
  state.xaiDisconnecting.value = true
  state.xaiPollError.value = ''
  state.error.value = ''
  try {
    await api('/settings/ai/xai/disconnect', { method: 'POST', body: {} })
    state.xaiOauthConnected.value = false
    state.xaiOauthAccount.value = null
    state.saved.value = 'Disconnected from xAI.'
  } catch (err) {
    state.xaiPollError.value = err instanceof ApiError ? err.message : 'Could not disconnect xAI.'
  } finally {
    state.xaiDisconnecting.value = false
  }
}

export function useAiSettings() {
  const state = newState()
  const modelOptions = computed(() => {
    const ids = [...state.modelIds.value]
    if (state.model.value && !ids.includes(state.model.value)) ids.push(state.model.value)
    return ids.map((id) => ({ value: id, name: id }))
  })
  if (getCurrentInstance()) {
    onBeforeUnmount(() => {
      state.disposed = true
      clearPoll(state)
    })
  }
  return {
    loading: state.loading,
    saving: state.saving,
    testing: state.testing,
    error: state.error,
    saved: state.saved,
    testResult: state.testResult,
    testError: state.testError,
    keySet: state.keySet,
    keyValue: state.keyValue,
    enabled: state.enabled,
    provider: state.provider,
    baseUrl: state.baseUrl,
    model: state.model,
    modelOptions,
    modelSource: state.modelSource,
    smallModel: state.smallModel,
    monthlyPounds: state.monthlyPounds,
    sessionPounds: state.sessionPounds,
    requestPounds: state.requestPounds,
    monthUsedPounds: state.monthUsedPounds,
    aiAvailable: state.aiAvailable,
    xaiOauthEnabled: state.xaiOauthEnabled,
    xaiOauthConnected: state.xaiOauthConnected,
    xaiOauthAccount: state.xaiOauthAccount,
    xaiConnecting: state.xaiConnecting,
    xaiDisconnecting: state.xaiDisconnecting,
    xaiUserCode: state.xaiUserCode,
    xaiVerificationUri: state.xaiVerificationUri,
    xaiVerificationUriComplete: state.xaiVerificationUriComplete,
    xaiPollError: state.xaiPollError,
    load: () => load(state),
    refreshStatus: () => refreshAiStatus(state),
    save: () => save(state),
    testConnection: () => testConnection(state),
    onProviderChange: (value: string) => onProviderChange(state, value),
    startXaiSignIn: () => startXaiSignIn(state),
    cancelXaiSignIn: () => cancelXaiSignIn(state),
    disconnectXai: () => disconnectXai(state),
  }
}
