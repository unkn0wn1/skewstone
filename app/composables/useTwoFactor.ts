import { ref } from 'vue'
import { api, ApiError } from '../utils/api'

export function useTwoFactor() {
  const enabled = ref(false)
  const loading = ref(true)
  const busy = ref(false)
  const error = ref('')
  const secret = ref('')
  const uri = ref('')
  const confirmCode = ref('')
  const recoveryCodes = ref<string[]>([])
  const password = ref('')
  const offCode = ref('')

  async function load() {
    loading.value = true
    error.value = ''
    try {
      enabled.value = (await api<{ enabled: boolean }>('/auth/totp')).enabled
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load two-factor sign-in.'
    } finally {
      loading.value = false
    }
  }

  async function start() {
    busy.value = true
    error.value = ''
    try {
      const data = await api<{ secret: string; uri: string }>('/auth/totp/start', { method: 'POST', body: {} })
      secret.value = data.secret
      uri.value = data.uri
      confirmCode.value = ''
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not start two-factor sign-in.'
    } finally {
      busy.value = false
    }
  }

  async function confirm() {
    busy.value = true
    error.value = ''
    try {
      const data = await api<{ recoveryCodes: string[] }>('/auth/totp/confirm', { method: 'POST', body: { code: confirmCode.value.trim() } })
      recoveryCodes.value = data.recoveryCodes
      secret.value = ''
      uri.value = ''
      enabled.value = true
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'That code is not right.'
    } finally {
      busy.value = false
    }
  }

  async function disable() {
    busy.value = true
    error.value = ''
    try {
      await api('/auth/totp/disable', { method: 'POST', body: { ...(password.value ? { password: password.value } : {}), ...(offCode.value.trim() ? { code: offCode.value.trim() } : {}) } })
      enabled.value = false
      password.value = ''
      offCode.value = ''
      recoveryCodes.value = []
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not turn off two-factor sign-in.'
    } finally {
      busy.value = false
    }
  }

  return {
    enabled, loading, busy, error, secret, uri, confirmCode, recoveryCodes, password, offCode,
    load, start, confirm, disable,
  }
}
