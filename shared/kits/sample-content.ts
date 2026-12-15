// Sample content left over from a site kit. Compared by hash, so nothing is stored on the section.
// Per-site values that applyKit substitutes (media ids, embed ids, @adminUrl, other generated ids,
// and dates from the build clock) are normalised away, so two sites from the same kit share a hash.
// node:crypto: import this from the server or from tests, not from the Nuxt client.
import { createHash } from 'node:crypto'
import { sectionOwnProps } from '../blocks/columns'
import { SAMPLE_EMBED_ID, SAMPLE_MEDIA_ID } from '../blocks/library'
import { eachBlock } from '../blocks/walk'
import type { BlockRegistry } from '../blocks/registry'
import { embedIsSample } from '../embeds'
import { ID_PREFIXES } from '../ids'
import type { FieldIssue } from '../issues'
import type { PageDoc } from '../page'
import { expandKitPages } from './expand'
import { SITE_KITS } from './index'
import { KIT_PLACEHOLDERS } from './schema'

export const SAMPLE_CONTENT_MESSAGE = 'This page still has sample content from the kit'

/** The admin address applyKit writes when a kit says `@adminUrl` and the caller passes none. */
const DEFAULT_ADMIN_URL = 'https://demo-admin.skewstone.com'

const MEDIA_ID = /^med_[0-9A-Z]{26}$/
const EMBED_ID = /^emb_[0-9A-Z]{26}$/
const LONG_DATE = /\b\d{1,2}[ \u00a0\u202f]+[A-Z][a-z]+[ \u00a0\u202f]+\d{4}\b/g

const ID_RE = new RegExp(
  `^(?:${[...new Set(Object.values(ID_PREFIXES))].sort((a, b) => b.length - a.length).join('|')})_(?:[0-9A-Z]{26}|[a-z0-9]{4,16})$`,
)

const FIGURE_FIELDS = new Set(['value', 'price', 'raised', 'goal', 'amount'])

/** Phrases a kit must not invent. Adding the phrase to KIT_PLACEHOLDERS is what makes it allowed, and then the publish check flags it. */
const INVENTED_PLACEHOLDERS: { label: string; re: RegExp }[] = [
  { label: 'TBD', re: /\bTBD\b/ },
  { label: 'TBA', re: /\bTBA\b/ },
  { label: 'TODO', re: /\bTODO\b/ },
  { label: 'FIXME', re: /\bFIXME\b/ },
  { label: 'lorem ipsum', re: /lorem ipsum/i },
  { label: '[placeholder]', re: /\[(?:headline|heading|title|text|name|image|link|placeholder)\]/i },
  { label: 'xxx', re: /\bxxx+\b/i },
  { label: '£-', re: /£-/ },
  { label: '£–', re: /£\u2013/ },
  { label: 'Jane Doe', re: /\bJane Doe\b/ },
  { label: 'John Smith', re: /\bJohn Smith\b/ },
  { label: 'Your Name', re: /\bYour Name\b/ },
  { label: 'Example quote', re: /\bExample quote\b/i },
  { label: 'Sample testimonial', re: /\bSample testimonial\b/i },
]

const hashesByRegistry = new WeakMap<BlockRegistry, Set<string>>()

function substituteRefs(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(substituteRefs)
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [field, child] of Object.entries(value as Record<string, unknown>)) {
    if (field === 'media' && typeof child === 'string' && child.startsWith('@')) out[field] = SAMPLE_MEDIA_ID
    else if (field === 'embed' && typeof child === 'string' && child.startsWith('@')) out[field] = SAMPLE_EMBED_ID
    else out[field] = substituteRefs(child)
  }
  return out
}

/** Props as the page store would keep them: schema defaults filled, unknown keys dropped. */
function canonicalProps(registry: BlockRegistry, type: string, props: unknown): unknown {
  const prepared = substituteRefs(props)
  const def = registry.get(type)
  if (!def) return prepared
  const parsed = def.props.safeParse(prepared)
  return parsed.success ? parsed.data : prepared
}

function normaliseString(text: string, field: string): string {
  if (field === 'media' && (text.startsWith('@') || MEDIA_ID.test(text))) return '@media'
  if (field === 'embed' && (text.startsWith('@') || EMBED_ID.test(text))) return '@embed'
  if (ID_RE.test(text)) return '@id'
  if (text === '@adminUrl' || text === DEFAULT_ADMIN_URL || text === `${DEFAULT_ADMIN_URL}/`) return '@adminUrl'
  const withoutAdmin = text.replaceAll(`${DEFAULT_ADMIN_URL}/`, '@adminUrl').replaceAll(DEFAULT_ADMIN_URL, '@adminUrl')
  return withoutAdmin.replace(LONG_DATE, '@date')
}

function normalise(value: unknown, field: string): unknown {
  if (typeof value === 'string') return normaliseString(value, field)
  if (Array.isArray(value)) return value.map((item) => normalise(item, field))
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (child !== undefined) out[key] = normalise(child, key)
  }
  return out
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable)
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value as object).sort()) {
    const child = (value as Record<string, unknown>)[key]
    if (child !== undefined) out[key] = stable(child)
  }
  return out
}

/** Hash of one section's type and props, stable across sites created from the same kit. */
export function sampleContentHash(registry: BlockRegistry, type: string, props: unknown): string {
  const body = JSON.stringify(stable(normalise(canonicalProps(registry, type, props), '')))
  return createHash('sha256').update(type).update('\0').update(body).digest('hex')
}

function starterHashes(registry: BlockRegistry): Set<string> {
  const cached = hashesByRegistry.get(registry)
  if (cached) return cached
  const hashes = new Set<string>()
  for (const kit of Object.values(SITE_KITS)) {
    for (const page of expandKitPages(kit, new Date(0))) {
      for (const section of page.sections) hashes.add(sampleContentHash(registry, section.type, section.props))
    }
  }
  hashesByRegistry.set(registry, hashes)
  return hashes
}

/** A one-character stand-in matches the whole string. A short capital token matches a word. Anything else matches inside the string. */
function matchesPlaceholder(text: string, phrase: string): boolean {
  if (!/[A-Za-z0-9]/.test(phrase) && [...phrase].length <= 1) return text === phrase
  if (/^[A-Z]{2,5}$/.test(phrase)) return new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(text)
  return text.includes(phrase)
}

function hasPlaceholder(text: string): boolean {
  return KIT_PLACEHOLDERS.some((phrase) => matchesPlaceholder(text, phrase))
}

export interface SampleEmbed {
  provider: string
  config: Record<string, unknown>
}

function walk(value: unknown, field: string, visit: (text: string, field: string) => void): void {
  if (typeof value === 'string') {
    visit(value, field)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) walk(item, field, visit)
    return
  }
  if (!value || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) walk(child, key, visit)
}

export function embedIdsIn(props: unknown): string[] {
  const ids = new Set<string>()
  walk(props, '', (text, field) => {
    if (field === 'embed' && EMBED_ID.test(text)) ids.add(text)
  })
  return [...ids]
}

function sampleEmbed(props: unknown, embeds: ReadonlyMap<string, SampleEmbed>): boolean {
  let found = false
  walk(props, '', (text, field) => {
    if (field !== 'embed') return
    const row = embeds.get(text)
    if (row && embedIsSample(row.provider, row.config)) found = true
  })
  return found
}

function placeholderFigure(props: unknown): boolean {
  let found = false
  walk(props, '', (text) => {
    if (hasPlaceholder(text)) found = true
  })
  return found
}

const REASONS = ['starter text', 'sample embed', 'placeholder figure'] as const

/**
 * One warning per section that still has kit sample content. The path is `blocks.N` (the builder jump)
 * and the message names the section id (so an agent can edit it). Not a blocking check.
 */
export function sampleContentFindings(doc: PageDoc, registry: BlockRegistry, embeds: ReadonlyMap<string, SampleEmbed> = new Map()): FieldIssue[] {
  const starters = starterHashes(registry)
  const issues: FieldIssue[] = []
  for (const visit of eachBlock(doc.blocks)) {
    const block = visit.block
    const props = sectionOwnProps(block)
    const reasons: string[] = []
    if (starters.has(sampleContentHash(registry, block.type, block.props))) reasons.push(REASONS[0])
    if (sampleEmbed(props, embeds)) reasons.push(REASONS[1])
    if (placeholderFigure(props)) reasons.push(REASONS[2])
    if (!reasons.length) continue
    issues.push({
      path: visit.path,
      message: `${SAMPLE_CONTENT_MESSAGE} (${reasons.join(', ')}). Section ${block.id}.`,
    })
  }
  return issues
}

const SKIP_KIT_FIELDS = new Set(['customCss', 'svg', 'robotsTxt', 'file'])

/**
 * Phrases in a kit that the sample-content check would not flag.
 * A figure with no digit must be exactly one of KIT_PLACEHOLDERS. An invented stand-in fails until it is added to that list.
 */
export function kitPlaceholderProblems(kit: unknown): string[] {
  const problems: string[] = []
  const visit = (text: string, field: string) => {
    if (SKIP_KIT_FIELDS.has(field)) return
    if (FIGURE_FIELDS.has(field) && !/\d/.test(text) && !KIT_PLACEHOLDERS.some((phrase) => text === phrase)) {
      problems.push(`${field} is "${text}", which is not in KIT_PLACEHOLDERS`)
    }
    for (const invented of INVENTED_PLACEHOLDERS) {
      if (!invented.re.test(text)) continue
      const listed = KIT_PLACEHOLDERS.some((phrase) => phrase === invented.label || phrase.toLowerCase() === invented.label.toLowerCase())
      if (!listed) problems.push(`"${text}" uses ${invented.label}, which is not in KIT_PLACEHOLDERS`)
    }
  }
  walk(kit, '', visit)
  return [...new Set(problems)]
}
