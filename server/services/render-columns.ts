// Columns section markup. The grid sheet lives in shared/theme-css.ts and is emitted only when a page has one.
import { h, type VNode } from 'vue'
import { COLUMN_RATIOS, type ColumnRatio } from '../../shared/blocks/columns'
import type { StoredBlock } from '../../shared/blocks/registry'
import { eachBlock } from '../../shared/blocks/walk'

const GAP_CLASS = { small: 'sp-s', medium: 'sp-m', large: 'sp-l' } as const

export function blocksOnPage(blocks: readonly StoredBlock[]): StoredBlock[] {
  return [...eachBlock(blocks)].map((visit) => visit.block)
}

function storedChild(value: unknown): StoredBlock | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const block = value as Partial<StoredBlock>
  if (typeof block.id !== 'string' || typeof block.type !== 'string' || typeof block.v !== 'number') return null
  if (!block.props || typeof block.props !== 'object' || Array.isArray(block.props)) return null
  return block as StoredBlock
}

function alignOf(value: unknown): 'top' | 'middle' | 'bottom' {
  return value === 'middle' || value === 'bottom' ? value : 'top'
}

function ratioOf(value: unknown): ColumnRatio {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(COLUMN_RATIOS, value) ? value as ColumnRatio : '1:1'
}

function gapClass(value: unknown): string {
  if (value === 'medium' || value === 'large') return GAP_CLASS[value]
  return GAP_CLASS.small
}

function backgroundClass(value: unknown): string {
  if (value === 'card') return ' bg-card'
  if (value === 'warm') return ' bg-warm'
  if (value === 'dark') return ' bg-dark'
  return ''
}

function stackOf(value: unknown, count: number): number[] {
  const fallback = Array.from({ length: count }, (_, index) => index)
  if (!Array.isArray(value) || value.length !== count) return fallback
  const seen = new Set<number>()
  for (const index of value) {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= count || seen.has(index)) return fallback
    seen.add(index)
  }
  return value as number[]
}

interface Slot {
  align: 'top' | 'middle' | 'bottom'
  blocks: StoredBlock[]
}

function slotsOf(props: Record<string, unknown>): Slot[] {
  const columns = props.columns
  if (!Array.isArray(columns)) return []
  return columns.map((column) => {
    if (!column || typeof column !== 'object' || Array.isArray(column)) return { align: 'top' as const, blocks: [] }
    const record = column as { align?: unknown; blocks?: unknown }
    const blocks = Array.isArray(record.blocks) ? record.blocks.flatMap((child) => {
      const block = storedChild(child)
      return block ? [block] : []
    }) : []
    return { align: alignOf(record.align), blocks }
  })
}

/** `div.section.sk-columns`, then one `div.sk-col` per column in stack order. `data-col` is the left-to-right slot. */
export function renderColumnsBlock(block: StoredBlock, renderChild: (child: StoredBlock) => VNode | null): VNode {
  const props = block.props
  const slots = slotsOf(props)
  const columns = stackOf(props.stack, slots.length).map((index) => {
    const slot = slots[index]
    if (!slot) return null
    return h('div', {
      class: 'sk-col',
      'data-col': String(index + 1),
      'data-align': slot.align,
    }, slot.blocks.map((child) => renderChild(child)))
  })
  return h('div', {
    class: `section sk-columns ${gapClass(props.gap)}${backgroundClass(props.background)}`,
    'data-ratio': ratioOf(props.ratio),
  }, columns)
}
