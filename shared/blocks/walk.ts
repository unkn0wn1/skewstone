// The one walk of a page's sections. Columns is the only container, and nesting stops at one level.
import { columnChildLists } from './columns'
import type { StoredBlock } from './registry'

export interface BlockVisit {
  block: StoredBlock
  /** Path of this block in the page document, such as `blocks.2` or `blocks.2.props.columns.0.blocks.1`. */
  path: string
  parentId?: string
  /** Left-to-right column index. Omitted on a top-level section. */
  column?: number
  /** Index among its siblings, at the top or inside the column. */
  index: number
}

function isBlock(value: unknown): value is StoredBlock {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const block = value as Partial<StoredBlock>
  return typeof block.id === 'string'
    && typeof block.type === 'string'
    && typeof block.v === 'number'
    && typeof block.props === 'object'
    && block.props !== null
    && !Array.isArray(block.props)
}

/** Top-level sections, then each column's sections. A Columns section inside a column is yielded and not opened. */
export function* eachBlock(blocks: readonly StoredBlock[]): Generator<BlockVisit> {
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index]
    if (!block) continue
    const path = `blocks.${index}`
    yield { block, path, index }
    const columns = columnChildLists(block)
    if (!columns) continue
    for (let column = 0; column < columns.length; column++) {
      const children = columns[column] ?? []
      const prefix = `${path}.props.columns.${column}.blocks`
      for (let childIndex = 0; childIndex < children.length; childIndex++) {
        const child = children[childIndex]
        if (!isBlock(child)) continue
        yield { block: child, path: `${prefix}.${childIndex}`, parentId: block.id, column, index: childIndex }
      }
    }
  }
}
