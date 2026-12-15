// Section-level diff between two versions of a page, for the review screen ("Show changes").
import { columnChildLists, sectionOwnProps } from './blocks/columns'
import type { StoredBlock } from './blocks/registry'
import { eachBlock, type BlockVisit } from './blocks/walk'
import type { PageDoc } from './page'

export type BlockChange =
  | { kind: 'added'; blockId: string; type: string }
  | { kind: 'removed'; blockId: string; type: string }
  | { kind: 'changed'; blockId: string; type: string; fields: string[]; cssBefore?: string; cssAfter?: string }
  | { kind: 'moved'; blockId: string; type: string; from: number; to: number; fromColumn?: number | null; toColumn?: number | null }

export interface PageDiff {
  blocks: BlockChange[]
  meta: string[]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function alignOf(block: StoredBlock): string[] | undefined {
  if (!columnChildLists(block) || !Array.isArray(block.props.columns)) return undefined
  return block.props.columns.map((column) => {
    if (!column || typeof column !== 'object' || Array.isArray(column)) return 'top'
    const align = (column as { align?: unknown }).align
    return typeof align === 'string' ? align : 'top'
  })
}

function changedFields(before: StoredBlock, after: StoredBlock): string[] {
  const oldProps = sectionOwnProps(before)
  const newProps = sectionOwnProps(after)
  const fields = [...new Set([...Object.keys(oldProps), ...Object.keys(newProps)])].filter((key) => !same(oldProps[key], newProps[key]))
  if (!same(alignOf(before), alignOf(after))) fields.push('align')
  if ((before.css ?? '') !== (after.css ?? '')) fields.push('css')
  return fields
}

function pushChanged(out: BlockChange[], before: StoredBlock, after: StoredBlock) {
  const fields = changedFields(before, after)
  if (!fields.length) return
  const cssBefore = before.css ?? ''
  const cssAfter = after.css ?? ''
  if (cssBefore !== cssAfter) out.push({ kind: 'changed', blockId: after.id, type: after.type, fields, cssBefore, cssAfter })
  else out.push({ kind: 'changed', blockId: after.id, type: after.type, fields })
}

function samePlace(a: BlockVisit, b: BlockVisit): boolean {
  return a.parentId === b.parentId && a.column === b.column
}

/** Ids that stayed in this container. A block that left does not shift the ones that stayed. */
function stayed(place: BlockVisit, before: Map<string, BlockVisit>, after: Map<string, BlockVisit>): Set<string> {
  const ids = new Set<string>()
  for (const [id, oldPlace] of before) {
    const next = after.get(id)
    if (next && samePlace(oldPlace, place) && samePlace(next, place)) ids.add(id)
  }
  return ids
}

function siblingIds(visits: readonly BlockVisit[], place: BlockVisit, keep: Set<string>): string[] {
  return visits.filter((visit) => keep.has(visit.block.id) && samePlace(visit, place)).map((visit) => visit.block.id)
}

function placeMoved(id: string, beforeVisits: readonly BlockVisit[], afterVisits: readonly BlockVisit[], before: Map<string, BlockVisit>, after: Map<string, BlockVisit>): boolean {
  const oldPlace = before.get(id)!
  const newPlace = after.get(id)!
  if (!samePlace(oldPlace, newPlace)) return true
  const keep = stayed(oldPlace, before, after)
  return siblingIds(beforeVisits, oldPlace, keep).indexOf(id) !== siblingIds(afterVisits, newPlace, keep).indexOf(id)
}

function moveChange(oldPlace: BlockVisit, newPlace: BlockVisit): BlockChange {
  const change: BlockChange = { kind: 'moved', blockId: newPlace.block.id, type: newPlace.block.type, from: oldPlace.index, to: newPlace.index }
  if (oldPlace.column === undefined && newPlace.column === undefined) return change
  return { ...change, fromColumn: oldPlace.column ?? null, toColumn: newPlace.column ?? null }
}

/** before = the live version (or null for a new page), after = the version under review. */
export function diffPages(before: PageDoc | null, after: PageDoc): PageDiff {
  const blocks: BlockChange[] = []
  const meta: string[] = []
  const beforeVisits = before ? [...eachBlock(before.blocks)] : []
  const afterVisits = [...eachBlock(after.blocks)]
  const prev = new Map(beforeVisits.map((visit) => [visit.block.id, visit]))
  const next = new Map(afterVisits.map((visit) => [visit.block.id, visit]))

  for (const visit of afterVisits) {
    const old = prev.get(visit.block.id)
    if (!old) {
      blocks.push({ kind: 'added', blockId: visit.block.id, type: visit.block.type })
      continue
    }
    pushChanged(blocks, old.block, visit.block)
    if (placeMoved(visit.block.id, beforeVisits, afterVisits, prev, next)) blocks.push(moveChange(old, visit))
  }
  for (const visit of beforeVisits) if (!next.has(visit.block.id)) blocks.push({ kind: 'removed', blockId: visit.block.id, type: visit.block.type })

  if (!before || before.title !== after.title) meta.push('title')
  for (const key of Object.keys(after.seo) as (keyof PageDoc['seo'])[]) if (!before || !same(before.seo[key], after.seo[key])) meta.push(`seo.${key}`)
  return { blocks, meta: before ? meta : ['title'] }
}
