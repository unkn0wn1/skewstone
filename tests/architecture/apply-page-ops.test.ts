// apply_page_ops is a GUI-only draft write. One snake_case body, undone as a batch through undoOp.
import { describe, expect, it } from 'vitest'
import { GUI_ONLY_OPERATIONS, OPERATIONS, agentPrincipal, guiPrincipal, invoke } from '../../server/services/agent/operations'
import { AppError } from '../../server/services/errors'
import { applyPageOps } from '../../server/services/ops/pages/apply_page_ops'
import { authorise } from '../../server/services/policy/authorise'
import { createPage, getPage } from '../../server/services/pages'
import { world } from '../agent-helpers'

const REASON = 'Autosaved in the page editor'

type Saved = { revision: number; doc: { title: string; seo: { description: string | null } }; meta: { path: string }; opIds: string[]; reviewWithdrawn: boolean }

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

describe('apply_page_ops', () => {
  it('applies the snake_case body and returns the same result shape', async () => {
    const w = await world()
    const page = fresh(w, 'ot-apply')
    const saved = (await invoke(w.ctx, guiPrincipal(w.editor), 'apply_page_ops', {
      page_id: page.id,
      base_revision: 0,
      ops: [{ op: 'set_meta', title: 'Winter appeal' }],
      reason: REASON,
    })) as Saved
    expect(Object.keys(saved).sort()).toEqual(['doc', 'meta', 'opIds', 'reviewWithdrawn', 'revision'])
    expect(saved.revision).toBe(1)
    expect(saved.doc.title).toBe('Winter appeal')
    expect(saved.meta.path).toBe('/ot-apply')
    expect(saved.opIds).toHaveLength(1)
    expect(saved.reviewWithdrawn).toBe(false)
    expect(getPage(w.ctx, page.id).doc.title).toBe('Winter appeal')

    const legacy = GUI_ONLY_OPERATIONS.find((op) => op.name === 'apply_page_ops')!
    expect(legacy.level).toBe('draft')
    expect(legacy.surfaces).toEqual(['gui'])
    expect(legacy.input).toBe(applyPageOps.input)
    expect(applyPageOps.input.safeParse(legacy.doc.example.input).success).toBe(true)
    expect(applyPageOps.effect).toBe('write')
    expect(applyPageOps.reversibility).toEqual({ kind: 'undo', undo: 'draft' })
    expect(applyPageOps.audit).toEqual({ action: 'page.edited', targetType: 'page' })
    expect(() => legacy.run(w.ctx, w.agent, undefined as never)).toThrow(AppError)
  })

  it('refuses the old camelCase body and a missing reason', async () => {
    const w = await world()
    const page = fresh(w, 'ot-body')
    const camel = await failure(() =>
      invoke(w.ctx, guiPrincipal(w.editor), 'apply_page_ops', {
        page_id: page.id,
        baseRevision: 0,
        ops: [{ op: 'set_meta', title: 'Old shape' }],
        reason: REASON,
      }),
    )
    expect(camel.code).toBe('validation_failed')
    const missing = await failure(() =>
      invoke(w.ctx, guiPrincipal(w.editor), 'apply_page_ops', {
        page_id: page.id,
        base_revision: 0,
        ops: [{ op: 'set_meta', title: 'No reason' }],
      }),
    )
    expect(missing.code).toBe('validation_failed')
    expect(missing.message).toMatch(/^The input to apply_page_ops is not valid: reason: /)
    expect(missing.fields).toEqual([{ path: 'reason', message: expect.any(String) }])
    expect(getPage(w.ctx, page.id).revision).toBe(0)
  })

  it('refuses a role without page.edit', async () => {
    // Publisher, editor and admin all have page.edit. Role none is the role that does not.
    const w = await world()
    const page = fresh(w, 'ot-role')
    const none = { id: w.publisher.id, role: 'none' as const, isOperator: false }
    const refused = await failure(() =>
      invoke(w.ctx, guiPrincipal(none), 'apply_page_ops', {
        page_id: page.id,
        base_revision: 0,
        ops: [{ op: 'set_meta', title: 'Not allowed' }],
        reason: REASON,
      }),
    )
    expect(refused.code).toBe('forbidden')
    expect(getPage(w.ctx, page.id).doc.title).toBe('Draft')
  })

  it('stays off a token', async () => {
    const w = await world()
    const page = fresh(w, 'ot-token')
    expect(OPERATIONS.some((op) => op.name === 'apply_page_ops')).toBe(false)
    const token = await failure(() =>
      invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'apply_page_ops', {
        page_id: page.id,
        base_revision: 0,
        ops: [{ op: 'set_meta', title: 'From a token' }],
        reason: REASON,
      }),
    )
    expect(token.code).toBe('not_found')
    expect(token.message).toBe('There is no tool called "apply_page_ops".')
    expect(getPage(w.ctx, page.id).doc.title).toBe('Draft')
  })

  it('undoes a two-op batch and leaves an earlier op', async () => {
    const w = await world()
    const page = fresh(w, 'ot-undo')
    await invoke(w.ctx, guiPrincipal(w.editor), 'apply_page_ops', {
      page_id: page.id,
      base_revision: 0,
      ops: [{ op: 'set_meta', title: 'First' }],
      reason: REASON,
    })
    const body = {
      page_id: page.id,
      base_revision: 1,
      ops: [
        { op: 'set_seo', description: 'A short note' },
        { op: 'set_meta', title: 'Second' },
      ],
      reason: REASON,
    }
    const saved = (await invoke(w.ctx, guiPrincipal(w.editor), 'apply_page_ops', body)) as Saved
    expect(saved.revision).toBe(3)
    expect(saved.opIds).toHaveLength(2)
    expect(getPage(w.ctx, page.id).doc).toMatchObject({ title: 'Second', seo: { description: 'A short note' } })

    const principal = guiPrincipal(w.editor)
    const input = applyPageOps.input.parse(body)
    authorise(principal, applyPageOps, input)
    const restored = applyPageOps.undo(w.ctx, principal, input) as Saved
    expect(restored.doc.title).toBe('First')
    expect(restored.doc.seo.description).toBeNull()
    expect(getPage(w.ctx, page.id).doc).toMatchObject({ title: 'First', seo: { description: null } })
  })

  it('refuses undo when someone else changed the same field since', async () => {
    const w = await world()
    const page = fresh(w, 'ot-conflict')
    const body = {
      page_id: page.id,
      base_revision: 0,
      ops: [
        { op: 'set_seo', description: 'A short note' },
        { op: 'set_meta', title: 'Second' },
      ],
      reason: REASON,
    }
    const saved = (await invoke(w.ctx, guiPrincipal(w.editor), 'apply_page_ops', body)) as Saved
    await invoke(w.ctx, guiPrincipal(w.editor2), 'apply_page_ops', {
      page_id: page.id,
      base_revision: saved.revision,
      ops: [{ op: 'set_meta', title: 'Sam' }],
      reason: REASON,
    })
    const principal = guiPrincipal(w.editor)
    const input = applyPageOps.input.parse(body)
    authorise(principal, applyPageOps, input)
    const refused = await failure(() => applyPageOps.undo(w.ctx, principal, input))
    expect(refused.code).toBe('conflict')
    expect(getPage(w.ctx, page.id).doc.title).toBe('Sam')
  })
})
