// undo_page_op is a GUI-only draft write. Undoing an undo re-applies that change through the same path.
import { describe, expect, it } from 'vitest'
import { GUI_ONLY_OPERATIONS, OPERATIONS, agentPrincipal, guiPrincipal, invoke } from '../../server/services/agent/operations'
import { handleRpc } from '../../server/services/agent/mcp'
import { AppError } from '../../server/services/errors'
import { applyPageOps } from '../../server/services/ops/pages/apply_page_ops'
import { undoPageOp } from '../../server/services/ops/pages/undo_page_op'
import { authorise } from '../../server/services/policy/authorise'
import { createPage, getPage } from '../../server/services/pages'
import { world } from '../agent-helpers'

const REASON = 'Autosaved in the page editor'
const UNDO_REASON = 'Undone in the page editor'

type Saved = { revision: number; doc: { title: string }; opIds: string[] }

async function failure(fn: () => unknown): Promise<AppError> {
  try {
    await fn()
    expect.unreachable()
  } catch (error) {
    expect(error).toBeInstanceOf(AppError)
    return error as AppError
  }
  throw new Error('unreachable')
}

function fresh(w: Awaited<ReturnType<typeof world>>, slug: string) {
  return createPage(w.ctx, w.editor, { title: 'Draft', template: 'standard', slug }).page
}

async function setTitle(w: Awaited<ReturnType<typeof world>>, pageId: string, title: string, baseRevision = 0) {
  return (await invoke(w.ctx, guiPrincipal(w.editor), 'apply_page_ops', {
    page_id: pageId,
    base_revision: baseRevision,
    ops: [{ op: 'set_meta', title }],
    reason: REASON,
  })) as Saved
}

describe('undo_page_op', () => {
  it('undoes the snake_case body and returns the same result shape', async () => {
    const w = await world()
    const page = fresh(w, 'ot-undo-body')
    const saved = await setTitle(w, page.id, 'Winter appeal')
    const undone = (await invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
      page_id: page.id,
      op_id: saved.opIds[0],
      reason: UNDO_REASON,
    })) as Saved
    expect(Object.keys(undone).sort()).toEqual(['doc', 'meta', 'opIds', 'reviewWithdrawn', 'revision'])
    expect(undone.doc.title).toBe('Draft')
    expect(undone.opIds).toHaveLength(1)
    expect(getPage(w.ctx, page.id).doc.title).toBe('Draft')

    const legacy = GUI_ONLY_OPERATIONS.find((op) => op.name === 'undo_page_op')!
    expect(legacy.level).toBe('draft')
    expect(legacy.surfaces).toEqual(['gui'])
    expect(legacy.input).toBe(undoPageOp.input)
    expect(undoPageOp.input.safeParse(legacy.doc.example.input).success).toBe(true)
    expect(undoPageOp.effect).toBe('write')
    expect(undoPageOp.reversibility).toEqual({ kind: 'undo', undo: 'draft' })
    expect(undoPageOp.right).toEqual({ kind: 'ladder', action: 'page.edit' })
    expect(undoPageOp.audit).toEqual({ action: 'page.undo', targetType: 'page' })
    expect(() => legacy.run(w.ctx, w.agent, undefined as never)).toThrow(AppError)
  })

  it('refuses the old opId body and a missing reason', async () => {
    const w = await world()
    const page = fresh(w, 'ot-undo-shape')
    const saved = await setTitle(w, page.id, 'Winter appeal')
    const camel = await failure(() =>
      invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
        page_id: page.id,
        opId: saved.opIds[0],
        reason: UNDO_REASON,
      }),
    )
    expect(camel.code).toBe('validation_failed')
    expect(camel.message).toMatch(/opId|op_id/)
    const missing = await failure(() =>
      invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
        page_id: page.id,
        op_id: saved.opIds[0],
      }),
    )
    expect(missing.code).toBe('validation_failed')
    expect(missing.message).toMatch(/^The input to undo_page_op is not valid: reason: /)
    expect(missing.fields).toEqual([{ path: 'reason', message: expect.any(String) }])
    expect(getPage(w.ctx, page.id).doc.title).toBe('Winter appeal')
  })

  it('refuses a role without page.edit', async () => {
    // Publisher, editor and admin all have page.edit. Role none is the role that does not.
    const w = await world()
    const page = fresh(w, 'ot-undo-role')
    const saved = await setTitle(w, page.id, 'Winter appeal')
    const none = { id: w.editor.id, role: 'none' as const, isOperator: false }
    const refused = await failure(() =>
      invoke(w.ctx, guiPrincipal(none), 'undo_page_op', {
        page_id: page.id,
        op_id: saved.opIds[0],
        reason: UNDO_REASON,
      }),
    )
    expect(refused.code).toBe('forbidden')
    expect(getPage(w.ctx, page.id).doc.title).toBe('Winter appeal')
  })

  it('stays off MCP tools/list', async () => {
    const w = await world()
    const page = fresh(w, 'ot-undo-token')
    const saved = await setTitle(w, page.id, 'Winter appeal')
    const reply = handleRpc(w.ctx, w.agent, { jsonrpc: '2.0', id: 1, method: 'tools/list' }) as { result: { tools: { name: string }[] } }
    expect(reply.result.tools.map((tool) => tool.name)).not.toContain('undo_page_op')
    expect(OPERATIONS.some((op) => op.name === 'undo_page_op')).toBe(false)
    const token = await failure(() =>
      invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'undo_page_op', {
        page_id: page.id,
        op_id: saved.opIds[0],
        reason: UNDO_REASON,
      }),
    )
    expect(token.code).toBe('not_found')
    expect(token.message).toBe('There is no tool called "undo_page_op".')
    expect(getPage(w.ctx, page.id).doc.title).toBe('Winter appeal')
  })

  it('undo then redo restores the value', async () => {
    const w = await world()
    const page = fresh(w, 'ot-redo')
    const saved = await setTitle(w, page.id, 'Winter appeal')
    const undone = (await invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
      page_id: page.id,
      op_id: saved.opIds[0],
      reason: UNDO_REASON,
    })) as Saved
    expect(undone.doc.title).toBe('Draft')
    const redone = (await invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
      page_id: page.id,
      op_id: undone.opIds[0],
      reason: UNDO_REASON,
    })) as Saved
    expect(redone.doc.title).toBe('Winter appeal')
    expect(getPage(w.ctx, page.id).doc.title).toBe('Winter appeal')
  })

  it('refuses redo when someone else changed the same field since the undo', async () => {
    const w = await world()
    const page = fresh(w, 'ot-redo-conflict')
    const saved = await setTitle(w, page.id, 'Winter appeal')
    const undone = (await invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
      page_id: page.id,
      op_id: saved.opIds[0],
      reason: UNDO_REASON,
    })) as Saved
    await invoke(w.ctx, guiPrincipal(w.editor2), 'apply_page_ops', {
      page_id: page.id,
      base_revision: undone.revision,
      ops: [{ op: 'set_meta', title: 'Sam' }],
      reason: REASON,
    })
    const refused = await failure(() =>
      invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
        page_id: page.id,
        op_id: undone.opIds[0],
        reason: UNDO_REASON,
      }),
    )
    expect(refused.code).toBe('conflict')
    expect(getPage(w.ctx, page.id).doc.title).toBe('Sam')
  })

  it('undo, redo, then undo again follows the ids and ends as the first undo', async () => {
    const w = await world()
    const page = fresh(w, 'ot-undo-chain')
    const saved = await setTitle(w, page.id, 'Winter appeal')
    const undone = (await invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
      page_id: page.id,
      op_id: saved.opIds[0],
      reason: UNDO_REASON,
    })) as Saved
    const redone = (await invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
      page_id: page.id,
      op_id: undone.opIds[0],
      reason: UNDO_REASON,
    })) as Saved
    expect(redone.doc.title).toBe('Winter appeal')
    const again = (await invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
      page_id: page.id,
      op_id: redone.opIds[0],
      reason: UNDO_REASON,
    })) as Saved
    expect(again.doc.title).toBe('Draft')
    expect(getPage(w.ctx, page.id).doc.title).toBe('Draft')
    const restored = (await invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
      page_id: page.id,
      op_id: again.opIds[0],
      reason: UNDO_REASON,
    })) as Saved
    expect(restored.doc.title).toBe('Winter appeal')
  })

  it('after undo, redo and undo again, the original op counts as undone', async () => {
    const w = await world()
    const page = fresh(w, 'ot-undo-chain-flags')
    const saved = await setTitle(w, page.id, 'Winter appeal')
    let last = saved
    for (let n = 0; n < 3; n++) {
      last = (await invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
        page_id: page.id,
        op_id: n === 0 ? saved.opIds[0] : last.opIds[0],
        reason: UNDO_REASON,
      })) as Saved
    }
    expect(getPage(w.ctx, page.id).doc.title).toBe('Draft')
    const refused = await failure(() =>
      invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', { page_id: page.id, op_id: saved.opIds[0], reason: UNDO_REASON }),
    )
    expect(refused.message).toMatch(/already been undone/)
  })

  it('the registry undo of undo_page_op redoes it', async () => {
    const w = await world()
    const page = fresh(w, 'ot-undo-registry')
    const saved = await setTitle(w, page.id, 'Winter appeal')
    const body = { page_id: page.id, op_id: saved.opIds[0], reason: UNDO_REASON }
    const undone = (await invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', body)) as Saved
    expect(undone.doc.title).toBe('Draft')
    const principal = guiPrincipal(w.editor)
    const input = undoPageOp.input.parse(body)
    authorise(principal, undoPageOp, input)
    const restored = undoPageOp.undo(w.ctx, principal, input) as Saved
    expect(restored.doc.title).toBe('Winter appeal')
    expect(getPage(w.ctx, page.id).doc.title).toBe('Winter appeal')
  })

  it('apply_page_ops draft undo after a redo still finds the redone op', async () => {
    const w = await world()
    const page = fresh(w, 'ot-undo-draft')
    const body = {
      page_id: page.id,
      base_revision: 0,
      ops: [{ op: 'set_meta', title: 'Winter appeal' }],
      reason: REASON,
    }
    const saved = (await invoke(w.ctx, guiPrincipal(w.editor), 'apply_page_ops', body)) as Saved
    const undone = (await invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
      page_id: page.id,
      op_id: saved.opIds[0],
      reason: UNDO_REASON,
    })) as Saved
    const redone = (await invoke(w.ctx, guiPrincipal(w.editor), 'undo_page_op', {
      page_id: page.id,
      op_id: undone.opIds[0],
      reason: UNDO_REASON,
    })) as Saved
    expect(redone.doc.title).toBe('Winter appeal')
    const principal = guiPrincipal(w.editor)
    const input = applyPageOps.input.parse(body)
    authorise(principal, applyPageOps, input)
    const draftUndone = applyPageOps.undo(w.ctx, principal, input) as Saved
    expect(draftUndone.doc.title).toBe('Draft')
    expect(getPage(w.ctx, page.id).doc.title).toBe('Draft')
  })
})
