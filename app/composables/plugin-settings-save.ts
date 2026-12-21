import type { PluginDraftValue, PluginImageDraft, PluginItemDraft, PluginLinkDraft } from './plugin-settings-draft'
import type { PluginsIssue, PluginsRow, PluginsSetting, PluginsSettingItem } from './usePlugins'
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

function asText(value: PluginDraftValue | undefined): string {
  return typeof value === 'string' ? value : ''
}

function isImageDraft(value: unknown): value is PluginImageDraft {
  return !!value && typeof value === 'object' && !Array.isArray(value) && typeof (value as { media?: unknown }).media === 'string'
}

function isLinkDraft(value: unknown): value is PluginLinkDraft {
  return !!value && typeof value === 'object' && !Array.isArray(value) && typeof (value as { label?: unknown }).label === 'string' && typeof (value as { href?: unknown }).href === 'string'
}

function imagePayload(image: PluginImageDraft): Record<string, unknown> | null {
  if (!image.media) return null
  const out: Record<string, unknown> = { media: image.media }
  if (image.decorative) out.decorative = true
  else if (image.alt.trim()) out.alt = image.alt.trim()
  return out
}

function linkPayload(link: PluginLinkDraft): Record<string, unknown> | null {
  if (!link.label.trim() && !link.href.trim()) return null
  return { label: link.label, href: link.href }
}

function serializeItem(children: PluginsSettingItem[], row: PluginItemDraft): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const child of children) {
    const value = row[child.key]
    if (child.type === 'boolean') {
      out[child.key] = value === true
      continue
    }
    if (child.type === 'number') {
      const raw = typeof value === 'string' ? value.trim() : ''
      if (raw !== '') out[child.key] = Number(raw)
      continue
    }
    if (child.type === 'image') {
      const image = imagePayload(isImageDraft(value) ? value : { media: '', alt: '' })
      if (image) out[child.key] = image
      continue
    }
    if (child.type === 'link') {
      const link = linkPayload(isLinkDraft(value) ? value : { label: '', href: '' })
      if (link) out[child.key] = link
      continue
    }
    out[child.key] = typeof value === 'string' ? value : ''
  }
  return out
}

function serializeSetting(field: PluginsSetting, value: PluginDraftValue | undefined): unknown {
  if (field.type === 'boolean') return value === true
  if (field.type === 'number') {
    const raw = asText(value).trim()
    return raw === '' ? null : Number(raw)
  }
  if (field.type === 'image') return imagePayload(isImageDraft(value) ? value : { media: '', alt: '' })
  if (field.type === 'link') return linkPayload(isLinkDraft(value) ? value : { label: '', href: '' })
  if (field.type === 'list') {
    const rows = Array.isArray(value) ? value : []
    return rows.map((row) => serializeItem(field.item ?? [], row))
  }
  return asText(value)
}

function settingsBody(plugin: PluginsRow, draft: Record<string, PluginDraftValue> | undefined): Record<string, unknown> {
  const settings: Record<string, unknown> = {}
  for (const field of plugin.settings) settings[field.key] = serializeSetting(field, draft?.[field.key])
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
  draft: Record<string, PluginDraftValue> | undefined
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
      body: { settings: settingsBody(opts.plugin, opts.draft), ...(opts.confirmOrigins ? { confirmOrigins: true } : {}) },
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
