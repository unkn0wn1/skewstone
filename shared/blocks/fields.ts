// Field specs for section props schemas. Shared by the editor inspector and the plugin catalog API.
import type { BlockDefinition } from './define'
import type { PluginContractSummary } from '../plugins/contracts'

export type FieldKind = 'text' | 'textarea' | 'enum' | 'boolean' | 'number' | 'image' | 'link' | 'media' | 'embed' | 'richtext' | 'list' | 'object' | 'unknown'

export interface FieldSpec {
  name: string
  path: string
  label: string
  kind: FieldKind
  optional: boolean
  max?: number
  /** Whole numbers use step 1 in the inspector. */
  integer?: boolean
  options?: string[]
  item?: FieldSpec[]
  fields?: FieldSpec[]
}

/** One enabled plugin block, as GET /api/v1/plugins/catalog returns it. The client does not compile templates. */
export interface PluginCatalogBlock extends Partial<PluginContractSummary> {
  type: string
  label: string
  category: BlockDefinition['category']
  /** A plugin's own Add-panel heading, if it declared one. */
  group?: string
  trust: 'Official' | 'Self-installed'
  /** Props version stored on the block when the editor adds it. The server checks the real schema. */
  version: number
  sample: Record<string, unknown>
  imageSlots: Record<string, { width: number; height: number }>
  fields: FieldSpec[]
  slot?: 'section'
}

/** Loaded header or footer plugin. version is the package version. hasSettings means the package declares a setting. */
export interface PluginCatalogChrome extends Partial<Omit<PluginContractSummary, 'pluginId'>> {
  pluginId: string
  name: string
  slot: 'header' | 'footer'
  trust: 'Official' | 'Self-installed'
  version: string
  overHero: boolean
  hasSettings: boolean
}

function labelize(name: string): string {
  const words: Record<string, string> = {
    heading: 'Heading', subheading: 'Subheading', text: 'Text', content: 'Text',
    caption: 'Caption', attribution: 'Attribution',
    image: 'Photo', poster: 'Poster', video: 'Video',
    film: 'Full film (with sound)', transcript: 'Transcript',
    mode: 'Media', secondary: 'Second button', size: 'Height',
    phone: 'Phone layout', ink: 'Text on the photo', align: 'Words across',
    place: 'Words down', panel: 'Copy panel', headline: 'Headline', frame: 'Frame',
    slides: 'Slides', cta: 'Button', button: 'Button',
    tone: 'Look', layout: 'Layout', style: 'Style',
    items: 'Items',
    cards: 'Cards',
    images: 'Photos',
    embed: 'Form or embed',
    title: 'Title',
    when: 'Date or time',
    anchor: 'Address on the page',
    href: 'Link',
    label: 'Label',
    alt: 'Alt text',
    decorative: 'Decorative (no alt text)',
    media: 'Media',
    value: 'Number',
    question: 'Question',
    answer: 'Answer',
    intro: 'Introduction',
    amount: 'Amount',
    explanation: 'What this does',
    otherAmount: 'Other amount label',
    raised: 'Raised so far',
    goal: 'Goal',
    currency: 'Currency',
    endDate: 'Ends on',
    matchLine: 'Match line',
    hideWhenPassed: 'Hide after the end date',
    message: 'Message',
    eyebrow: 'Eyebrow',
    quote: 'Pull quote',
    name: 'Name',
    role: 'Role',
    photo: 'Photo',
    before: 'Before photo',
    beforeCaption: 'Before caption',
    after: 'After photo',
    afterCaption: 'After caption',
    logo: 'Logo',
    logos: 'Logos',
    greyscale: 'Greyscale',
    note: 'Note',
    price: 'Price',
    period: 'Period',
    features: 'Features',
    feature: 'Feature',
    highlight: 'Highlighted',
    tag: 'Tag',
    matched: 'Matched',
    donors: 'Donors',
    matchCap: 'Match fund cap',
    matchUsed: 'Match fund used',
    endsAt: 'Ends at',
    endLabel: 'End line',
    countdownHeading: 'Countdown heading',
    badgeHtml: 'Badge script or HTML',
    group: 'Group label',
    tiers: 'One-time amounts',
    monthly: 'Monthly amounts',
    impact: 'What this gift does',
    other: 'Other amount',
    smallPrint: 'Small print',
    prefillClientReference: 'Add the page address for Stripe',
    people: 'People',
    bio: 'Bio',
    link: 'Link',
  }
  return words[name] ?? name.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())
}

interface Zodish {
  def: {
    type: string
    innerType?: Zodish
    element?: Zodish
    entries?: Record<string, string>
    checks?: Array<{ _zod?: { def?: { check?: string; maximum?: number; format?: string } } }>
  }
  shape?: Record<string, Zodish>
}

function unwrap(schema: Zodish): { schema: Zodish; optional: boolean } {
  let current = schema
  let optional = false
  while (current.def?.type === 'optional' || current.def?.type === 'default' || current.def?.type === 'nullable') {
    if (current.def.type === 'optional' || current.def.type === 'nullable') optional = true
    if (!current.def.innerType) break
    current = current.def.innerType
  }
  return { schema: current, optional }
}

function maxOf(schema: Zodish): number | undefined {
  for (const check of schema.def.checks ?? []) {
    if (check._zod?.def?.check === 'max_length' && typeof check._zod.def.maximum === 'number') return check._zod.def.maximum
  }
  return undefined
}

function isIntNumber(schema: Zodish): boolean {
  for (const check of schema.def.checks ?? []) {
    const def = check._zod?.def
    if (def?.check === 'number_format' && def.format === 'safeint') return true
  }
  return false
}

function isRichText(schema: Zodish): boolean {
  const shape = schema.shape
  return schema.def.type === 'object' && !!shape?.type && !!shape?.content && shape.type.def.type === 'literal'
}

function isImage(schema: Zodish): boolean {
  return schema.def.type === 'object' && !!schema.shape?.media
}

function isLink(schema: Zodish): boolean {
  return schema.def.type === 'object' && !!schema.shape?.href && !!schema.shape?.label
}

function stringSpec(inner: Zodish, name: string, base: Omit<FieldSpec, 'kind'>): FieldSpec {
  const max = maxOf(inner)
  if (name === 'video' || /media/i.test(name)) return { ...base, kind: 'media', max }
  if (name === 'embed') return { ...base, kind: 'embed', max }
  return { ...base, kind: max && max > 160 ? 'textarea' : 'text', max }
}

function arraySpec(inner: Zodish, name: string, path: string, base: Omit<FieldSpec, 'kind'>): FieldSpec {
  const el = unwrap(inner.def.element!).schema
  const max = maxOf(inner)
  const itemName = name === 'features' ? 'feature' : 'item'
  return {
    ...base,
    kind: 'list',
    ...(max !== undefined ? { max } : {}),
    item: el.def.type === 'object' ? describeObject(el, `${path}[]`) : [describe(inner.def.element!, itemName, `${path}[]`)],
  }
}

function describe(schema: Zodish, name: string, path: string): FieldSpec {
  const { schema: inner, optional } = unwrap(schema)
  const type = inner.def.type
  const base = { name, path, label: name === 'quote' && path.includes('items') ? 'Quote' : labelize(name), optional }

  if (isRichText(inner)) return { ...base, kind: 'richtext' }
  if (isImage(inner)) return { ...base, kind: 'image', fields: describeObject(inner, path) }
  if (isLink(inner)) return { ...base, kind: 'link', fields: describeObject(inner, path) }
  if (type === 'string') return stringSpec(inner, name, base)
  if (type === 'enum') return { ...base, kind: 'enum', options: Object.keys(inner.def.entries ?? {}) }
  if (type === 'boolean') return { ...base, kind: 'boolean' }
  if (type === 'number') return { ...base, kind: 'number', integer: isIntNumber(inner) }
  if (type === 'array' && inner.def.element) return arraySpec(inner, name, path, base)
  if (type === 'object') return { ...base, kind: 'object', fields: describeObject(inner, path) }
  return { ...base, kind: 'unknown' }
}

function describeObject(schema: Zodish, prefix: string): FieldSpec[] {
  return Object.entries(schema.shape ?? {}).map(([key, value]) => describe(value, key, prefix ? `${prefix}.${key}` : key))
}

/** Field specs for a props schema. Plugin blocks use the same walk on the server. */
export function describeProps(schema: object): FieldSpec[] {
  return describeObject(schema as Zodish, '')
}

export interface PropField {
  path: string
  type: string
  example: unknown
  /** One line, from the schema description when it has one. */
  meaning: string
}

interface CatalogueNode {
  def: {
    type: string
    innerType?: CatalogueNode
    element?: CatalogueNode
    options?: CatalogueNode[]
    values?: unknown[]
    entries?: Record<string, string>
  }
  shape?: Record<string, CatalogueNode>
  meta?: () => { description?: string; examples?: unknown[] } | undefined
}

function catalogueUnwrap(schema: CatalogueNode): CatalogueNode {
  let current = schema
  while (current.def?.type === 'optional' || current.def?.type === 'default' || current.def?.type === 'nullable' || current.def?.type === 'prefault') {
    if (!current.def.innerType) break
    current = current.def.innerType
  }
  return current
}

function catalogueLiteral(node: CatalogueNode | undefined): unknown {
  if (!node) return undefined
  const inner = catalogueUnwrap(node)
  return inner.def.type === 'literal' ? inner.def.values?.[0] : undefined
}

function asObject(schema: CatalogueNode): CatalogueNode | null {
  const inner = catalogueUnwrap(schema)
  if (inner.def.type === 'object' && inner.shape) return inner
  if (inner.def.type === 'union') {
    return inner.def.options?.map(catalogueUnwrap).find((opt) => opt.def.type === 'object' && opt.shape) ?? null
  }
  return null
}

function isRichTextNode(schema: CatalogueNode): boolean {
  const obj = asObject(schema)
  return !!obj && catalogueLiteral(obj.shape?.type) === 'doc' && !!obj.shape?.content
}

function metaOf(schema: CatalogueNode): { description?: string; examples?: unknown[] } | undefined {
  return schema.meta?.() ?? catalogueUnwrap(schema).meta?.()
}

function namedObjectType(inner: CatalogueNode): string | null {
  const obj = asObject(inner)
  if (obj?.shape?.media && obj.shape.alt) return 'image'
  if (obj?.shape?.href && obj.shape.label) return 'link'
  return null
}

function unionType(inner: CatalogueNode): string | null {
  const values = (inner.def.options ?? []).map((opt) => catalogueLiteral(opt))
  if (!values.length || values.some((value) => value === undefined)) return null
  return values.map((value) => JSON.stringify(value)).join(' | ')
}

function typeOfNode(schema: CatalogueNode): string {
  const inner = catalogueUnwrap(schema)
  if (isRichTextNode(inner)) return 'rich text'
  const named = namedObjectType(inner)
  if (named) return named
  if (inner.def.type === 'enum') return Object.keys(inner.def.entries ?? {}).join(' | ')
  if (inner.def.type === 'literal') return JSON.stringify(inner.def.values?.[0])
  if (inner.def.type === 'union') return unionType(inner) ?? inner.def.type
  if (inner.def.type === 'array') return 'list'
  if (inner.def.type === 'object') return 'object'
  return inner.def.type
}

function sentence(path: string): string {
  const name = path.split('.').at(-1) ?? path
  const words = name.replace(/([A-Z])/g, ' $1').replaceAll('_', ' ').trim()
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}.`
}

function meaningOf(schema: CatalogueNode, path: string, type: string): string {
  const text = metaOf(schema)?.description?.replace(/\s+/g, ' ').trim()
  if (text) return text
  if (type === 'rich text') return 'Rich text: paragraphs, headings, lists and quotes. A heading uses level.'
  if (type === 'image') return 'A photo from the media library, with alt text unless it is decorative.'
  if (type === 'link') return 'The words on the link and where it goes.'
  if (type.includes(' | ')) return `One of: ${type}.`
  if (type === 'list') return `The ${path.split('.').at(-1)} list.`
  return sentence(path)
}

function exampleFromAlt(type: string): unknown {
  const first = type.split(' | ')[0] ?? ''
  if (first === 'true' || first === 'false') return first === 'true'
  if (first.startsWith('"')) return JSON.parse(first)
  const asNumber = Number(first)
  if (first && !Number.isNaN(asNumber)) return asNumber
  return 'Text'
}

const EXAMPLE_BY_TYPE: Record<string, unknown> = {
  boolean: false,
  number: 1,
  list: [],
  image: { media: 'med_00000000000000000000000001', alt: 'What the photo shows' },
  link: { label: 'Read more', href: 'https://example.org' },
  'rich text': { type: 'doc', content: [{ type: 'heading', level: 2, content: [{ type: 'text', text: 'A heading' }] }] },
  object: {},
}

function exampleOf(schema: CatalogueNode, type: string, sample: unknown): unknown {
  if (sample !== undefined) return sample
  const fromMeta = metaOf(schema)?.examples?.[0]
  if (fromMeta !== undefined) return fromMeta
  const inner = catalogueUnwrap(schema)
  if (inner.def.type === 'enum') return Object.keys(inner.def.entries ?? {})[0]
  if (inner.def.type === 'literal') return inner.def.values?.[0]
  if (type.includes(' | ')) return exampleFromAlt(type)
  return EXAMPLE_BY_TYPE[type] ?? 'Text'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** Every field an agent can send, with a type, an example and one line of meaning. Paths match an edit_component set path (`cards.0.title`). */
export function propFields(schema: object, sample?: unknown, omit: readonly string[] = []): PropField[] {
  const out: PropField[] = []
  const skip = new Set(omit)
  const walk = (node: CatalogueNode, at: unknown, path: string, depth: number) => {
    if (depth > 6 || out.length > 80) return
    const obj = asObject(node)
    if (!obj?.shape) return
    for (const [key, child] of Object.entries(obj.shape)) {
      if (!path && skip.has(key)) continue
      const childPath = path ? `${path}.${key}` : key
      const childSample = isRecord(at) ? at[key] : undefined
      if (isRichTextNode(child)) {
        out.push({ path: childPath, type: 'rich text', example: exampleOf(child, 'rich text', childSample), meaning: meaningOf(child, childPath, 'rich text') })
        out.push({
          path: `${childPath}.content.0.level`,
          type: '2 | 3 | 4',
          example: 2,
          meaning: "Heading level on a heading node. The 0 is that node's index. 2, 3 or 4. There is no level 1.",
        })
        continue
      }
      const type = typeOfNode(child)
      out.push({ path: childPath, type, example: exampleOf(child, type, childSample), meaning: meaningOf(child, childPath, type) })
      const nested = asObject(child)
      if (nested) {
        walk(nested, childSample, childPath, depth + 1)
        continue
      }
      const inner = catalogueUnwrap(child)
      if (inner.def.type === 'array' && inner.def.element) {
        const element = asObject(inner.def.element)
        if (element) walk(element, Array.isArray(childSample) ? childSample[0] : undefined, `${childPath}.0`, depth + 1)
      }
    }
  }
  walk(schema as CatalogueNode, sample, '', 0)
  return out
}
