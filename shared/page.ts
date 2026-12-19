// The page document. See docs/03-block-model.md and docs/13-data-model.md#page-and-section-documents.
import { z } from 'zod'
import { zodIssues, type FieldIssue } from './issues'
import { mediaId } from './blocks/define'
import { COLUMNS_TYPE } from './blocks/columns'
import { blockIdSchema, storedBlockSchema } from './blocks/stored'
import { eachBlock, type BlockVisit } from './blocks/walk'
import type { BlockRegistry, StoredBlock } from './blocks/registry'
import { checkTemplateRules, type TemplateRules } from './templates'
import { cloneDraft } from './clone'
import { CssRejected, cssIssueMessage, sanitizeCss } from './css/sanitize'

export { blockIdSchema, storedBlockSchema }

export const CURRENT_PAGE_SCHEMA_VERSION = 1

const PAGE_SECTION_CAP = 100
const PAGE_SECTION_CAP_MESSAGE = `A page can have at most ${PAGE_SECTION_CAP} sections.`

export const seoSchema = z
  .object({
    title: z.string().trim().max(70, { message: 'Keep the search title under 70 characters.' }).nullable().default(null),
    description: z.string().trim().max(160, { message: 'Keep the description under 160 characters.' }).nullable().default(null),
    image: mediaId.nullable().default(null),
    canonical: z.url({ protocol: /^https$/, message: 'Use a full https:// address.' }).nullable().default(null),
    noindex: z.boolean().default(false),
    /** Leave this page out of the visitor search box. Missing means it is included. */
    hideFromSearch: z.boolean().optional(),
  })
  .strict()

export type PageSeo = z.infer<typeof seoSchema>

export const pageTitleSchema = z.string().trim().min(1, { message: 'The page needs a title.' }).max(120, { message: 'Keep the title under 120 characters.' })

export const LISTING_TAG_MAX = 8

/** A tag is letters, numbers and single hyphens, stored lower case. */
export const listingTagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, { message: 'A tag needs at least one character.' })
  .max(24, { message: 'Keep each tag under 24 characters.' })
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'Tags use letters, numbers and single hyphens.' })

function isCalendarDay(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export const listingDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'Use a date like 2026-12-19.' })
  .refine(isCalendarDay, { message: 'That date is not a real day.' })

export const listingSchema = z
  .object({
    date: listingDateSchema.nullable().default(null),
    tags: z
      .array(listingTagSchema)
      .max(LISTING_TAG_MAX, { message: `A page can have at most ${LISTING_TAG_MAX} tags.` })
      .default([])
      .superRefine((tags, ctx) => {
        const seen = new Set<string>()
        for (const tag of tags) {
          if (seen.has(tag)) {
            ctx.addIssue({ code: 'custom', message: `The tag "${tag}" is listed twice.` })
            return
          }
          seen.add(tag)
        }
      }),
    hideFromLists: z.boolean().default(false),
  })
  .strict()

export type PageListing = z.infer<typeof listingSchema>

export const pageDocSchema = z
  .object({
    schemaVersion: z.number().int().min(1),
    title: pageTitleSchema,
    seo: seoSchema,
    listing: listingSchema.default({ date: null, tags: [], hideFromLists: false }),
    blocks: z.array(storedBlockSchema).max(PAGE_SECTION_CAP, PAGE_SECTION_CAP_MESSAGE),
  })
  .strict()

export type PageDoc = z.infer<typeof pageDocSchema>

/** Whole-document migrations: PAGE_DOC_MIGRATIONS[n] upgrades from schemaVersion n to n + 1. None yet. */
export const PAGE_DOC_MIGRATIONS: Record<number, (doc: Record<string, unknown>) => Record<string, unknown>> = {}

export class PageMigrationError extends Error {}

/** Migrate a stored document (any older version) to the current format, including every block. Pure. */
export function migratePageDoc(raw: unknown, registry: BlockRegistry): PageDoc {
  if (typeof raw !== 'object' || raw === null) throw new PageMigrationError('Page document is not an object.')
  let doc = raw as Record<string, unknown>
  let version = typeof doc.schemaVersion === 'number' ? doc.schemaVersion : 1
  if (version > CURRENT_PAGE_SCHEMA_VERSION) throw new PageMigrationError(`Page document version ${version} is newer than this builder.`)
  while (version < CURRENT_PAGE_SCHEMA_VERSION) {
    const step = PAGE_DOC_MIGRATIONS[version]
    if (!step) throw new PageMigrationError(`No page document migration from version ${version}.`)
    doc = step(cloneDraft(doc))
    version++
  }
  const parsed = pageDocSchema.safeParse({ ...doc, schemaVersion: CURRENT_PAGE_SCHEMA_VERSION })
  if (!parsed.success) throw new PageMigrationError(`Stored page document is invalid: ${parsed.error.issues[0]?.message}`)
  return { ...parsed.data, blocks: parsed.data.blocks.map((b) => registry.migrate(b as StoredBlock)) }
}

export function emptyPageDoc(title: string): PageDoc {
  return { schemaVersion: CURRENT_PAGE_SCHEMA_VERSION, title, seo: seoSchema.parse({}), listing: listingSchema.parse({}), blocks: [] }
}

/** Keep a non-empty CSS string only when the sanitiser accepts it. Blank clears the field. */
function sectionCss(value: unknown): { css?: string; issue?: string } {
  if (typeof value !== 'string' || !value.trim()) return {}
  try {
    sanitizeCss(value, { scope: 'section', mode: 'check' })
    return { css: value }
  } catch (error) {
    if (error instanceof CssRejected) return { issue: cssIssueMessage(error) }
    throw error
  }
}

interface CheckState {
  ids: Set<string>
  issues: FieldIssue[]
  kept: Map<string, StoredBlock>
}

function rememberSection(visit: BlockVisit, registry: BlockRegistry, state: CheckState): void {
  const { block, path } = visit
  if (state.ids.has(block.id)) state.issues.push({ path: `${path}.id`, message: 'Two sections have the same id.' })
  state.ids.add(block.id)
  const result = registry.validate(block, `${path}.props`)
  const css = sectionCss(block.css)
  if (css.issue) state.issues.push({ path: `${path}.css`, message: css.issue })
  if (!result.ok) state.issues.push(...result.issues)
  if (!result.ok || css.issue) return
  const stored: StoredBlock = { id: block.id, type: block.type, v: block.v, props: result.props }
  if (css.css) stored.css = css.css
  state.kept.set(path, stored)
}

function assembleSections(blocks: StoredBlock[], kept: Map<string, StoredBlock>, prefix: string): StoredBlock[] {
  return blocks.map((block, index) => {
    const path = `${prefix}.${index}`
    const stored = kept.get(path) ?? block
    if (stored.type !== COLUMNS_TYPE || !Array.isArray(stored.props.columns)) return stored
    const columns = (stored.props.columns as { blocks?: StoredBlock[] }[]).map((column, columnIndex) => ({
      ...column,
      blocks: assembleSections(column.blocks ?? [], kept, `${path}.props.columns.${columnIndex}.blocks`),
    }))
    return { ...stored, props: { ...stored.props, columns } }
  })
}

/**
 * Validate a (migrated) document: shape, every block's props, and the template's rules.
 * Returns the normalised document (defaults filled in) or the issues.
 */
export function validatePageDoc(
  doc: PageDoc,
  registry: BlockRegistry,
  rules: TemplateRules | null,
  opts: { enforceRequired: boolean } = { enforceRequired: false },
): { ok: true; doc: PageDoc } | { ok: false; issues: FieldIssue[] } {
  const shape = pageDocSchema.safeParse(doc)
  if (!shape.success) return { ok: false, issues: zodIssues(shape.error) }
  const state: CheckState = { ids: new Set(), issues: [], kept: new Map() }
  const visits = [...eachBlock(shape.data.blocks)]
  if (visits.length > PAGE_SECTION_CAP) state.issues.push({ path: 'blocks', message: PAGE_SECTION_CAP_MESSAGE })
  for (const visit of visits) rememberSection(visit, registry, state)
  if (rules) state.issues.push(...checkTemplateRules(visits, rules, opts))
  if (state.issues.length) return { ok: false, issues: state.issues }
  return { ok: true, doc: { ...shape.data, blocks: assembleSections(shape.data.blocks, state.kept, 'blocks') } }
}
