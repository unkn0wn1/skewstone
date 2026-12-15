// Site parts by id are the same tools for a token and a session (ADR 0005).
// get_site_part stays the kind/key read. These four are the builder's id, document, versions and whole-draft save.
// edit_site_part is the draft pipeline: it does not open a content change.
import { describe, expect, it } from 'vitest'
import { changes } from '../server/db/schema'
import { operationRight } from '../server/services/agent/discovery'
import { GUI_ONLY_OPERATIONS, OPERATION_BY_NAME, guiPrincipal, invoke } from '../server/services/agent/operations'
import { AppError } from '../server/services/errors'
import { addToken, callOperation, world, type World } from './agent-helpers'

const REASON = 'The owner asked for this.'

function call(w: World, name: string, input: Record<string, unknown>, agent = w.agent) {
  return callOperation(w.ctx, agent, name, input)
}

function stripNotice(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const { site_content_notice: _notice, ...rest } = value as Record<string, unknown>
  return rest
}

function changeCount(w: World) {
  return w.ctx.db.select().from(changes).all().length
}

type MenuDoc = { schemaVersion: number; items: { id: string; label: string; target: { type: string; url?: string }; children: unknown[] }[] }
type PartView = { revision: number; doc: MenuDoc; part: { id: string } }

describe('site parts on MCP use the same gate as the builder', () => {
  it('lists, reads and versions the same part, and a whole-draft save writes no change row', async () => {
    expect(operationRight(OPERATION_BY_NAME.get('list_site_parts')!)).toBe('page.read')
    expect(operationRight(OPERATION_BY_NAME.get('get_site_part_doc')!)).toBe('page.read')
    expect(operationRight(OPERATION_BY_NAME.get('list_site_part_versions')!)).toBe('page.read')
    const edit = OPERATION_BY_NAME.get('edit_site_part')!
    expect(edit.undo?.kind).toBe('draft')
    expect(operationRight(edit)).toBe('sitePart.edit')
    const guiOnly = new Set(GUI_ONLY_OPERATIONS.map((o) => o.name))
    for (const name of ['list_site_parts', 'get_site_part_doc', 'list_site_part_versions', 'edit_site_part']) {
      expect(guiOnly.has(name), name).toBe(false)
    }
    expect(OPERATION_BY_NAME.get('get_site_part')).toBeTruthy()

    const w = await world()
    const editor = addToken(w, { name: 'Editor parts', access: 'draft', ownerUserId: w.editor.id })

    expect(stripNotice(await call(w, 'list_site_parts', {}, editor.agent))).toEqual(
      await invoke(w.ctx, guiPrincipal(w.editor), 'list_site_parts', {}),
    )
    const tokenDoc = stripNotice(await call(w, 'get_site_part_doc', { site_part_id: w.menuId }, editor.agent)) as PartView
    const sessionDoc = (await invoke(w.ctx, guiPrincipal(w.editor), 'get_site_part_doc', { site_part_id: w.menuId })) as PartView
    expect(tokenDoc).toEqual(sessionDoc)
    expect(tokenDoc.part.id).toBe(w.menuId)
    expect(stripNotice(await call(w, 'list_site_part_versions', { site_part_id: w.menuId }, editor.agent))).toEqual(
      await invoke(w.ctx, guiPrincipal(w.editor), 'list_site_part_versions', { site_part_id: w.menuId }),
    )

    const before = changeCount(w)
    const next = structuredClone(tokenDoc.doc)
    next.items[0]!.label = 'Home today'
    const tokenEdit = stripNotice(await call(w, 'edit_site_part', {
      site_part_id: w.menuId,
      base_revision: tokenDoc.revision,
      ops: [{ op: 'replace', doc: next }],
      reason: REASON,
    }, editor.agent)) as { revision: number; doc: MenuDoc }
    expect(tokenEdit.revision).toBe(tokenDoc.revision + 1)
    const sessionNext = structuredClone(tokenEdit.doc)
    sessionNext.items[0]!.label = 'Home session'
    const sessionEdit = (await invoke(w.ctx, guiPrincipal(w.editor), 'edit_site_part', {
      site_part_id: w.menuId,
      base_revision: tokenEdit.revision,
      ops: [{ op: 'replace', doc: sessionNext }],
      reason: REASON,
    })) as { revision: number; doc: MenuDoc }
    expect(sessionEdit.revision).toBe(tokenEdit.revision + 1)
    expect(sessionEdit.doc.items[0]!.label).toBe('Home session')
    expect(changeCount(w)).toBe(before)
  })

  it('a publisher cannot replace a draft, and a principal with no content role cannot read, on both', async () => {
    const w = await world()
    const publisher = addToken(w, { name: 'Publisher parts', access: 'draft', ownerUserId: w.publisher.id })
    const noneAgent = { ...w.agent, actor: { ...w.agent.actor, role: 'none' as const, isOperator: false } }
    const noneSession = { id: w.agent.actor.id, role: 'none' as const, isOperator: false }
    const doc = { schemaVersion: 1, items: [] }

    async function failure(fn: () => unknown) {
      try {
        await fn()
        expect.unreachable()
      } catch (error) {
        expect(error).toBeInstanceOf(AppError)
        return error as AppError
      }
    }

    const tokenEdit = await failure(() => call(w, 'edit_site_part', {
      site_part_id: w.menuId,
      base_revision: 0,
      ops: [{ op: 'replace', doc }],
      reason: REASON,
    }, publisher.agent))
    const sessionEdit = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'edit_site_part', {
      site_part_id: w.menuId,
      base_revision: 0,
      ops: [{ op: 'replace', doc }],
      reason: REASON,
    }))
    expect(tokenEdit.code).toBe('forbidden')
    expect(tokenEdit.message).toBe(sessionEdit.message)

    const tokenList = await failure(() => call(w, 'list_site_parts', {}, noneAgent))
    const sessionList = await failure(() => invoke(w.ctx, guiPrincipal(noneSession), 'list_site_parts', {}))
    expect(tokenList.code).toBe('forbidden')
    expect(tokenList.message).toBe(sessionList.message)
  })
})