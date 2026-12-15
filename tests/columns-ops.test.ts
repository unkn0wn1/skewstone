import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { columnsBlock } from '../shared/blocks/columns'
import { createDefaultRegistry, type StoredBlock } from '../shared/blocks/registry'
import { applyOps, OpError, touchesConflict, type DraftState } from '../shared/ops'
import { emptyPageDoc, validatePageDoc } from '../shared/page'
import type { TemplateRules } from '../shared/templates'
import { sectionsNow } from '../server/services/agent/sections-now'
import { textEditsInBlocks } from '../server/services/agent/page-text'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { templates, versions } from '../server/db/schema'
import { applyPageOps, createPage, getPage } from '../server/services/pages'
import { AppError } from '../server/services/errors'
import { callOperation, code } from './agent-helpers'
import { setup } from './helpers'

const registry = createDefaultRegistry([columnsBlock])
let n = 0
const ctx = { registry, newBlockId: () => `b_n${(++n).toString(36).padStart(4, '0')}` }

const quote = (id: string, text = 'A kind word.'): StoredBlock => ({ id, type: 'Quote', v: 1, props: { text, attribution: 'A volunteer' } })
const divider = (id: string): StoredBlock => ({ id, type: 'Divider', v: 1, props: { space: 'small' } })

function columns(id: string, blocks: StoredBlock[][], ratio = '1:1'): StoredBlock {
  return {
    id,
    type: 'Columns',
    v: 1,
    props: {
      ratio,
      gap: 'small',
      stack: blocks.map((_, index) => index),
      columns: blocks.map((column) => ({ align: 'top', blocks: column })),
    },
  }
}

function draft(blocks: StoredBlock[]): DraftState {
  return { doc: { ...emptyPageDoc('Page'), blocks }, meta: { slug: 'page', parentId: null } }
}

function roundTrip(state: DraftState, op: Parameters<typeof applyOps>[1][number]) {
  const before = structuredClone(state)
  const applied = applyOps(state, [op], ctx)
  const undone = applyOps(applied.state, [applied.applied[0]!.inverse], ctx)
  expect(undone.state).toEqual(before)
  return applied
}

describe('column operations', () => {
  it('adds into a column at an index and assigns ids for an initial columns list', () => {
    const start = draft([columns('b_cols', [[divider('b_left')], []])])
    const added = applyOps(start, [{ op: 'add_block', column: 0, index: 0, block: { type: 'Quote', props: { text: 'Hello' } } }], ctx)
    const slots = added.state.doc.blocks[0]!.props.columns as { blocks: StoredBlock[] }[]
    expect(slots[0]!.blocks.map((block) => block.type)).toEqual(['Quote', 'Divider'])
    expect(slots[0]!.blocks[0]!.id).toMatch(/^b_/)
    expect(added.applied[0]!.inverse).toEqual({ op: 'remove_block', blockId: slots[0]!.blocks[0]!.id })
    expect(added.applied[0]!.touches).toEqual([`block:${slots[0]!.blocks[0]!.id}`, 'block:b_cols.columns'])

    const fresh = applyOps(draft([]), [{
      op: 'add_block',
      block: {
        type: 'Columns',
        props: { columns: [{ blocks: [{ type: 'Divider', props: {} }] }, { blocks: [{ type: 'Quote', props: { text: 'Hi' } }] }] },
      },
    }], ctx)
    const nested = fresh.state.doc.blocks[0]!.props.columns as { blocks: StoredBlock[] }[]
    expect(nested[0]!.blocks[0]!.id).toMatch(/^b_/)
    expect(nested[1]!.blocks[0]).toMatchObject({ type: 'Quote', v: 1, props: { text: 'Hi' } })
    expect(new Set([fresh.state.doc.blocks[0]!.id, nested[0]!.blocks[0]!.id, nested[1]!.blocks[0]!.id]).size).toBe(3)
    const checked = validatePageDoc(fresh.state.doc, registry, null)
    expect(checked.ok).toBe(true)
  })

  it('does not treat after_block_id as a way into a column', () => {
    const start = draft([columns('b_cols', [[quote('b_child')], []]), divider('b_tail')])
    expect(() => applyOps(start, [{ op: 'add_block', afterBlockId: 'b_child', block: { type: 'Divider', props: {} } }], ctx)).toThrow(/top-level/)
    expect(() => applyOps(start, [{ op: 'add_block', column: 0, afterBlockId: 'b_cols', block: { type: 'Divider', props: {} } }], ctx)).toThrow(/column/)
    const after = applyOps(start, [{ op: 'add_block', afterBlockId: 'b_cols', block: { id: 'b_after', type: 'Divider', props: {} } }], ctx)
    expect(after.state.doc.blocks.map((block) => block.id)).toEqual(['b_cols', 'b_after', 'b_tail'])
    expect((after.state.doc.blocks[0]!.props.columns as { blocks: StoredBlock[] }[])[0]!.blocks).toHaveLength(1)
  })

  it('moves in, out, between columns and reorders inside one', () => {
    const start = draft([divider('b_top'), columns('b_cols', [[quote('b_a'), divider('b_b')], [quote('b_c')]])])
    const into = applyOps(start, [{ op: 'move_block', blockId: 'b_top', column: 1, toIndex: 0 }], ctx)
    const intoSlots = into.state.doc.blocks[0]!.props.columns as { blocks: StoredBlock[] }[]
    expect(into.state.doc.blocks.map((block) => block.id)).toEqual(['b_cols'])
    expect(intoSlots[1]!.blocks.map((block) => block.id)).toEqual(['b_top', 'b_c'])

    const across = applyOps(into.state, [{ op: 'move_block', blockId: 'b_a', column: 1, toIndex: 1 }], ctx)
    const acrossSlots = across.state.doc.blocks[0]!.props.columns as { blocks: StoredBlock[] }[]
    expect(acrossSlots[0]!.blocks.map((block) => block.id)).toEqual(['b_b'])
    expect(acrossSlots[1]!.blocks.map((block) => block.id)).toEqual(['b_top', 'b_a', 'b_c'])

    const reordered = applyOps(across.state, [{ op: 'move_block', blockId: 'b_c', column: 1, toIndex: 0 }], ctx)
    const reorderedSlots = reordered.state.doc.blocks[0]!.props.columns as { blocks: StoredBlock[] }[]
    expect(reorderedSlots[1]!.blocks.map((block) => block.id)).toEqual(['b_c', 'b_top', 'b_a'])

    const out = applyOps(reordered.state, [{ op: 'move_block', blockId: 'b_c', toIndex: 0 }], ctx)
    expect(out.state.doc.blocks.map((block) => block.id)).toEqual(['b_c', 'b_cols'])
    expect((out.state.doc.blocks[1]!.props.columns as { blocks: StoredBlock[] }[])[1]!.blocks.map((block) => block.id)).toEqual(['b_top', 'b_a'])
  })

  it('refuses a Columns, Hero or VideoHero child and a columns prop', () => {
    const start = draft([columns('b_cols', [[], []])])
    expect(() => applyOps(start, [{ op: 'move_block', blockId: 'b_cols', column: 0, toIndex: 0 }], ctx)).toThrow(/cannot sit inside/)
    const withHero = draft([columns('b_cols', [[], []]), { id: 'b_hero', type: 'Hero', v: 1, props: { heading: 'Hi' } }])
    expect(() => applyOps(withHero, [{ op: 'move_block', blockId: 'b_hero', column: 0, toIndex: 0 }], ctx)).toThrow(/hero/i)
    expect(() => applyOps(start, [{ op: 'add_block', column: 0, block: { type: 'VideoHero', props: {} } }], ctx)).toThrow(/video hero/i)
    expect(() => applyOps(start, [{ op: 'update_props', blockId: 'b_cols', props: { columns: [] } }], ctx)).toThrow(/add_component, edit_component on the child id, move_component or remove_component/)
    expect(start.doc.blocks[0]!.props.columns).toHaveLength(2)
  })

  it('refuses a ratio that does not match the column count at validation, and keeps the count', () => {
    const start = draft([columns('b_cols', [[], []])])
    const changed = applyOps(start, [{ op: 'update_props', blockId: 'b_cols', props: { ratio: '1:1:1' } }], ctx)
    expect(changed.state.doc.blocks[0]!.props.ratio).toBe('1:1:1')
    expect(changed.state.doc.blocks[0]!.props.columns).toHaveLength(2)
    const checked = validatePageDoc(changed.state.doc, registry, null)
    expect(checked.ok).toBe(false)
    if (!checked.ok) expect(checked.issues[0]).toMatchObject({ message: 'A 1:1:1 section needs 3 columns.' })
  })

  it('patches stack and align, and each inverse restores the document', () => {
    const start = draft([divider('b_top'), columns('b_cols', [[quote('b_a')], [divider('b_b')]])])
    roundTrip(start, { op: 'add_block', column: 0, index: 1, block: { type: 'Divider', props: { space: 'large' } } })
    roundTrip(start, { op: 'move_block', blockId: 'b_top', column: 0, toIndex: 0 })
    roundTrip(start, { op: 'move_block', blockId: 'b_a', column: 1, toIndex: 0 })
    roundTrip(start, { op: 'move_block', blockId: 'b_a', toIndex: 0 })
    roundTrip(start, { op: 'remove_block', blockId: 'b_a' })
    roundTrip(start, { op: 'update_props', blockId: 'b_a', props: { text: 'Changed' } })
    roundTrip(start, { op: 'update_props', blockId: 'b_cols', props: { stack: [1, 0] } })
    roundTrip(start, { op: 'update_props', blockId: 'b_cols', props: { align: ['bottom', 'middle'] } })
    roundTrip(start, { op: 'set_block_css', blockId: 'b_a', css: '.a { color: red }' })
    roundTrip(start, { op: 'update_props', blockId: 'b_cols', props: { gap: 'large' } })

    const stacked = applyOps(start, [{ op: 'update_props', blockId: 'b_cols', props: { stack: [1, 0], align: ['bottom', 'middle'] } }], ctx)
    expect(stacked.state.doc.blocks[1]!.props.stack).toEqual([1, 0])
    const slots = stacked.state.doc.blocks[1]!.props.columns as { align: string; blocks: StoredBlock[] }[]
    expect(slots.map((slot) => slot.align)).toEqual(['bottom', 'middle'])
    expect(slots[0]!.blocks[0]!.id).toBe('b_a')
    expect(stacked.applied[0]!.inverse).toMatchObject({ op: 'update_props', props: { stack: [0, 1], align: ['top', 'top'] } })
    expect(stacked.applied[0]!.inverse).not.toHaveProperty('props.columns')
    expect(JSON.stringify(stacked.applied[0]!.inverse)).not.toContain('b_a')
  })

  it('lets two child edits proceed and makes a restructure conflict', () => {
    const start = draft([columns('b_cols', [[quote('b_a', 'One')], [quote('b_b', 'Two')]])])
    const left = applyOps(start, [{ op: 'update_props', blockId: 'b_a', props: { text: 'Left' } }], ctx)
    const right = applyOps(start, [{ op: 'update_props', blockId: 'b_b', props: { text: 'Right' } }], ctx)
    expect(touchesConflict(left.applied[0]!.touches, right.applied[0]!.touches)).toEqual([])
    expect(left.applied[0]!.touches).toEqual(['block:b_a.text'])
    const moved = applyOps(start, [{ op: 'move_block', blockId: 'b_a', column: 1, toIndex: 0 }], ctx)
    const added = applyOps(start, [{ op: 'add_block', column: 0, block: { type: 'Divider', props: {} } }], ctx)
    expect(touchesConflict(moved.applied[0]!.touches, added.applied[0]!.touches)).toEqual(['block:b_cols.columns'])
    expect(moved.applied[0]!.touches).toContain('order:b_a')
    const removed = applyOps(start, [{ op: 'remove_block', blockId: 'b_b' }], ctx)
    expect(touchesConflict(removed.applied[0]!.touches, right.applied[0]!.touches)).toEqual(['block:b_b.*'])
  })

  it('names the parent when the page has two Columns sections', () => {
    const start = draft([columns('b_one', [[], []]), columns('b_two', [[], []])])
    expect(() => applyOps(start, [{ op: 'add_block', column: 0, block: { type: 'Divider', props: {} } }], ctx)).toThrow(/parent_id/)
    const added = applyOps(start, [{ op: 'add_block', column: 1, parentId: 'b_two', block: { id: 'b_new1', type: 'Divider', props: {} } }], ctx)
    const second = added.state.doc.blocks[1]!.props.columns as { blocks: StoredBlock[] }[]
    expect(second[1]!.blocks.map((block) => block.id)).toEqual(['b_new1'])
    expect((added.state.doc.blocks[0]!.props.columns as { blocks: StoredBlock[] }[])[0]!.blocks).toHaveLength(0)
  })

  it('lists the whole tree in sections_now and edits text inside a column', () => {
    const blocks = [divider('b_top'), columns('b_cols', [[quote('b_a', 'Hello there')], []])]
    expect(sectionsNow(blocks)).toEqual([
      { block_id: 'b_top', type: 'Divider' },
      { block_id: 'b_cols', type: 'Columns' },
      { block_id: 'b_a', type: 'Quote', parent_id: 'b_cols', column: 0 },
    ])
    const edited = textEditsInBlocks(blocks, 'Hello', 'Goodbye', {})
    expect(edited.ops).toEqual([{ op: 'update_props', blockId: 'b_a', props: { text: 'Goodbye there' } }])
    const applied = applyOps(draft(blocks), edited.ops, ctx)
    const child = (applied.state.doc.blocks[1]!.props.columns as { blocks: StoredBlock[] }[])[0]!.blocks[0]!
    expect(child.props.text).toBe('Goodbye there')
  })
})

describe('column operations through the agent gateway', () => {
  function site() {
    const s = setup()
    s.ctx.registry = createDefaultRegistry([columnsBlock])
    s.runtime.registry = s.ctx.registry
    const pack = s.ctx.db.select().from(templates).where(eq(templates.siteId, s.ctx.siteId)).all().find((row) => row.key === 'standard')
    const version = s.ctx.db.select().from(versions).where(eq(versions.id, pack!.publishedVersionId!)).get()
    const doc = version!.doc as TemplateRules
    s.ctx.db.update(versions).set({ doc: { ...doc, allowedBlocks: [...doc.allowedBlocks, 'Columns'] } }).where(eq(versions.id, version!.id)).run()
    const { page } = createPage(s.ctx, s.editor, { title: 'Columns', template: 'standard', slug: 'columns' })
    const made = createAgentToken(s.ctx, s.admin, { name: 'Columns', access: 'draft', rules: [] })
    const agent = authenticateAgent(s.ctx, made.secret, null)
    return { ...s, pageId: page.id, agent }
  }

  it('refuses a ratio mismatch from the page service and a role without page.edit', async () => {
    const s = site()
    const added = applyPageOps(s.ctx, s.editor, s.pageId, 0, [{ op: 'add_block', block: { id: 'b_cols', type: 'Columns', props: { columns: [{ blocks: [] }, { blocks: [] }] } } }])
    expect(added.doc.blocks[0]!.props.ratio).toBe('1:1')
    let failed: AppError | undefined
    try {
      applyPageOps(s.ctx, s.editor, s.pageId, added.revision, [{ op: 'update_props', blockId: 'b_cols', props: { ratio: '1:1:1:1' } }])
    } catch (error) {
      if (error instanceof AppError) failed = error
    }
    expect(failed?.code).toBe('validation_failed')
    expect(getPage(s.ctx, s.pageId).doc.blocks[0]!.props.ratio).toBe('1:1')
    let roleError: AppError | undefined
    try {
      applyPageOps(s.ctx, { id: s.editor.id, role: 'none', isOperator: false }, s.pageId, getPage(s.ctx, s.pageId).revision, [{ op: 'add_block', column: 0, block: { type: 'Divider', props: {} } }])
    } catch (error) {
      if (error instanceof AppError) roleError = error
    }
    expect(roleError?.code).toBe('forbidden')
    const reader = createAgentToken(s.ctx, s.admin, { name: 'Reader', access: 'read', rules: [] })
    expect(await code(() => callOperation(s.ctx, authenticateAgent(s.ctx, reader.secret, null), 'add_component', { page_id: s.pageId, type: 'Divider', props: {}, column: 0, reason: 'The owner asked, but this token cannot edit.' }))).toBe('forbidden')
  })

  it('adds, moves, edits and removes a child, then discard restores the page', () => {
    const s = site()
    applyPageOps(s.ctx, s.editor, s.pageId, 0, [{ op: 'add_block', block: { id: 'b_cols', type: 'Columns', props: { columns: [{ blocks: [] }, { blocks: [] }] } } }])
    const reason = 'The owner asked for a column.'
    const added = callOperation(s.ctx, s.agent, 'add_component', { page_id: s.pageId, type: 'Quote', props: { text: 'Hello there.', attribution: 'A volunteer' }, column: 0, index: 0, reason }) as {
      change: { id: string }
      result: { sections_now: { block_id: string; type: string; parent_id?: string; column?: number }[] }
    }
    const child = added.result.sections_now.find((section) => section.type === 'Quote')
    expect(child).toEqual({ block_id: expect.stringMatching(/^b_/), type: 'Quote', parent_id: 'b_cols', column: 0 })
    expect(added.result.sections_now.find((section) => section.type === 'Columns')).toEqual({ block_id: 'b_cols', type: 'Columns' })
    const moved = callOperation(s.ctx, s.agent, 'move_component', { page_id: s.pageId, block_id: child!.block_id, to_index: 0, column: 1, change_id: added.change.id, reason }) as { result: { sections_now: { block_id: string; column?: number }[] } }
    expect(moved.result.sections_now.find((section) => section.block_id === child!.block_id)?.column).toBe(1)
    callOperation(s.ctx, s.agent, 'edit_component', { page_id: s.pageId, block_id: child!.block_id, props: { text: 'Goodbye there.' }, change_id: added.change.id, reason })
    callOperation(s.ctx, s.agent, 'edit_text', { page_id: s.pageId, find: 'Goodbye', replace: 'Welcome', change_id: added.change.id, reason })
    const rich = callOperation(s.ctx, s.agent, 'add_component', {
      page_id: s.pageId,
      type: 'RichText',
      column: 0,
      props: { content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Stay.' }] }] } },
      change_id: added.change.id,
      reason,
    }) as { result: { sections_now: { block_id: string; type: string }[] } }
    const richId = rich.result.sections_now.find((section) => section.type === 'RichText')!.block_id
    const inserted = callOperation(s.ctx, s.agent, 'insert_rich_text', { page_id: s.pageId, block_id: richId, markdown: 'More.', change_id: added.change.id, reason }) as { result: { now_reads: string } }
    expect(inserted.result.now_reads).toContain('More.')
    callOperation(s.ctx, s.agent, 'set_block_css', { page_id: s.pageId, block_id: child!.block_id, css: '.quote { color: #112233 }', change_id: added.change.id, reason })
    callOperation(s.ctx, s.agent, 'remove_component', { page_id: s.pageId, block_id: child!.block_id, change_id: added.change.id, reason })
    callOperation(s.ctx, s.agent, 'discard_change', { change_id: added.change.id, reason: 'The owner changed their mind.' })
    const back = getPage(s.ctx, s.pageId).doc.blocks
    expect(back).toHaveLength(1)
    expect(back[0]!.id).toBe('b_cols')
    expect((back[0]!.props.columns as { blocks: unknown[] }[]).every((slot) => slot.blocks.length === 0)).toBe(true)
  })
})
