import { describe, expect, it } from 'vitest'
import { PageEditor, type EditorApi, type EditorSnapshot } from '../app/utils/page-editor'
import { addInColumn, moveInColumn, moveToColumn } from '../app/composables/useColumnsEditor'
import { columnCountOf } from '../app/utils/columns-outline'
import { emptyPageDoc, type PageDoc } from '../shared/page'
import type { Op } from '../shared/ops'

const api: EditorApi = {
  async applyOps() {
    throw new Error('not saved')
  },
  async undo() {
    throw new Error('not undone')
  },
}

function editor(doc: PageDoc = emptyPageDoc('Columns')): PageEditor {
  const snapshot: EditorSnapshot = {
    pageId: 'pg_cols',
    title: doc.title,
    path: '/columns',
    templateKey: 'standard',
    templateLabel: 'Standard',
    state: 'draft',
    hasUnpublishedChanges: false,
    doc,
    revision: 1,
    meta: { slug: 'columns', parentId: null },
    rules: {
      schemaVersion: 1,
      label: 'Standard',
      allowedBlocks: ['Hero', 'VideoHero', 'Columns', 'RichText', 'Quote', 'Image'],
      requiredBlocks: [],
      startingBlocks: [],
    },
  }
  return new PageEditor(api, snapshot, { debounceMs: 60_000 })
}

function last(ed: PageEditor): Op {
  const op = ed.pending.at(-1)
  if (!op) throw new Error('no op')
  return op
}

describe('the editor sends column ops', () => {
  it('adds a section into a column and moves it with column', () => {
    const ed = editor()
    ed.addSection('Columns')
    const columns = ed.doc.blocks[0]!
    expect(columns.type).toBe('Columns')
    expect(columnCountOf(columns.props)).toBe(2)
    expect(addInColumn(ed, 'Hero', columns.id, 1)).toBeUndefined()
    expect(ed.error).toMatch(/isn't allowed in a column/)
    expect(ed.doc.blocks).toHaveLength(1)

    addInColumn(ed, 'RichText', columns.id, 1)
    const added = last(ed)
    expect(added).toMatchObject({ op: 'add_block', column: 1, parentId: columns.id, block: { type: 'RichText' } })
    const childId = added.op === 'add_block' ? added.block.id! : ''
    expect(ed.selectedId).toBe(childId)
    const slots = ed.doc.blocks[0]!.props.columns as { blocks: { id: string }[] }[]
    expect(slots[1]!.blocks.map((block) => block.id)).toEqual([childId])
    expect(slots[0]!.blocks).toHaveLength(0)

    addInColumn(ed, 'Quote', columns.id, 1)
    const quote = last(ed)
    const quoteId = quote.op === 'add_block' ? quote.block.id! : ''
    moveInColumn(ed, quoteId, 0, 1, columns.id)
    expect(last(ed)).toMatchObject({ op: 'move_block', blockId: quoteId, toIndex: 0, column: 1, parentId: columns.id })
    moveToColumn(ed, quoteId, 0, columns.id)
    expect(last(ed)).toMatchObject({ op: 'move_block', blockId: quoteId, column: 0, parentId: columns.id })
    const moved = ed.doc.blocks[0]!.props.columns as { blocks: { id: string }[] }[]
    expect(moved[0]!.blocks.map((block) => block.id)).toEqual([quoteId])
    expect(moved[1]!.blocks.map((block) => block.id)).toEqual([childId])

    ed.select(columns.id)
    ed.updateProps(columns.id, { stack: [1, 0] })
    expect(ed.doc.blocks[0]!.props.stack).toEqual([1, 0])
    ed.updateProps(columns.id, { align: ['bottom', 'top'] })
    const aligned = ed.doc.blocks[0]!.props.columns as { align: string }[]
    expect(aligned.map((column) => column.align)).toEqual(['bottom', 'top'])
  })
})
