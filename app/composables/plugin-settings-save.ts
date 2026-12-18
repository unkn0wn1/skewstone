import type { PluginsIssue, PluginsRow } from './usePlugins'
import { api, ApiError } from '../utils/api'

function issuesFrom(err: unknown): PluginsIssue[] {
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

function settingsBody(plugin: PluginsRow, text: (id: string, key: string) => string, checked: (id: string, key: string) => boolean): Record<string, unknown> {
  const settings: Record<string, unknown> = {}
  for (const field of plugin.settings) {
    if (field.type === 'boolean') settings[field.key] = checked(plugin.id, field.key)
    else if (field.type === 'number') {
      const raw = text(plugin.id, field.key).trim()
      if (raw === '') continue
      settings[field.key] = Number(raw)
    } else settings[field.key] = text(plugin.id, field.key)
  }
  return settings
}

export interface EndpointHold {
  pluginId: string
  origins: string[]
}

/** Save plugin settings. A new https address comes back as a hold until the person allows it. */
export async function savePluginDraft(opts: {
  plugin: PluginsRow
  confirmOrigins: boolean
  text: (id: string, key: string) => string
  checked: (id: string, key: string) => boolean
  setErrors: (issues: PluginsIssue[]) => void
  setNotice: (text: string) => void
  setBusy: (busy: boolean) => void
  setHold: (hold: EndpointHold | null) => void
  reload: () => Promise<void>
}) {
  opts.setErrors([])
  opts.setNotice('')
  opts.setBusy(true)
  try {
    const result = await api<Record<string, unknown>>(`/plugins/${opts.plugin.id}/settings`, {
      method: 'PUT',
      body: { settings: settingsBody(opts.plugin, opts.text, opts.checked), ...(opts.confirmOrigins ? { confirmOrigins: true } : {}) },
    })
    if (result.status === 'needs_origin_confirm' && Array.isArray(result.origins)) {
      opts.setHold({ pluginId: opts.plugin.id, origins: result.origins.filter((item): item is string => typeof item === 'string') })
      opts.setNotice('Allow this address to save it.')
      return
    }
    opts.setHold(null)
    opts.setNotice('Settings saved.')
    await opts.reload()
  } catch (err) {
    opts.setErrors(issuesFrom(err))
  } finally {
    opts.setBusy(false)
  }
}
