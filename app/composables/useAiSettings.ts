import { computed, getCurrentInstance, onBeforeUnmount, ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { SettingsPayload } from '../utils/settings'
import { penceToPounds, poundsToPence } from '#shared/ai-pricing'
import {
  CURATED_GEMINI_MODELS,
  CURATED_XAI_MODELS,
  DEFAULT_XAI_MODEL,
  LEGACY_DEFAULT_MODELS,
  PROVIDER_DEFAULT_MODELS,
} from '#shared/ai-models'
import type { SiteSettings } from '#shared/settings'
import {
  cancelXaiSignInAction,
  clearXaiPoll,
  disconnectXaiAction,
  startXaiSignInAction,
} from './ai-xai-oauth'

export const GEMINI_CUSTOM_SENTINEL = '__custom__'

const CURATED_GEMINI_SET = new Set<string>(CURATED_GEMINI_MODELS)
const SWAPPABLE_MODELS = new Set<string>([
  ...Object.values(PROVIDER_DEFAULT_MODELS),
  ...LEGACY_DEFAULT_MODELS,
  ...CURATED_XAI_MODELS,
  ...CURATED_GEMINI_MODELS,
])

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
    geminiLiveIds: ref<string[]>([]),
    geminiCustomMode: ref(false),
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

function syncGeminiCustomMode(state: State) {
  if (state.provider.value !== 'gemini') {
    state.geminiCustomMode.value = false
    return
  }
  const current = state.model.value.trim()
  if (!current) return
  const known = new Set<string>([...CURATED_GEMINI_MODELS, ...state.geminiLiveIds.value])
  state.geminiCustomMode.value = !known.has(current)
}

async function loadModels(state: State) {
  const provider = state.provider.value
  if (provider !== 'xai' && provider !== 'gemini') return
  const path = provider === 'gemini' ? '/settings/ai/models?provider=gemini' : '/settings/ai/models'
  try {
    const data = await api<{ source: 'live' | 'curated'; models: { id: string }[] }>(path)
    state.modelSource.value = data.source
    const ids = data.models.map((item) => item.id)
    if (provider === 'gemini') {
      state.geminiLiveIds.value = data.source === 'live' ? ids.filter((id) => !CURATED_GEMINI_SET.has(id)) : []
      syncGeminiCustomMode(state)
      return
    }
    if (state.model.value && !ids.includes(state.model.value)) ids.push(state.model.value)
    state.modelIds.value = ids
  } catch {
    state.modelSource.value = 'curated'
    if (provider === 'gemini') {
      state.geminiLiveIds.value = []
      syncGeminiCustomMode(state)
      return
    }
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

const INVALID_GEMINI_MODEL_RE = /(\.\.|[/?#\s]|[\u0000-\u001F\u007F])/

function isValidGeminiModelId(value: string): boolean {
  const trimmed = value.trim()
  return trimmed.length > 0 && !INVALID_GEMINI_MODEL_RE.test(trimmed)
}

function onProviderChange(state: State, value: string) {
  const previous = state.provider.value
  const next = value as SiteSettings['ai']['provider']
  const currentModel = state.model.value.trim()
  const leavingGemini = previous === 'gemini' && (
    state.geminiCustomMode.value
    || state.geminiLiveIds.value.includes(currentModel)
    || currentModel.toLowerCase().startsWith('gemini-')
  )
  if (!currentModel || SWAPPABLE_MODELS.has(state.model.value) || leavingGemini) {
    state.model.value = PROVIDER_DEFAULT_MODELS[next] ?? state.model.value
  }
  state.provider.value = next
  if (next !== 'custom') state.baseUrl.value = ''
  if (next === 'gemini') {
    state.geminiLiveIds.value = []
    state.modelSource.value = 'curated'
    syncGeminiCustomMode(state)
    void loadModels(state)
  } else {
    state.geminiCustomMode.value = false
    if (next === 'xai') void loadModels(state)
  }
}

function onGeminiModelSelect(state: State, value: string) {
  if (value === GEMINI_CUSTOM_SENTINEL) {
    state.geminiCustomMode.value = true
    const known = new Set<string>([...CURATED_GEMINI_MODELS, ...state.geminiLiveIds.value])
    if (known.has(state.model.value.trim())) state.model.value = ''
    return
  }
  state.geminiCustomMode.value = false
  state.model.value = value
}

function validateAiSave(state: State): { monthlyCapPence: number; sessionCapPence: number; requestCapPence: number } | string {
  let monthlyCapPence: number
  let sessionCapPence: number
  let requestCapPence: number
  try {
    monthlyCapPence = poundsField(state.monthlyPounds.value, 'The monthly cap')
    sessionCapPence = poundsField(state.sessionPounds.value, 'The session cap')
    requestCapPence = poundsField(state.requestPounds.value, 'The request cap')
  } catch (err) {
    return err instanceof Error ? err.message : 'Check the caps and try again.'
  }
  if (state.provider.value === 'custom' && !state.baseUrl.value.trim()) {
    return 'A custom provider needs a base URL, like http://localhost:11434/v1.'
  }
  if (!state.model.value.trim()) {
    return state.provider.value === 'gemini' && state.geminiCustomMode.value ? 'Enter a custom Gemini model id.' : 'Choose a model.'
  }
  if (state.provider.value === 'gemini' && !isValidGeminiModelId(state.model.value)) {
    return 'Enter a valid Gemini model id with no spaces, slashes, or query characters.'
  }
  return { monthlyCapPence, sessionCapPence, requestCapPence }
}

async function save(state: State) {
  state.error.value = ''
  state.saved.value = ''
  state.testResult.value = ''
  state.testError.value = ''
  const checked = validateAiSave(state)
  if (typeof checked === 'string') {
    state.error.value = checked
    return
  }
  const { monthlyCapPence, sessionCapPence, requestCapPence } = checked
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
    if (state.provider.value === 'xai' || state.provider.value === 'gemini') await loadModels(state)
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

export function useAiSettings() {
  const state = newState()
  const modelOptions = computed(() => {
    const ids = [...state.modelIds.value]
    if (state.model.value && !ids.includes(state.model.value)) ids.push(state.model.value)
    return ids.map((id) => ({ value: id, name: id }))
  })
  const geminiRecommendedModels = [...CURATED_GEMINI_MODELS]
  const geminiExtraLiveModels = computed(() =>
    [...new Set(state.geminiLiveIds.value)].filter((id) => !CURATED_GEMINI_SET.has(id)),
  )
  const geminiSelectValue = computed(() => {
    if (state.geminiCustomMode.value) return GEMINI_CUSTOM_SENTINEL
    const current = state.model.value.trim()
    const known = new Set<string>([...CURATED_GEMINI_MODELS, ...geminiExtraLiveModels.value])
    return known.has(current) ? current : GEMINI_CUSTOM_SENTINEL
  })
  const showGeminiCustomInput = computed(() => state.geminiCustomMode.value || geminiSelectValue.value === GEMINI_CUSTOM_SENTINEL)
  const geminiModelInvalid = computed(() =>
    state.provider.value === 'gemini' && showGeminiCustomInput.value && !isValidGeminiModelId(state.model.value),
  )
  if (getCurrentInstance()) {
    onBeforeUnmount(() => {
      state.disposed = true
      clearXaiPoll(state)
    })
  }
  return {
    ...state,
    modelOptions,
    geminiRecommendedModels,
    geminiExtraLiveModels,
    geminiSelectValue,
    showGeminiCustomInput,
    geminiModelInvalid,
    load: () => load(state),
    refreshStatus: () => refreshAiStatus(state),
    save: () => save(state),
    testConnection: () => testConnection(state),
    onProviderChange: (value: string) => onProviderChange(state, value),
    onGeminiModelSelect: (value: string) => onGeminiModelSelect(state, value),
    startXaiSignIn: () => startXaiSignInAction(state),
    cancelXaiSignIn: () => cancelXaiSignInAction(state),
    disconnectXai: () => disconnectXaiAction(state),
  }
}
