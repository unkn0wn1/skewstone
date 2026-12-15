// The flat section list get_page returns. A Columns section lists column ids, and each child is its own entry.
import { columnChildLists } from '../blocks/columns'
import type { StoredBlock } from '../blocks/registry'
import { eachBlock, type BlockVisit } from '../blocks/walk'
import { previewProps } from './content'

export interface AgentSection {
  block: StoredBlock
  index: number
  parentId?: string
  column?: number
  props: Record<string, unknown>
  preview: string
}

function permutation(stack: unknown, count: number): number[] | undefined {
  if (!Array.isArray(stack) || stack.length !== count) return undefined
  const seen = new Set<number>()
  for (const index of stack) {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= count || seen.has(index)) return undefined
    seen.add(index)
  }
  return stack as number[]
}

/** Reading order: the stored permutation, or left to right when it is missing. */
function orderOf(block: StoredBlock, count: number): number[] {
  return permutation(block.props.stack, count) ?? Array.from({ length: count }, (_, index) => index)
}

function alignAt(slot: unknown): string {
  if (!slot || typeof slot !== 'object' || Array.isArray(slot)) return 'top'
  const align = (slot as { align?: unknown }).align
  return typeof align === 'string' ? align : 'top'
}

function containerSection(visit: BlockVisit, children: readonly BlockVisit[]): AgentSection {
  const lists = columnChildLists(visit.block) ?? []
  const byColumn = new Map<number, BlockVisit[]>()
  for (const child of children) {
    const column = child.column ?? 0
    const list = byColumn.get(column) ?? []
    list.push(child)
    byColumn.set(column, list)
  }
  const stored = Array.isArray(visit.block.props.columns) ? visit.block.props.columns : []
  const columns = lists.map((_, index) => ({
    align: alignAt(stored[index]),
    block_ids: (byColumn.get(index) ?? []).map((child) => child.block.id),
  }))
  const ratio = typeof visit.block.props.ratio === 'string' ? visit.block.props.ratio : '1:1'
  const gap = typeof visit.block.props.gap === 'string' ? visit.block.props.gap : 'small'
  const props: Record<string, unknown> = { ratio, gap, stack: orderOf(visit.block, lists.length), columns }
  if (typeof visit.block.props.background === 'string') props.background = visit.block.props.background
  const noun = children.length === 1 ? 'section' : 'sections'
  return { block: visit.block, index: visit.index, props, preview: `${ratio}, ${children.length} ${noun}` }
}

/** Top-level order. Inside a Columns section, children follow `stack`, then each column's block order. */
export function agentSections(blocks: readonly StoredBlock[]): AgentSection[] {
  const visits = [...eachBlock(blocks)]
  const childrenOf = new Map<string, BlockVisit[]>()
  for (const visit of visits) {
    if (visit.parentId === undefined) continue
    const list = childrenOf.get(visit.parentId) ?? []
    list.push(visit)
    childrenOf.set(visit.parentId, list)
  }
  const out: AgentSection[] = []
  for (const visit of visits) {
    if (visit.parentId !== undefined) continue
    if (!columnChildLists(visit.block)) {
      out.push({ block: visit.block, index: visit.index, props: visit.block.props, preview: previewProps(visit.block.props) })
      continue
    }
    const children = childrenOf.get(visit.block.id) ?? []
    out.push(containerSection(visit, children))
    for (const column of orderOf(visit.block, columnChildLists(visit.block)?.length ?? 0)) {
      for (const child of children) {
        if (child.column !== column) continue
        out.push({
          block: child.block,
          index: child.index,
          parentId: visit.block.id,
          column,
          props: child.block.props,
          preview: previewProps(child.block.props),
        })
      }
    }
  }
  return out
}
