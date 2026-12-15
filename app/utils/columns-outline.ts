// Outline and column edits for the page editor. The ops are the same page ops the agent sends.
import { newId } from '#shared/ids'
import { cloneDraft } from '#shared/clone'
import { COLUMN_RATIOS, COLUMN_ALIGNS, columnChildLists, type ColumnRatio } from '#shared/blocks/columns'
import { eachBlock } from '#shared/blocks/walk'
import type { StoredBlock } from '#shared/blocks/registry'

/** Hero and VideoHero open the page. Columns is the only container, and it does not nest. */
export const COLUMN_ADD_EXCLUDED = ['Hero', 'VideoHero', 'Columns'] as const

export interface OutlineBlock {
  id: string
  type: string
  index: number
  parentId: string
  column: number
}

export interface OutlineColumn {
  /** Left-to-right index. */
  index: number
  blocks: OutlineBlock[]
}

export interface OutlineEntry {
  id: string
  type: string
  index: number
  columns?: OutlineColumn[]
}

export type ColumnAlign = (typeof COLUMN_ALIGNS)[number]

/** The page type's list, without the sections a column refuses. */
export function typesForColumn(allowed: readonly string[]): string[] {
  const excluded = new Set<string>(COLUMN_ADD_EXCLUDED)
  return allowed.filter((type) => !excluded.has(type))
}

/** How many columns this section stores. The ratio wins. An unknown ratio uses the array. */
export function columnCountOf(props: Record<string, unknown>): number {
  const ratio = typeof props.ratio === 'string' ? props.ratio : ''
  if (Object.prototype.hasOwnProperty.call(COLUMN_RATIOS, ratio)) return COLUMN_RATIOS[ratio as ColumnRatio]
  return Array.isArray(props.columns) ? props.columns.length : 2
}

/** Ratios that keep this section's column count. A different count is a new section. */
export function ratiosKeepingCount(props: Record<string, unknown>): ColumnRatio[] {
  const count = columnCountOf(props)
  return (Object.keys(COLUMN_RATIOS) as ColumnRatio[]).filter((name) => COLUMN_RATIOS[name] === count)
}

/** Reading order. Omitted, it is left to right. */
export function stackOf(props: Record<string, unknown>, count = columnCountOf(props)): number[] {
  const stack = props.stack
  if (!Array.isArray(stack) || stack.length !== count || stack.some((value) => typeof value !== 'number')) {
    return Array.from({ length: count }, (_, index) => index)
  }
  return stack as number[]
}

/** Move one place in the reading order. Out of range returns the same list. */
export function moveStack(stack: readonly number[], index: number, direction: -1 | 1): number[] {
  const next = stack.slice()
  const to = index + direction
  if (to < 0 || to >= next.length) return next
  const [item] = next.splice(index, 1)
  next.splice(to, 0, item!)
  return next
}

/** Align for each column, left to right. A missing value is top. */
export function alignList(props: Record<string, unknown>, count = columnCountOf(props)): ColumnAlign[] {
  const columns = Array.isArray(props.columns) ? props.columns : []
  return Array.from({ length: count }, (_, index) => {
    const align = (columns[index] as { align?: unknown } | undefined)?.align
    return align === 'middle' || align === 'bottom' ? align : 'top'
  })
}

/** Top-level sections. A Columns section nests its columns left to right, then the blocks. */
export function pageOutline(blocks: readonly StoredBlock[]): OutlineEntry[] {
  const out: OutlineEntry[] = []
  for (const visit of eachBlock(blocks)) {
    if (visit.parentId !== undefined && visit.column !== undefined) {
      const parent = out.find((entry) => entry.id === visit.parentId)
      parent?.columns?.[visit.column]?.blocks.push({
        id: visit.block.id,
        type: visit.block.type,
        index: visit.index,
        parentId: visit.parentId,
        column: visit.column,
      })
      continue
    }
    const lists = columnChildLists(visit.block)
    out.push({
      id: visit.block.id,
      type: visit.block.type,
      index: visit.index,
      ...(lists ? { columns: lists.map((_, index) => ({ index, blocks: [] })) } : {}),
    })
  }
  return out
}

/** A copy safe to insert. Children get new ids so a duplicated Columns section stays unique. */
export function copiedSection(block: StoredBlock): { id: string; type: string; props: Record<string, unknown>; css?: string } {
  const props = cloneDraft(block.props) as Record<string, unknown>
  const columns = props.columns
  if (block.type === 'Columns' && Array.isArray(columns)) {
    for (const column of columns) {
      if (!column || typeof column !== 'object' || Array.isArray(column)) continue
      const children = (column as { blocks?: unknown }).blocks
      if (!Array.isArray(children)) continue
      for (const child of children) {
        if (child && typeof child === 'object' && !Array.isArray(child)) (child as { id: string }).id = newId('block')
      }
    }
  }
  const copy: { id: string; type: string; props: Record<string, unknown>; css?: string } = { id: newId('block'), type: block.type, props }
  if (block.css) copy.css = block.css
  return copy
}

/** The block id an issue path names, including a section inside a column. The deepest match wins. */
export function blockIdForPath(blocks: readonly StoredBlock[], path: string): { id: string; rest: string } | undefined {
  let found: { id: string; rest: string } | undefined
  for (const visit of eachBlock(blocks)) {
    if (path !== visit.path && !path.startsWith(`${visit.path}.`)) continue
    found = { id: visit.block.id, rest: path.slice(visit.path.length).replace(/^\./, '') }
  }
  return found
}
