// Tree placement for Columns. applyOps calls these; the page op list stays in ops.ts.
import { columnChildError, columnChildLists, COLUMNS_TYPE, COLUMN_ALIGNS } from './blocks/columns'
import type { StoredBlock } from './blocks/registry'
import { eachBlock, type BlockVisit } from './blocks/walk'
import { cloneDraft } from './clone'
import type { PageDoc } from './page'
import { OpError, type AppliedOp, type ApplyContext, type InternalOp, type Op } from './ops'

type ColumnAlign = (typeof COLUMN_ALIGNS)[number]

interface ColumnSlot {
  align?: string
  blocks: StoredBlock[]
}

type AddOp = Extract<Op, { op: 'add_block' }>
type MoveOp = Extract<Op, { op: 'move_block' }> & { parentId?: string }
type UpdateOp = Extract<Op, { op: 'update_props' }>
type RestoreOp = Extract<InternalOp, { op: 'restore_block' }>

export type BlockOp = Extract<InternalOp, { op: 'add_block' | 'restore_block' | 'update_props' | 'set_block_css' | 'move_block' | 'remove_block' }>

const COLUMNS_KEY_MESSAGE = 'Use add_component, edit_component on the child id, move_component or remove_component.'

export function findBlock(doc: PageDoc, id: string): BlockVisit | undefined {
  for (const visit of eachBlock(doc.blocks)) if (visit.block.id === id) return visit
  return undefined
}

function requireBlock(doc: PageDoc, id: string, path: string): BlockVisit {
  const found = findBlock(doc, id)
  if (!found) throw new OpError('That section no longer exists. It may have been removed by someone else.', path, 'missing_block')
  return found
}

function idsOnPage(doc: PageDoc): Set<string> {
  return new Set([...eachBlock(doc.blocks)].map((visit) => visit.block.id))
}

function slotsOf(block: StoredBlock): ColumnSlot[] | undefined {
  if (!columnChildLists(block)) return undefined
  const columns = block.props.columns
  if (!Array.isArray(columns)) return undefined
  return columns.map((column) => {
    if (!column || typeof column !== 'object' || Array.isArray(column)) return { blocks: [] }
    const slot = column as { align?: unknown; blocks?: unknown }
    const blocks = Array.isArray(slot.blocks) ? (slot.blocks as StoredBlock[]) : []
    return typeof slot.align === 'string' ? { align: slot.align, blocks } : { blocks }
  })
}

function writeSlots(doc: PageDoc, parentId: string, slots: ColumnSlot[]): void {
  const index = doc.blocks.findIndex((block) => block.id === parentId)
  const parent = doc.blocks[index]
  if (!parent) throw new OpError('That section no longer exists. It may have been removed by someone else.', 'blockId', 'missing_block')
  doc.blocks[index] = { ...parent, props: { ...parent.props, columns: slots } }
}

function clampIndex(index: number, length: number): number {
  return Math.max(0, Math.min(index, length))
}

function freshId(ctx: ApplyContext, taken: Set<string>, path: string): string {
  for (let attempt = 0; attempt < 8; attempt++) {
    const id = ctx.newBlockId()
    if (!taken.has(id)) return id
  }
  throw new OpError('Could not assign a section id.', path)
}

function prepareChild(raw: unknown, ctx: ApplyContext, taken: Set<string>, path: string): StoredBlock {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new OpError('A column needs a section.', path)
  const record = raw as Record<string, unknown>
  if (typeof record.type !== 'string' || !record.type) throw new OpError('A column needs a section type.', `${path}.type`)
  const refused = columnChildError(record.type)
  if (refused) throw new OpError(refused, `${path}.type`)
  const def = ctx.registry.get(record.type)
  if (!def) throw new OpError(`"${record.type}" is not a section type.`, `${path}.type`)
  const supplied = typeof record.id === 'string' ? record.id : undefined
  if (supplied && taken.has(supplied)) throw new OpError('That section is already on the page.', `${path}.id`)
  const id = supplied ?? freshId(ctx, taken, `${path}.id`)
  taken.add(id)
  const props = record.props && typeof record.props === 'object' && !Array.isArray(record.props) ? (record.props as Record<string, unknown>) : {}
  const block: StoredBlock = { id, type: record.type, v: typeof record.v === 'number' ? record.v : def.version, props }
  if (typeof record.css === 'string' && record.css.trim()) block.css = record.css
  return block
}

/** Fill ids (and version, when missing) on the children of a new Columns section. */
export function prepareColumnsProps(props: Record<string, unknown>, ctx: ApplyContext, taken: Set<string>, path: string): Record<string, unknown> {
  const columns = props.columns
  if (!Array.isArray(columns)) return props
  const next = columns.map((column, columnIndex) => {
    if (!column || typeof column !== 'object' || Array.isArray(column)) return column
    const slot = column as { blocks?: unknown }
    if (!Array.isArray(slot.blocks)) return column
    const blocks = slot.blocks.map((child, index) => prepareChild(child, ctx, taken, `${path}.columns.${columnIndex}.blocks.${index}`))
    return { ...slot, blocks }
  })
  return { ...props, columns: next }
}

function refuseChild(type: string, path: string): void {
  const message = columnChildError(type)
  if (message) throw new OpError(message, path)
}

interface ColumnsTarget {
  parentId: string
  slots: ColumnSlot[]
  column: number
}

function resolveTarget(doc: PageDoc, column: number, parentId: string | undefined, path: string, currentParentId?: string): ColumnsTarget {
  const id = parentId ?? currentParentId ?? onlyColumnsId(doc, path)
  const parent = requireBlock(doc, id, `${path}.parentId`)
  if (parent.block.type !== COLUMNS_TYPE || parent.parentId !== undefined) {
    throw new OpError('parent_id must be a Columns section.', `${path}.parentId`)
  }
  const slots = slotsOf(parent.block)
  if (!slots) throw new OpError('That Columns section has no columns.', `${path}.column`)
  if (column >= slots.length) throw new OpError(`There is no column ${column}. This section has ${slots.length}.`, `${path}.column`)
  return { parentId: parent.block.id, slots, column }
}

function onlyColumnsId(doc: PageDoc, path: string): string {
  const found = doc.blocks.filter((block) => block.type === COLUMNS_TYPE)
  if (found.length === 1) return found[0]!.id
  if (found.length === 0) throw new OpError('There is no Columns section on this page.', `${path}.column`)
  throw new OpError(`This page has ${found.length} Columns sections. Pass parent_id for the one column belongs to.`, `${path}.parentId`)
}

function insertChild(doc: PageDoc, target: ColumnsTarget, index: number, block: StoredBlock): number {
  const slots = target.slots.map((slot) => ({ ...slot, blocks: [...slot.blocks] }))
  const blocks = slots[target.column]!.blocks
  const at = clampIndex(index, blocks.length)
  blocks.splice(at, 0, block)
  writeSlots(doc, target.parentId, slots)
  return at
}

function removeChild(doc: PageDoc, visit: BlockVisit): StoredBlock {
  const parent = requireBlock(doc, visit.parentId!, visit.path)
  const slots = slotsOf(parent.block)
  if (!slots || visit.column === undefined) throw new OpError('That section no longer exists. It may have been removed by someone else.', visit.path, 'missing_block')
  const next = slots.map((slot) => ({ ...slot, blocks: [...slot.blocks] }))
  const [block] = next[visit.column]!.blocks.splice(visit.index, 1)
  if (!block) throw new OpError('That section no longer exists. It may have been removed by someone else.', visit.path, 'missing_block')
  writeSlots(doc, parent.block.id, next)
  return block
}

function replaceVisit(doc: PageDoc, visit: BlockVisit, block: StoredBlock): void {
  if (visit.parentId === undefined) {
    doc.blocks[visit.index] = block
    return
  }
  const parent = requireBlock(doc, visit.parentId, visit.path)
  const slots = slotsOf(parent.block)
  if (!slots || visit.column === undefined) throw new OpError('That section no longer exists. It may have been removed by someone else.', visit.path, 'missing_block')
  const next = slots.map((slot) => ({ ...slot, blocks: [...slot.blocks] }))
  next[visit.column]!.blocks[visit.index] = block
  writeSlots(doc, parent.block.id, next)
}

function structureTouches(id: string, parentIds: string[]): string[] {
  return [`block:${id}`, ...parentIds.map((parentId) => `block:${parentId}.columns`)]
}

export function applyBlockOp(doc: PageDoc, op: BlockOp, ctx: ApplyContext, path: string): { doc: PageDoc; applied: AppliedOp } {
  switch (op.op) {
    case 'add_block':
      return applyAdd(doc, op, ctx, path)
    case 'restore_block':
      return applyRestore(doc, op, path)
    case 'update_props':
      return applyUpdate(doc, op, path)
    case 'set_block_css':
      return applyCss(doc, op, path)
    case 'move_block':
      return applyMove(doc, op, path)
    case 'remove_block':
      return applyRemove(doc, op, path)
  }
}

function applyAdd(doc: PageDoc, op: AddOp, ctx: ApplyContext, path: string): { doc: PageDoc; applied: AppliedOp } {
  if (op.column !== undefined && op.afterBlockId) {
    throw new OpError('after_block_id places the section among the top-level sections. Use column to put it inside a column.', `${path}.afterBlockId`)
  }
  if (op.parentId !== undefined && op.column === undefined) throw new OpError('parent_id is used with column.', `${path}.parentId`)
  const def = ctx.registry.get(op.block.type)
  if (!def) throw new OpError(`"${op.block.type}" is not a section type.`, `${path}.block.type`)
  if (op.column !== undefined) refuseChild(op.block.type, `${path}.block.type`)
  const taken = idsOnPage(doc)
  const id = op.block.id ?? freshId(ctx, taken, `${path}.block.id`)
  if (taken.has(id)) throw new OpError('That section is already on the page.', `${path}.block.id`)
  taken.add(id)
  let props = op.block.props
  if (op.block.type === COLUMNS_TYPE) props = prepareColumnsProps(props, ctx, taken, `${path}.block.props`)
  const block: StoredBlock = { id, type: op.block.type, v: def.version, props }
  if (typeof op.block.css === 'string' && op.block.css.trim()) block.css = op.block.css
  if (op.column === undefined) return addAtTop(doc, op, block, path)
  const target = resolveTarget(doc, op.column, op.parentId, path)
  const index = insertChild(doc, target, op.index ?? target.slots[target.column]!.blocks.length, block)
  const applied: AppliedOp = {
    op: { op: 'restore_block', index, block: cloneDraft(block), parentId: target.parentId, column: target.column },
    inverse: { op: 'remove_block', blockId: block.id },
    touches: structureTouches(block.id, [target.parentId]),
  }
  return { doc, applied }
}

function addAtTop(doc: PageDoc, op: AddOp, block: StoredBlock, path: string): { doc: PageDoc; applied: AppliedOp } {
  let index = op.index ?? doc.blocks.length
  if (op.afterBlockId) {
    const anchor = findBlock(doc, op.afterBlockId)
    if (anchor?.parentId !== undefined) throw new OpError('after_block_id is a top-level section. It does not point inside a column.', `${path}.afterBlockId`)
    index = topIndex(doc, op.afterBlockId, `${path}.afterBlockId`) + 1
  }
  index = clampIndex(index, doc.blocks.length)
  doc.blocks.splice(index, 0, block)
  return {
    doc,
    applied: {
      op: { op: 'restore_block', index, block: cloneDraft(block) },
      inverse: { op: 'remove_block', blockId: block.id },
      touches: [`block:${block.id}`],
    },
  }
}

function topIndex(doc: PageDoc, id: string, path: string): number {
  const index = doc.blocks.findIndex((block) => block.id === id)
  if (index < 0) throw new OpError('That section no longer exists. It may have been removed by someone else.', path, 'missing_block')
  return index
}

function applyRestore(doc: PageDoc, op: RestoreOp, path: string): { doc: PageDoc; applied: AppliedOp } {
  if (findBlock(doc, op.block.id)) throw new OpError('That section is already on the page.', path)
  const nested = op.parentId !== undefined || op.column !== undefined
  if (op.parentId === undefined || op.column === undefined) {
    if (nested) throw new OpError('Restoring into a column needs the Columns section and the column.', path)
    const index = clampIndex(op.index, doc.blocks.length)
    doc.blocks.splice(index, 0, cloneDraft(op.block))
    return { doc, applied: { op, inverse: { op: 'remove_block', blockId: op.block.id }, touches: [`block:${op.block.id}`] } }
  }
  refuseChild(op.block.type, path)
  const target = resolveTarget(doc, op.column, op.parentId, path)
  const index = insertChild(doc, target, op.index, cloneDraft(op.block))
  const stored: RestoreOp = { ...op, index }
  return {
    doc,
    applied: { op: stored, inverse: { op: 'remove_block', blockId: op.block.id }, touches: structureTouches(op.block.id, [target.parentId]) },
  }
}

function isAlign(value: unknown): value is ColumnAlign {
  return value === 'top' || value === 'middle' || value === 'bottom'
}

function patchAlign(block: StoredBlock, align: unknown, path: string): { block: StoredBlock; previous: ColumnAlign[] } {
  const slots = slotsOf(block)
  if (!slots) throw new OpError('That Columns section has no columns.', `${path}.props.align`)
  if (!Array.isArray(align) || align.length !== slots.length || !align.every(isAlign)) {
    throw new OpError(`align lists top, middle or bottom once for each column, left to right (${slots.length}).`, `${path}.props.align`)
  }
  const previous = slots.map((slot) => (isAlign(slot.align) ? slot.align : 'top'))
  const next = slots.map((slot, index) => ({ ...slot, align: align[index]! }))
  return { block: { ...block, props: { ...block.props, columns: next } }, previous }
}

function applyUpdate(doc: PageDoc, op: UpdateOp, path: string): { doc: PageDoc; applied: AppliedOp } {
  if (Object.prototype.hasOwnProperty.call(op.props, 'css') || (op.unset ?? []).includes('css')) {
    throw new OpError('Custom CSS is not one of the section fields.', `${path}.props.css`)
  }
  const visit = requireBlock(doc, op.blockId, `${path}.blockId`)
  let block = visit.block
  if (block.type === COLUMNS_TYPE && (Object.prototype.hasOwnProperty.call(op.props, 'columns') || (op.unset ?? []).includes('columns'))) {
    throw new OpError(COLUMNS_KEY_MESSAGE, `${path}.props.columns`)
  }
  const before: Record<string, unknown> = {}
  const unsetBack: string[] = []
  const touches: string[] = []
  const patch = { ...op.props }
  if (block.type === COLUMNS_TYPE && Object.prototype.hasOwnProperty.call(patch, 'align')) {
    const patched = patchAlign(block, patch.align, path)
    block = patched.block
    before.align = patched.previous
    touches.push(`block:${op.blockId}.align`)
    delete patch.align
  }
  if (block.type === COLUMNS_TYPE && (op.unset ?? []).includes('align')) throw new OpError('Send align as the list for each column. It cannot be unset.', `${path}.unset`)
  const unset = op.unset ?? []
  for (const key of [...Object.keys(patch), ...unset]) {
    if (key in block.props) before[key] = cloneDraft(block.props[key])
    else unsetBack.push(key)
    touches.push(`block:${op.blockId}.${key}`)
  }
  const props = { ...block.props, ...cloneDraft(patch) }
  for (const key of unset) delete props[key]
  replaceVisit(doc, visit, { ...block, props })
  const applied: AppliedOp = {
    op,
    inverse: { op: 'update_props', blockId: op.blockId, props: before, ...(unsetBack.length ? { unset: unsetBack } : {}) },
    touches,
  }
  return { doc, applied }
}

function applyCss(doc: PageDoc, op: Extract<Op, { op: 'set_block_css' }>, path: string): { doc: PageDoc; applied: AppliedOp } {
  const visit = requireBlock(doc, op.blockId, `${path}.blockId`)
  const previous = visit.block.css ?? ''
  const next = op.css.trim() ? op.css : ''
  const stored: StoredBlock = { ...visit.block }
  if (next) stored.css = next
  else delete stored.css
  replaceVisit(doc, visit, stored)
  return {
    doc,
    applied: { op, inverse: { op: 'set_block_css', blockId: op.blockId, css: previous }, touches: [`block:${op.blockId}.css`] },
  }
}

interface Taken {
  block: StoredBlock
  index: number
  parentId?: string
  column?: number
}

function takeBlock(doc: PageDoc, id: string, path: string): Taken {
  const visit = requireBlock(doc, id, path)
  if (visit.parentId === undefined) {
    const [block] = doc.blocks.splice(visit.index, 1)
    return { block: block!, index: visit.index }
  }
  return { block: removeChild(doc, visit), index: visit.index, parentId: visit.parentId, column: visit.column }
}

function applyMove(doc: PageDoc, op: MoveOp, path: string): { doc: PageDoc; applied: AppliedOp } {
  if (op.parentId !== undefined && op.column === undefined) throw new OpError('parent_id is used with column.', `${path}.parentId`)
  const source = findBlock(doc, op.blockId)
  const currentParent = source?.parentId
  const taken = takeBlock(doc, op.blockId, `${path}.blockId`)
  if (op.column === undefined) {
    const to = clampIndex(op.toIndex, doc.blocks.length)
    doc.blocks.splice(to, 0, taken.block)
    const parents = taken.parentId ? [taken.parentId] : []
    return {
      doc,
      applied: moveApplied(op, taken, to, undefined, undefined, parents),
    }
  }
  refuseChild(taken.block.type, `${path}.blockId`)
  const target = resolveTarget(doc, op.column, op.parentId, path, currentParent)
  const to = insertChild(doc, target, op.toIndex, taken.block)
  const parents = [...new Set([taken.parentId, target.parentId].filter((id): id is string => !!id))]
  return { doc, applied: moveApplied(op, taken, to, target.column, target.parentId, parents) }
}

function moveApplied(op: MoveOp, taken: Taken, to: number, column: number | undefined, parentId: string | undefined, parents: string[]): AppliedOp {
  const forward: MoveOp = { op: 'move_block', blockId: op.blockId, toIndex: to, ...(column !== undefined ? { column, parentId } : {}) }
  const inverse: MoveOp = {
    op: 'move_block',
    blockId: op.blockId,
    toIndex: taken.index,
    ...(taken.column !== undefined ? { column: taken.column, parentId: taken.parentId } : {}),
  }
  const touches = parents.length ? [`order:${op.blockId}`, ...parents.map((id) => `block:${id}.columns`)] : [`order:${op.blockId}`]
  return { op: forward, inverse, touches }
}

function applyRemove(doc: PageDoc, op: Extract<Op, { op: 'remove_block' }>, path: string): { doc: PageDoc; applied: AppliedOp } {
  const visit = requireBlock(doc, op.blockId, `${path}.blockId`)
  if (visit.parentId === undefined) {
    const [block] = doc.blocks.splice(visit.index, 1)
    return {
      doc,
      applied: { op, inverse: { op: 'restore_block', index: visit.index, block: block! }, touches: [`block:${op.blockId}.*`] },
    }
  }
  const block = removeChild(doc, visit)
  return {
    doc,
    applied: {
      op,
      inverse: { op: 'restore_block', index: visit.index, block, parentId: visit.parentId, column: visit.column },
      touches: [`block:${op.blockId}.*`, `block:${visit.parentId}.columns`],
    },
  }
}
