// Columns: ordinary sections side by side. See docs/decisions/0047-content-model.md#columns.
import { z } from 'zod'
import { SECTION_SPACES } from '../theme-css'
import { defineBlock, sectionBackground } from './define'
import { storedBlockSchema } from './stored'

/** Ratio preset → how many columns it stores. The only source for the count. */
export const COLUMN_RATIOS = {
  '1:1': 2,
  '2:1': 2,
  '1:2': 2,
  '1:1:1': 3,
  '1:2:1': 3,
  '1:1:1:1': 4,
} as const

export type ColumnRatio = keyof typeof COLUMN_RATIOS

/** The Spacer scale. small is the default. */
export const COLUMN_GAPS = SECTION_SPACES

/** Per column, drawn as align-self. */
export const COLUMN_ALIGNS = ['top', 'middle', 'bottom'] as const

/** Columns is the only container. Hero and VideoHero stay the page opening. */
export const REFUSED_COLUMN_CHILDREN = ['Columns', 'Hero', 'VideoHero'] as const

export const COLUMNS_TYPE = 'Columns'

const COLUMN_BLOCK_CAP = 12

type RefusedChild = (typeof REFUSED_COLUMN_CHILDREN)[number]

const RATIO_NAMES = Object.keys(COLUMN_RATIOS) as [ColumnRatio, ...ColumnRatio[]]

function defaultStack(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index)
}

function isRefused(type: string): type is RefusedChild {
  return (REFUSED_COLUMN_CHILDREN as readonly string[]).includes(type)
}

/** Why this type cannot sit in a column, or undefined when it can. */
export function columnChildError(type: string): string | undefined {
  if (!isRefused(type)) return undefined
  return refusedMessage(type)
}

function refusedMessage(type: RefusedChild): string {
  switch (type) {
    case 'Columns':
      return 'Columns cannot sit inside another Columns section.'
    case 'Hero':
      return 'Move the hero to the top of the page. It cannot sit in a column.'
    case 'VideoHero':
      return 'Move the video hero to the top of the page. It cannot sit in a column.'
  }
}

/** Why `stack` is not a permutation of 0..count-1. Omitted is the left-to-right order, which is valid. */
function stackMessage(stack: number[] | undefined, count: number): string | undefined {
  const values = stack ?? defaultStack(count)
  if (values.length !== count) return `List each of the ${count} columns once.`
  const seen = new Set<number>()
  for (const index of values) {
    if (index < 0 || index >= count) return `There is no column ${index}. Use 0 to ${count - 1}.`
    if (seen.has(index)) return `Column ${index} is listed twice. List each column once.`
    seen.add(index)
  }
  return undefined
}

function refusedIssues(columns: { blocks: { type: string }[] }[]): { path: (string | number)[]; message: string }[] {
  const issues: { path: (string | number)[]; message: string }[] = []
  columns.forEach((column, columnIndex) => {
    column.blocks.forEach((block, index) => {
      if (!isRefused(block.type)) return
      issues.push({
        path: ['columns', columnIndex, 'blocks', index, 'type'],
        message: refusedMessage(block.type),
      })
    })
  })
  return issues
}

const columnSchema = z
  .object({
    align: z.enum(COLUMN_ALIGNS, { message: 'Align a column to the top, middle or bottom.' }).default('top'),
    blocks: z.array(storedBlockSchema).max(COLUMN_BLOCK_CAP, `A column holds at most ${COLUMN_BLOCK_CAP} sections.`),
  })
  .strict()

const columnsPropsSchema = z
  .object({
    ratio: z.enum(RATIO_NAMES, { message: 'Use 1:1, 2:1, 1:2, 1:1:1, 1:2:1 or 1:1:1:1.' }).default('1:1'),
    gap: z.enum(COLUMN_GAPS, { message: 'Gap is small, medium or large.' }).default('small'),
    stack: z.array(z.number().int({ message: 'Use a column number.' })).optional(),
    columns: z.array(columnSchema),
    background: sectionBackground,
  })
  .strict()
  .superRefine((value, ctx) => {
    const count = COLUMN_RATIOS[value.ratio]
    if (value.columns.length !== count) {
      ctx.addIssue({ code: 'custom', path: ['columns'], message: `A ${value.ratio} section needs ${count} columns.` })
    }
    const stack = stackMessage(value.stack, count)
    if (stack) ctx.addIssue({ code: 'custom', path: ['stack'], message: stack })
    for (const issue of refusedIssues(value.columns)) ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message })
  })
  .overwrite((value) => {
    if (value.stack !== undefined) return value
    return { ...value, stack: defaultStack(COLUMN_RATIOS[value.ratio]) }
  })

/** Props that belong to the section. A Columns section's children are not part of it. */
export function sectionOwnProps(block: { type: string; props: Record<string, unknown> }): Record<string, unknown> {
  if (block.type !== COLUMNS_TYPE) return block.props
  const { columns: _columns, ...rest } = block.props
  return rest
}

/** Left-to-right child lists, when this block is Columns and `columns` is an array. */
export function columnChildLists(block: { type: string; props: Record<string, unknown> }): unknown[][] | undefined {
  if (block.type !== COLUMNS_TYPE) return undefined
  const columns = block.props.columns
  if (!Array.isArray(columns)) return undefined
  return columns.map((column) => {
    if (!column || typeof column !== 'object' || Array.isArray(column)) return []
    const blocks = (column as { blocks?: unknown }).blocks
    return Array.isArray(blocks) ? blocks : []
  })
}

export const columnsBlock = defineBlock({
  type: COLUMNS_TYPE,
  version: 1,
  label: 'Columns',
  category: 'Text',
  tier: 'core',
  group: 'Layout',
  ai: {
    purpose: 'Ordinary sections side by side. On a narrow screen they stack in one reading order.',
    useWhen: 'Two or more sections should sit next to each other, such as a story beside a photo section, or three short offers.',
    pairsWith: ['RichText', 'Image', 'Quote', 'CallToAction'],
    avoidWhen: 'The page should open on a hero. A hero cannot sit in a column, and a Columns section cannot sit inside another.',
    fields: 'ratio is 1:1 (default), 2:1, 1:2, 1:1:1, 1:2:1 or 1:1:1:1. It sets the column count and cannot change afterwards. gap is small (default), medium or large. stack is the reading order, one permutation of the column indexes. align is top, middle or bottom for each column, left to right, and it does not include the blocks. Children are added with add_component and column, and parent_id when the page has more than one Columns section. Do not send columns on edit_component.',
    good: {
      note: 'Two columns, a wide right side, with the children added into a column rather than pasted into the props.',
      props: { ratio: '1:2', gap: 'small', columns: [{ blocks: [] }, { blocks: [] }] },
    },
    bad: {
      note: 'A hero inside a column, or a Columns section nested inside another.',
      props: { columns: [{ blocks: [{ type: 'Hero', props: { heading: 'Open' } }] }, { blocks: [] }] },
    },
  },
  props: columnsPropsSchema,
  sample: { columns: [{ blocks: [] }, { blocks: [] }] },
})
