import type { Ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { SiteSettings } from '#shared/settings'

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

export interface XaiOauthState {
  error: Ref<string>
  saved: Ref<string>
  provider: Ref<SiteSettings['ai']['provider']>
  xaiOauthConnected: Ref<boolean>
  xaiOauthAccount: Ref<string | null>
  xaiConnecting: Ref<boolean>
  xaiDisconnecting: Ref<boolean>
  xaiPendingId: Ref<string>
  xaiUserCode: Ref<string>
  xaiVerificationUri: Ref<string>
  xaiVerificationUriComplete: Ref<string | null>
  xaiExpiresAt: Ref<number>
  xaiPollError: Ref<string>
  pollTimer: ReturnType<typeof setTimeout> | null
  disposed: boolean
}

export function clearXaiPoll(state: XaiOauthState) {
  if (state.pollTimer) {
    clearTimeout(state.pollTimer)
    state.pollTimer = null
  }
}

function resetDeviceFlow(state: XaiOauthState) {
  clearXaiPoll(state)
  state.xaiConnecting.value = false
  state.xaiPendingId.value = ''
  state.xaiUserCode.value = ''
  state.xaiVerificationUri.value = ''
  state.xaiVerificationUriComplete.value = null
  state.xaiExpiresAt.value = 0
}

function schedulePoll(state: XaiOauthState, interval: number) {
  clearXaiPoll(state)
  if (state.disposed) return
  state.pollTimer = setTimeout(() => void pollXaiSignIn(state), Math.max(1, interval) * 1000)
}

async function pollXaiSignIn(state: XaiOauthState) {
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

export async function startXaiSignInAction(state: XaiOauthState) {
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

export async function cancelXaiSignInAction(state: XaiOauthState) {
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

export async function disconnectXaiAction(state: XaiOauthState) {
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
