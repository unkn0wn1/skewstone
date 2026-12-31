// Editor-facing block catalog helpers. Field-spec walking lives in shared/blocks/fields.ts.
import { ref } from 'vue'
import { CORE_BLOCKS } from '#shared/blocks/library'
import type { BlockDefinition } from '#shared/blocks/define'
import { createDefaultRegistry, type BlockRegistry } from '#shared/blocks/registry'
import { ratioFromSize } from '#shared/crop'
import {
  describeProps,
  type FieldSpec,
  type PluginCatalogBlock,
} from '#shared/blocks/fields'

export type { FieldKind, FieldSpec, PluginCatalogBlock } from '#shared/blocks/fields'
export { describeProps } from '#shared/blocks/fields'

export const blockRegistry = createDefaultRegistry()

/**
 * Registry the page editor uses for local ops. Core types come from the built-in registry.
 * An enabled plugin is not registered there; the catalog supplies a stub so add_block can
 * store the block version. Schema checks stay on the server, which has the real definition.
 */
export const editorRegistry: BlockRegistry = {
  get(type) {
    return blockRegistry.get(type) ?? pluginStub(type)
  },
  has(type) {
    return blockRegistry.has(type) || pluginByType(type) !== undefined
  },
  list: () => blockRegistry.list(),
  migrate: (block) => blockRegistry.migrate(block),
  validate: (block, prefix) => blockRegistry.validate(block, prefix),
  jsonSchema: (type) => blockRegistry.jsonSchema(type),
}

function pluginStub(type: string): BlockDefinition | undefined {
  const plugin = pluginByType(type)
  if (!plugin) return undefined
  return {
    type: plugin.type,
    version: plugin.version,
    label: plugin.label,
    category: plugin.category,
    sample: plugin.sample,
  } as BlockDefinition
}

export interface CatalogItem {
  type: string
  label: string
  category: BlockDefinition['category']
  /** Add-panel heading when it is not the category. Comes from the block definition, or a plugin manifest heading. */
  group?: string
  headingProps?: string[]
  sample: Record<string, unknown>
  plugin?: boolean
  trust?: 'Official' | 'Self-installed'
}

const pluginCatalogState = ref<PluginCatalogBlock[]>([])

export function setPluginCatalog(blocks: PluginCatalogBlock[]) {
  pluginCatalogState.value = blocks
}

const componentDefaultsState = ref<Record<string, Record<string, unknown>>>({})

/** The site's default props per section type (GET /api/v1/plugins/catalog `defaults`). New sections only. */
export function setComponentDefaults(defaults: Record<string, Record<string, unknown>> | undefined) {
  componentDefaultsState.value = defaults ?? {}
}

/** Props for a newly added section: the type's sample, then the site's defaults for it. */
export function newSectionProps(type: string, sample: Record<string, unknown>): Record<string, unknown> {
  return { ...sample, ...(componentDefaultsState.value[type] ?? {}) }
}

function pluginByType(type: string): PluginCatalogBlock | undefined {
  return pluginCatalogState.value.find((block) => block.type === type)
}

export function pluginCatalogEntry(type: string): PluginCatalogBlock | undefined {
  return pluginByType(type)
}

export function pluginSample(type: string): Record<string, unknown> | undefined {
  return pluginByType(type)?.sample
}

export function pluginTrust(type: string): PluginCatalogBlock['trust'] | undefined {
  return pluginByType(type)?.trust
}

/** A stored slash type whose plugin is off or was removed. Core types are never missing plugins. */
export function isMissingPlugin(type: string): boolean {
  if (!type.includes('/')) return false
  if (blockRegistry.get(type)) return false
  return !pluginByType(type)
}

export function fieldsForBlock(type: string): FieldSpec[] {
  const def = blockRegistry.get(type)
  if (def) return describeProps(def.props as unknown as object)
  return pluginByType(type)?.fields ?? []
}

/** Missing Hero media mode is the single photo. Hiding a field does not remove its saved value. */
export function heroLayout(props: Record<string, unknown>): string {
  return typeof props.mode === 'string' && props.mode ? props.mode : 'image'
}

/** Missing Hero composition is the full-bleed photo. */
export function heroComposition(props: Record<string, unknown>): 'cover' | 'split' | 'text' {
  return props.layout === 'split' || props.layout === 'text' ? props.layout : 'cover'
}

const COVER_ONLY_FIELDS = new Set(['phone', 'ink', 'align', 'place', 'panel', 'frame'])
const OPEN_HIDDEN_FIELDS = new Set(['mode', 'poster', 'video', 'slides'])

function heroFieldVisible(field: FieldSpec, mode: string, composition: 'cover' | 'split' | 'text'): FieldSpec[] {
  if (composition !== 'cover') {
    if (OPEN_HIDDEN_FIELDS.has(field.name) || COVER_ONLY_FIELDS.has(field.name)) return []
    if (field.name === 'image') return composition === 'split' ? [{ ...field, optional: false }] : []
    return [field]
  }
  if (field.name === 'image') {
    if (mode !== 'image' && mode !== 'video') return []
    return [{ ...field, optional: false }]
  }
  if ((field.name === 'poster' || field.name === 'video') && mode !== 'video') return []
  if (field.name === 'slides' && mode !== 'image-carousel' && mode !== 'video-carousel') return []
  return [field]
}

/** Fields the inspector shows for the current props. Other section types show every field. */
export function visibleFieldsForBlock(type: string, props: Record<string, unknown>): FieldSpec[] {
  const fields = fieldsForBlock(type)
  if (type !== 'Hero') return fields
  const mode = heroLayout(props)
  const composition = heroComposition(props)
  return fields.flatMap((field) => heroFieldVisible(field, mode, composition))
}

/** Slide subfields. A photo carousel hides the video id; a video carousel keeps it. */
export function visibleListItemFields(type: string, field: FieldSpec, props: Record<string, unknown>): FieldSpec[] {
  const items = field.item ?? []
  if (type === 'CardGrid' && field.name === 'cards' && props.layout === 'overlay') {
    return items.map((sub) => (sub.name === 'image' ? { ...sub, optional: false } : sub))
  }
  if (type !== 'Hero' || field.name !== 'slides') return items
  if (heroLayout(props) === 'video-carousel') return items
  return items.filter((sub) => sub.name !== 'video')
}

export function blockCatalog(): CatalogItem[] {
  const core = CORE_BLOCKS.map((b) => ({
    type: b.type,
    label: b.label,
    category: b.category,
    ...(b.group ? { group: b.group } : {}),
    headingProps: b.headingProps,
    sample: b.sample as Record<string, unknown>,
  }))
  const plugins = pluginCatalogState.value.map((block) => ({
    type: block.type,
    label: block.label,
    category: block.category,
    group: block.group,
    sample: block.sample,
    plugin: true as const,
    trust: block.trust,
  }))
  return [...core, ...plugins]
}

/** The six built-in Add-panel headings, in panel order. Any other heading, from a core `group` or a plugin heading, follows A to Z. */
export const CORE_GROUPS = ['Headers', 'Text', 'Media', 'Lists', 'Calls to action', 'Embeds'] as const

/** Group catalog items under their Add-panel headings: the built-in order first, then every other heading A to Z. */
export function groupCatalog<T extends { category: string; group?: string }>(items: T[]): [string, T[]][] {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = item.group ?? item.category
    const list = groups.get(key) ?? []
    list.push(item)
    groups.set(key, list)
  }
  const rank = (key: string) => {
    const i = (CORE_GROUPS as readonly string[]).indexOf(key)
    return i < 0 ? CORE_GROUPS.length : i
  }
  return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
}

export function blockLabel(type: string): string {
  return blockRegistry.get(type)?.label ?? pluginByType(type)?.label ?? type
}

export function headingProp(type: string): string | undefined {
  return blockRegistry.get(type)?.headingProps?.[0]
}

export function imageSlotFor(type: string, path: string): { width: number; height: number; ratio: string } | null {
  const slots = blockRegistry.get(type)?.imageSlots ?? pluginByType(type)?.imageSlots
  if (!slots) return null
  const parts = path.split('.')
  const last = parts.at(-1) ?? ''
  const fromIndex = parts.length >= 3 && /^\d+$/.test(parts.at(-2) ?? '') ? `${parts[0]}.${last}` : ''
  const slot = slots[path] ?? (fromIndex ? slots[fromIndex] : undefined) ?? slots[last]
  if (!slot) return null
  return { width: slot.width, height: slot.height, ratio: ratioFromSize(slot.width, slot.height) }
}
