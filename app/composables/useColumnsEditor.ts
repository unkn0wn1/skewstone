// Column edits for the page editor. The queued ops are the GUI page ops.
import { newId } from '#shared/ids'
import { cloneDraft } from '#shared/clone'
import { columnChildLists } from '#shared/blocks/columns'
import { blockRegistry, newSectionProps, pluginSample } from '../utils/block-fields'
import { typesForColumn } from '../utils/columns-outline'
import type { PageEditor } from '../utils/page-editor'

/** Add a section inside a column. The page type's list, without Hero, VideoHero and Columns. */
export function addInColumn(editor: PageEditor, type: string, parentId: string, column: number): void {
  if (!typesForColumn(editor.allowedTypes).includes(type)) {
    editor.error = `A "${type}" section isn't allowed in a column on a ${editor.templateLabel} page.`
    return
  }
  const sample = (blockRegistry.get(type)?.sample ?? pluginSample(type) ?? {}) as Record<string, unknown>
  const block = { id: newId('block'), type, props: cloneDraft(newSectionProps(type, sample)) }
  editor.queue([{ op: 'add_block', parentId, column, block }])
  editor.select(block.id)
  editor.setColumnTarget(null)
  editor.setLeftTab('outline')
}

/** Move up or down inside one column. */
export function moveInColumn(editor: PageEditor, blockId: string, toIndex: number, column: number, parentId: string): void {
  editor.queue([{ op: 'move_block', blockId, toIndex, column, parentId }])
}

/** Move a section into another column of the same Columns section, at the end. */
export function moveToColumn(editor: PageEditor, blockId: string, column: number, parentId: string): void {
  const parent = editor.doc.blocks.find((block) => block.id === parentId)
  const length = parent ? (columnChildLists(parent)?.[column]?.length ?? 0) : 0
  editor.queue([{ op: 'move_block', blockId, toIndex: length, column, parentId }])
}
