// Admin change screens are the same reads for a token and a session (ADR 0005).
// list_agent_audit is the audit log. These three are the change rows and the diff.
import { describe, expect, it } from 'vitest'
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

describe('admin change screens on MCP use the same gate as the builder', () => {
  it('lists, reads and previews the same changes', async () => {
    for (const name of ['list_agent_changes', 'get_agent_change', 'preview_agent_change']) {
      const op = OPERATION_BY_NAME.get(name)!
      expect(op.level, name).toBe('read')
      expect(operationRight(op), name).toBe('settings.manage')
      expect(GUI_ONLY_OPERATIONS.some((g) => g.name === name), name).toBe(false)
    }
    expect(OPERATION_BY_NAME.get('list_agent_audit')!.path).not.toBe(OPERATION_BY_NAME.get('list_agent_changes')!.path)

    const w = await world()
    const edited = (await call(w, 'edit_text', { path: '/events', find: 'Join us', replace: 'Come', reason: REASON })) as { change: { id: string } }
    const tokenList = stripNotice(await call(w, 'list_agent_changes', {})) as { changes: { id: string }[] }
    const sessionList = (await invoke(w.ctx, guiPrincipal(w.admin), 'list_agent_changes', {})) as { changes: { id: string }[] }
    expect(tokenList).toEqual(sessionList)
    expect(tokenList.changes.map((row) => row.id)).toContain(edited.change.id)
    const id = edited.change.id
    expect(stripNotice(await call(w, 'get_agent_change', { change_id: id }))).toEqual(
      await invoke(w.ctx, guiPrincipal(w.admin), 'get_agent_change', { change_id: id }),
    )
    expect(stripNotice(await call(w, 'preview_agent_change', { change_id: id }))).toEqual(
      await invoke(w.ctx, guiPrincipal(w.admin), 'preview_agent_change', { change_id: id }),
    )
  })

  it('a publisher is forbidden the same way on both', async () => {
    const w = await world()
    const publisher = addToken(w, { name: 'Publisher changes', access: 'draft', ownerUserId: w.publisher.id })
    async function failure(fn: () => unknown) {
      try {
        await fn()
        expect.unreachable()
      } catch (error) {
        expect(error).toBeInstanceOf(AppError)
        return error as AppError
      }
    }
    const token = await failure(() => call(w, 'list_agent_changes', {}, publisher.agent))
    const session = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'list_agent_changes', {}))
    expect(token.code).toBe('forbidden')
    expect(token.message).toBe(session.message)
    expect(token.message).toBe('Only admins can see and undo agent changes.')
  })
})