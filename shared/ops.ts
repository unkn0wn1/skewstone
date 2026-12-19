// Edit operations. The GUI and the AI change drafts only through these.
// Each applied op has an inverse (for per-change undo) and a list of keys it touched (for conflicts).
// See docs/13-data-model.md#concurrent-edits-people-and-the-ai.
import { z } from 'zod'
import { blockIdSchema, listingSchema, pageTitleSchema, seoSchema, type PageDoc, type PageListing, type PageSeo } from './page'
import type { BlockRegistry, StoredBlock } from './blocks/registry'
import { cloneDraft } from './clone'
import { SECTION_CSS_MAX_BYTES } from './css/limits'
import { applyBlockOp } from './ops-columns'

export const slugSchema = z
  .string()
  .max(80, { message: 'Keep the address under 80 characters.' })
  .regex(/^$|^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'Use lower-case letters, numbers and single dashes.' })

const blockInput = z
  .object({
    // Optional id chosen by the caller (the builder picks one so it can edit the new section before the save
    // comes back). Left out, the server picks one.
    id: blockIdSchema.optional(),
    type: z.string().min(1).max(60),
    props: z.record(z.string(), z.unknown()).default({}),
    /** Author CSS for this section. Whoever can edit the section can write it (set_block_css). */
    css: z.string().max(SECTION_CSS_MAX_BYTES).optional(),
  })
  .strict()

const columnIndex = z.number().int().min(0).max(3)

const addBlockOp = z
  .object({
    op: z.literal('add_block'),
    index: z.number().int().min(0).optional(),
    afterBlockId: blockIdSchema.optional(),
    /** Left-to-right column. index is then the position inside that column. */
    column: columnIndex.optional(),
    /** The Columns section, when the page has more than one. */
    parentId: blockIdSchema.optional(),
    block: blockInput,
  })
  .strict()

const updatePropsOp = z
  .object({
    op: z.literal('update_props'),
    blockId: blockIdSchema,
    props: z.record(z.string(), z.unknown()).default({}),
    unset: z.array(z.string()).optional(),
  })
  .strict()

const moveBlockOp = z
  .object({
    op: z.literal('move_block'),
    blockId: blockIdSchema,
    toIndex: z.number().int().min(0),
    /** Left-to-right column to land in. Omitted, the section lands among the top-level sections. */
    column: columnIndex.optional(),
    /** The Columns section, when the page has more than one. */
    parentId: blockIdSchema.optional(),
  })
  .strict()
const removeBlockOp = z.object({ op: z.literal('remove_block'), blockId: blockIdSchema }).strict()
const setBlockCssOp = z
  .object({
    op: z.literal('set_block_css'),
    blockId: blockIdSchema,
    css: z.string().max(SECTION_CSS_MAX_BYTES),
  })
  .strict()

const setMetaOp = z
  .object({
    op: z.literal('set_meta'),
    title: pageTitleSchema.optional(),
    slug: slugSchema.optional(),
    parentId: z.string().nullable().optional(),
  })
  .strict()

const setSeoOp = z
  .object({
    op: z.literal('set_seo'),
    title: seoSchema.shape.title.unwrap().unwrap().nullable().optional(),
    description: seoSchema.shape.description.unwrap().unwrap().nullable().optional(),
    image: seoSchema.shape.image.unwrap().unwrap().nullable().optional(),
    canonical: seoSchema.shape.canonical.unwrap().unwrap().nullable().optional(),
    noindex: z.boolean().optional(),
    hideFromSearch: z.boolean().optional(),
  })
  .strict()

const setListingOp = z
  .object({
    op: z.literal('set_listing'),
    date: listingSchema.shape.date.unwrap().unwrap().nullable().optional(),
    tags: listingSchema.shape.tags.unwrap().optional(),
    hideFromLists: listingSchema.shape.hideFromLists.unwrap().optional(),
  })
  .strict()

/** Operations accepted from clients (GUI and AI). */
export const opSchema = z.discriminatedUnion('op', [addBlockOp, updatePropsOp, moveBlockOp, removeBlockOp, setBlockCssOp, setMetaOp, setSeoOp, setListingOp])
export const opsRequestSchema = z.object({ baseRevision: z.number().int().min(0), ops: z.array(opSchema).min(1).max(50) }).strict()

export type Op = z.infer<typeof opSchema>

/** Internal ops can carry a full stored block (used by undo of a removal). */
export type InternalOp = Op | { op: 'restore_block'; index: number; block: StoredBlock; parentId?: string; column?: number }

export interface PageMeta {
  slug: string
  parentId: string | null
}

export interface DraftState {
  doc: PageDoc
  meta: PageMeta
}

export interface AppliedOp {
  op: InternalOp
  inverse: InternalOp
  touches: string[]
}

export class OpError extends Error {
  constructor(
    message: string,
    public path: string,
    public kind: 'missing_block' | 'invalid' = 'invalid',
  ) {
    super(message)
  }
}

export interface ApplyContext {
  registry: BlockRegistry
  newBlockId: () => string
}

/**
 * Apply ops to a draft. Pure: returns a new state and the applied ops with inverses and touched keys.
 * Does not validate props against block schemas; the caller validates the whole document afterwards.
 */
export function applyOps(state: DraftState, ops: InternalOp[], ctx: ApplyContext): { state: DraftState; applied: AppliedOp[] } {
  let doc: PageDoc = cloneDraft(state.doc)
  let meta: PageMeta = { ...state.meta }
  const applied: AppliedOp[] = []

  ops.forEach((op, n) => {
    const path = `ops.${n}`
    switch (op.op) {
      case 'add_block':
      case 'restore_block':
      case 'update_props':
      case 'set_block_css':
      case 'move_block':
      case 'remove_block': {
        const result = applyBlockOp(doc, op, ctx, path)
        doc = result.doc
        applied.push(result.applied)
        break
      }
      case 'set_meta': {
        const inverse: { op: 'set_meta'; title?: string; slug?: string; parentId?: string | null } = { op: 'set_meta' }
        const touches: string[] = []
        if (op.title !== undefined) {
          inverse.title = doc.title
          doc = { ...doc, title: op.title }
          touches.push('meta.title')
        }
        if (op.slug !== undefined) {
          inverse.slug = meta.slug
          meta = { ...meta, slug: op.slug }
          touches.push('meta.slug')
        }
        if (op.parentId !== undefined) {
          inverse.parentId = meta.parentId
          meta = { ...meta, parentId: op.parentId }
          touches.push('meta.parentId')
        }
        applied.push({ op, inverse, touches })
        break
      }
      case 'set_seo': {
        const fields = ['title', 'description', 'image', 'canonical', 'noindex', 'hideFromSearch'] as const
        const inverse: Record<string, unknown> = { op: 'set_seo' }
        const seo: PageSeo = { ...doc.seo }
        const touches: string[] = []
        for (const f of fields) {
          if (op[f] === undefined) continue
          inverse[f] = f === 'hideFromSearch' ? seo.hideFromSearch === true : seo[f]
          ;(seo as Record<string, unknown>)[f] = op[f]
          touches.push(`seo.${f}`)
        }
        doc = { ...doc, seo }
        applied.push({ op, inverse: inverse as InternalOp, touches })
        break
      }
      case 'set_listing': {
        const fields = ['date', 'tags', 'hideFromLists'] as const
        const inverse: Record<string, unknown> = { op: 'set_listing' }
        const listing: PageListing = { ...doc.listing }
        const touches: string[] = []
        for (const field of fields) {
          if (op[field] === undefined) continue
          inverse[field] = listing[field]
          ;(listing as Record<string, unknown>)[field] = op[field]
          touches.push(`listing.${field}`)
        }
        doc = { ...doc, listing }
        applied.push({ op, inverse: inverse as InternalOp, touches })
        break
      }
    }
  })

  return { state: { doc, meta }, applied }
}

/** True if two sets of touched keys overlap. Moves never conflict; removing a block conflicts with any change to it. */
export function touchesConflict(a: string[], b: string[]): string[] {
  const conflicts = new Set<string>()
  const relevant = (k: string) => !k.startsWith('order:')
  const blockOf = (k: string) => (k.startsWith('block:') ? k.slice(6).split('.')[0] : null)
  for (const x of a.filter(relevant)) {
    for (const y of b.filter(relevant)) {
      if (x === y) conflicts.add(x)
      else if ((x.endsWith('.*') || y.endsWith('.*')) && blockOf(x) !== null && blockOf(x) === blockOf(y)) conflicts.add(x.endsWith('.*') ? x : y)
    }
  }
  return [...conflicts]
}
