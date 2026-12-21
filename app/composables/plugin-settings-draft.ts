import type { PluginsSetting } from './usePlugins'

export interface PluginImageDraft {
  media: string
  alt: string
  decorative?: boolean
}

export interface PluginLinkDraft {
  label: string
  href: string
}

export type PluginItemDraft = Record<string, string | boolean | PluginImageDraft | PluginLinkDraft>

export type PluginDraftValue = string | boolean | PluginImageDraft | PluginLinkDraft | PluginItemDraft[]

function imageDraft(value: unknown): PluginImageDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { media: '', alt: '' }
  const row = value as { media?: unknown; alt?: unknown; decorative?: unknown }
  return {
    media: typeof row.media === 'string' ? row.media : '',
    alt: typeof row.alt === 'string' ? row.alt : '',
    ...(row.decorative === true ? { decorative: true } : {}),
  }
}

function linkDraft(value: unknown): PluginLinkDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { label: '', href: '' }
  const row = value as { label?: unknown; href?: unknown }
  return { label: typeof row.label === 'string' ? row.label : '', href: typeof row.href === 'string' ? row.href : '' }
}

function itemDraft(field: PluginsSetting, value: unknown): PluginItemDraft {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  const row: PluginItemDraft = {}
  for (const child of field.item ?? []) {
    if (child.type === 'boolean') row[child.key] = source[child.key] === true
    else if (child.type === 'image') row[child.key] = imageDraft(source[child.key])
    else if (child.type === 'link') row[child.key] = linkDraft(source[child.key])
    else row[child.key] = source[child.key] == null ? '' : String(source[child.key])
  }
  return row
}

export function draftValue(field: PluginsSetting): PluginDraftValue {
  if (field.type === 'boolean') return field.value === true
  if (field.type === 'image') return imageDraft(field.value)
  if (field.type === 'link') return linkDraft(field.value)
  if (field.type === 'list') return Array.isArray(field.value) ? field.value.map((item) => itemDraft(field, item)) : []
  return field.value == null ? '' : String(field.value)
}
