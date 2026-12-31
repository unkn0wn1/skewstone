import { api, ApiError } from '../utils/api'
import { apiBase } from '../utils/site-scope'
import type { SettingsPayload } from '../utils/settings'
import type {
  PluginsCatalogueItem,
  PluginsInstallFlags,
  PluginsIssue,
  PluginsOrigin,
  PluginsState,
} from '../types/plugins'

export function issuesFrom(err: unknown): PluginsIssue[] {
  if (!(err instanceof ApiError)) return [{ path: '(error)', message: 'Something went wrong.' }]
  const fields = err.details.fields
  if (!Array.isArray(fields)) return [{ path: '(error)', message: err.message }]
  const parsed = fields.filter((item): item is PluginsIssue => {
    if (!item || typeof item !== 'object') return false
    const row = item as { path?: unknown; message?: unknown }
    return typeof row.path === 'string' && typeof row.message === 'string'
  })
  return parsed.length ? parsed : [{ path: '(error)', message: err.message }]
}

function asOrigins(value: unknown): PluginsOrigin[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const row = item as { directive?: unknown; origin?: unknown }
    return typeof row.directive === 'string' && typeof row.origin === 'string' ? [{ directive: row.directive, origin: row.origin }] : []
  })
}

function asScripts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/** True when the install is waiting for a confirm and the chosen file should stay. */
export function applyInstallResult(
  state: PluginsState,
  data: Record<string, unknown>,
  source: 'file' | 'repo',
  repoItem?: PluginsCatalogueItem,
): boolean {
  const hold = {
    source,
    repoItem,
    origins: asOrigins(data.origins),
    scripts: asScripts(data.scripts),
    needsOriginConfirm: data.needsOriginConfirm === true,
  }
  if (data.status === 'needs_trust') {
    state.trustHold.value = hold
    state.originHold.value = null
    state.notice.value = ''
    return true
  }
  if (data.status === 'needs_origin_confirm') {
    state.originHold.value = hold
    state.trustHold.value = null
    state.notice.value = ''
    return true
  }
  state.trustHold.value = null
  state.originHold.value = null
  const installed = data.status === 'needs_owner'
    ? 'Installed. An owner has to approve this plugin before it can load those addresses.'
    : 'Installed and turned on.'
  const warnings = Array.isArray(data.warnings)
    ? data.warnings.flatMap((item) => (item && typeof item === 'object' && typeof (item as { message?: unknown }).message === 'string' ? [(item as { message: string }).message] : []))
    : []
  state.notice.value = warnings.length ? `${installed} ${warnings.join(' ')}` : installed
  return false
}

export async function installFromRepoAction(
  state: PluginsState,
  reload: () => Promise<void>,
  item: PluginsCatalogueItem,
  flags: PluginsInstallFlags = {},
) {
  state.installErrors.value = []
  state.notice.value = ''
  state.busy.value = true
  try {
    const res = await api<Record<string, unknown>>('/plugins/repository/install', {
      method: 'POST',
      body: {
        id: item.id,
        version: item.version,
        ...(flags.trustScripts ? { trustScripts: true } : {}),
        ...(flags.confirmOrigins ? { confirmOrigins: true } : {}),
      },
    })
    applyInstallResult(state, res, 'repo', item)
    await reload()
  } catch (err) {
    state.installErrors.value = issuesFrom(err)
  } finally {
    state.busy.value = false
  }
}

export async function loadChoicesAction(state: PluginsState) {
  try {
    const data = await api<SettingsPayload>('/settings')
    state.adminConfirmsOrigins.value = data.settings.choices?.plugins?.adminConfirmsOrigins !== false
  } catch (err) {
    state.loadError.value = err instanceof ApiError ? err.message : 'Could not load settings.'
  }
}

export async function onChoiceAction(state: PluginsState, event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  const next = target.checked
  const previous = state.adminConfirmsOrigins.value
  state.adminConfirmsOrigins.value = next
  state.choiceSaving.value = true
  state.notice.value = ''
  try {
    await api('/settings', { method: 'PATCH', body: { choices: { plugins: { adminConfirmsOrigins: next } } } })
    state.notice.value = 'Saved.'
  } catch (err) {
    state.adminConfirmsOrigins.value = previous
    state.formErrors.value = issuesFrom(err)
  } finally {
    state.choiceSaving.value = false
  }
}

export async function addPluginAction(
  state: PluginsState,
  reload: () => Promise<void>,
  flags: PluginsInstallFlags = {},
) {
  state.formErrors.value = []
  state.notice.value = ''
  const archive = state.archiveFile.value
  if (!archive) {
    state.formErrors.value = [{ path: 'archive', message: 'Choose a .tar.gz file.' }]
    return
  }
  state.busy.value = true
  try {
    const form = new FormData()
    form.append('archive', archive)
    const signature = state.signatureFile.value
    if (signature) form.append('signature', signature)
    if (flags.trustScripts) form.append('trustScripts', 'true')
    if (flags.confirmOrigins) form.append('confirmOrigins', 'true')
    const res = await fetch(`${apiBase('/plugins')}/plugins`, {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json' },
      body: form,
    })
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok) {
      const err = (data.error ?? {}) as Record<string, unknown>
      throw new ApiError(res.status, typeof err.code === 'string' ? err.code : 'internal', typeof err.message === 'string' ? err.message : 'The plugin was rejected.', err)
    }
    if (!applyInstallResult(state, data, 'file')) {
      state.archiveFile.value = null
      state.signatureFile.value = null
      state.formKey.value += 1
    }
    await reload()
  } catch (err) {
    state.formErrors.value = issuesFrom(err)
  } finally {
    state.busy.value = false
  }
}
