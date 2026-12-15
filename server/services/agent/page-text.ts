// Find and replace through every section, including sections inside a column. One walk.
import { replaceText, pathString, type ReplaceOptions } from '../../../shared/agent/content'
import { COLUMNS_TYPE } from '../../../shared/blocks/columns'
import type { StoredBlock } from '../../../shared/blocks/registry'
import { eachBlock } from '../../../shared/blocks/walk'
import type { InternalOp } from '../../../shared/ops'

export interface TextEditSample {
  where: string
  before: string
  after: string
}

export function propsDiff(before: Record<string, unknown>, after: Record<string, unknown>): { props: Record<string, unknown>; unset: string[] } | null {
  const props: Record<string, unknown> = {}
  const unset: string[] = []
  for (const key of Object.keys(after)) if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) props[key] = after[key]
  for (const key of Object.keys(before)) if (!(key in after)) unset.push(key)
  return Object.keys(props).length || unset.length ? { props, unset } : null
}

/** Props that belong to the section itself. A Columns section's children are their own sections. */
function ownProps(block: StoredBlock): Record<string, unknown> {
  if (block.type !== COLUMNS_TYPE) return block.props
  const { columns: _columns, ...rest } = block.props
  return rest
}

export function textEditsInBlocks(blocks: readonly StoredBlock[], find: string, replace: string, opts: ReplaceOptions): { ops: InternalOp[]; count: number; samples: TextEditSample[] } {
  const ops: InternalOp[] = []
  const samples: TextEditSample[] = []
  let count = 0
  for (const visit of eachBlock(blocks)) {
    const source = ownProps(visit.block)
    const edited = replaceText(source, find, replace, opts)
    const matches = edited.replacements.reduce((sum, item) => sum + item.count, 0)
    if (!matches) continue
    count += matches
    for (const item of edited.replacements.slice(0, 3)) {
      samples.push({ where: `${visit.block.id}.${pathString(item.path)}`, before: item.before, after: item.after })
    }
    const diff = propsDiff(source, edited.value)
    if (!diff) continue
    ops.push({ op: 'update_props', blockId: visit.block.id, props: diff.props, ...(diff.unset.length ? { unset: diff.unset } : {}) })
  }
  return { ops, count, samples }
}
