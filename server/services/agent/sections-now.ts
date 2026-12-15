// The section list an add, move or remove returns. Top-level rows omit parent_id and column.
import { eachBlock } from '../../../shared/blocks/walk'
import type { StoredBlock } from '../../../shared/blocks/registry'

export interface SectionNow {
  block_id: string
  type: string
  parent_id?: string
  column?: number
}

export function sectionsNow(blocks: readonly StoredBlock[]): SectionNow[] {
  return [...eachBlock(blocks)].map((visit) => {
    const row: SectionNow = { block_id: visit.block.id, type: visit.block.type }
    if (visit.parentId === undefined) return row
    row.parent_id = visit.parentId
    row.column = visit.column
    return row
  })
}
