// Field specs for section props schemas. Shared by the editor inspector and the plugin catalog API.
import type { BlockDefinition } from './define'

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
export interface PluginCatalogBlock {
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
}

function labelize(name: string): string {
  const words: Record<string, string> = {
    heading: 'Heading',
    subheading: 'Subheading',
    text: 'Text',
    content: 'Text',
    caption: 'Caption',
    attribution: 'Attribution',
    image: 'Photo',
    poster: 'Poster',
    video: 'Video',
    film: 'Full film (with sound)',
    transcript: 'Transcript',
    mode: 'Media',
    secondary: 'Second button',
    size: 'Height',
    slides: 'Slides',
    cta: 'Button',
    button: 'Button',
    tone: 'Look',
    layout: 'Layout',
    style: 'Style',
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

function describe(schema: Zodish, name: string, path: string): FieldSpec {
  const { schema: inner, optional } = unwrap(schema)
  const type = inner.def.type
  const base = { name, path, label: name === 'quote' && path.includes('items') ? 'Quote' : labelize(name), optional }

  if (isRichText(inner)) return { ...base, kind: 'richtext' }
  if (isImage(inner)) return { ...base, kind: 'image', fields: describeObject(inner, path) }
  if (isLink(inner)) return { ...base, kind: 'link', fields: describeObject(inner, path) }

  if (type === 'string') {
    const max = maxOf(inner)
    if (name === 'video' || /media/i.test(name)) return { ...base, kind: 'media', max }
    if (name === 'embed') return { ...base, kind: 'embed', max }
    return { ...base, kind: max && max > 160 ? 'textarea' : 'text', max }
  }
  if (type === 'enum') return { ...base, kind: 'enum', options: Object.keys(inner.def.entries ?? {}) }
  if (type === 'boolean') return { ...base, kind: 'boolean' }
  if (type === 'number') return { ...base, kind: 'number', integer: isIntNumber(inner) }
  if (type === 'array' && inner.def.element) {
    const el = unwrap(inner.def.element).schema
    const max = maxOf(inner)
    const itemName = name === 'features' ? 'feature' : 'item'
    return {
      ...base,
      kind: 'list',
      ...(max !== undefined ? { max } : {}),
      item: el.def.type === 'object' ? describeObject(el, `${path}[]`) : [describe(inner.def.element, itemName, `${path}[]`)],
    }
  }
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
