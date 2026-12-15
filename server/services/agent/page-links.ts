// Link edits address the section that owns the link. A child is updated by its own id.
import { removeLinks, replaceLinks, type LinkHit, type Path } from '../../../shared/agent/content'
import { linksInBlocks } from '../../../shared/agent/section-hits'
import { columnChildLists, sectionOwnProps } from '../../../shared/blocks/columns'
import type { BlockRegistry, StoredBlock } from '../../../shared/blocks/registry'
import type { InternalOp } from '../../../shared/ops'
import { propsDiff } from './page-text'

export interface LinkProblem {
  blockId: string
  blockType: string
  path: Path
  label: string | null
  href: string
  reason: string
}

export interface LinkEdit {
  hitCount: number
  ops: InternalOp[]
  removed: number
  changed: number
  unremovable: LinkProblem[]
  rejected: LinkProblem[]
}

function withColumns(block: StoredBlock, own: Record<string, unknown>): Record<string, unknown> {
  if (!columnChildLists(block)) return own
  return { ...own, columns: block.props.columns }
}

function groups(blocks: readonly StoredBlock[], matches: (hit: LinkHit) => boolean): { block: StoredBlock; hits: LinkHit[] }[] {
  const grouped: { block: StoredBlock; hits: LinkHit[] }[] = []
  for (const row of linksInBlocks(blocks)) {
    if (!matches(row.link)) continue
    const last = grouped[grouped.length - 1]
    if (last && last.block.id === row.block.id) last.hits.push(row.link)
    else grouped.push({ block: row.block, hits: [row.link] })
  }
  return grouped
}

function opFor(blockId: string, before: Record<string, unknown>, after: Record<string, unknown>): InternalOp | null {
  const diff = propsDiff(before, after)
  if (!diff) return null
  return { op: 'update_props', blockId, props: diff.props, ...(diff.unset.length ? { unset: diff.unset } : {}) }
}

export function countOwnLinks(blocks: readonly StoredBlock[], matches: (hit: LinkHit) => boolean): number {
  return groups(blocks, matches).reduce((sum, group) => sum + group.hits.length, 0)
}

export function removeLinkOps(blocks: readonly StoredBlock[], registry: BlockRegistry, matches: (hit: LinkHit) => boolean): LinkEdit {
  const ops: InternalOp[] = []
  const unremovable: LinkProblem[] = []
  const rejected: LinkProblem[] = []
  let hitCount = 0
  let removed = 0
  for (const group of groups(blocks, matches)) {
    hitCount += group.hits.length
    const source = sectionOwnProps(group.block)
    const result = removeLinks(source, group.hits)
    for (const item of result.unremovable) {
      unremovable.push({ blockId: group.block.id, blockType: group.block.type, path: item.path, label: item.label, href: item.href, reason: item.reason })
    }
    const parsed = registry.validate({ ...group.block, props: withColumns(group.block, result.value) }, 'props')
    if (!parsed.ok) {
      const message = parsed.issues[0]?.message ?? 'This section would not be valid.'
      for (const item of result.removed) {
        rejected.push({ blockId: group.block.id, blockType: group.block.type, path: item.path, label: item.label, href: item.href, reason: message })
      }
      continue
    }
    removed += result.removed.length
    const op = opFor(group.block.id, source, result.value)
    if (op) ops.push(op)
  }
  return { hitCount, ops, removed, changed: 0, unremovable, rejected }
}

export function replaceLinkOps(blocks: readonly StoredBlock[], matches: (hit: LinkHit) => boolean, newHref: string): LinkEdit {
  const ops: InternalOp[] = []
  let hitCount = 0
  let changed = 0
  for (const group of groups(blocks, matches)) {
    hitCount += group.hits.length
    const source = sectionOwnProps(group.block)
    const result = replaceLinks(source, group.hits, newHref)
    changed += result.changed.length
    const op = opFor(group.block.id, source, result.value)
    if (op) ops.push(op)
  }
  return { hitCount, ops, removed: 0, changed, unremovable: [], rejected: [] }
}
