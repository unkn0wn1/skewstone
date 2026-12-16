// list_page_ops is a GUI-only read. A session with page.read lists draft ops. MCP does not see it.
import { describe, expect, it } from 'vitest'
import { GUI_ONLY_OPERATIONS, OPERATIONS, agentPrincipal, guiPrincipal, invoke } from '../../server/services/agent/operations'
import { handleRpc } from '../../server/services/agent/mcp'
import { AppError } from '../../server/services/errors'
import { listPageOps } from '../../server/services/ops/pages/list_page_ops'
import { listOps } from '../../server/services/pages'
import { world } from '../agent-helpers'
import { siteContentFingerprint } from './site-content'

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

describe('list_page_ops', () => {
  it('lets a GUI session list draft ops since a revision, and stores nothing', async () => {
    const w = await world()
    const before = siteContentFingerprint(w.ctx)
    const direct = listOps(w.ctx, w.pageId, 0)
    expect(direct.length).toBeGreaterThan(1)
    const listed = (await invoke(w.ctx, guiPrincipal(w.publisher), 'list_page_ops', { page_id: w.pageId })) as { items: { revision: number }[] }
    expect(listed).toEqual({ items: direct })
    const since = String(direct[0]!.revision)
    const later = (await invoke(w.ctx, guiPrincipal(w.publisher), 'list_page_ops', { page_id: w.pageId, since })) as { items: { revision: number }[] }
    expect(later.items).toEqual(direct.filter((row) => row.revision > direct[0]!.revision))
    expect(siteContentFingerprint(w.ctx)).toEqual(before)

    const legacy = GUI_ONLY_OPERATIONS.find((op) => op.name === 'list_page_ops')!
    expect(legacy.level).toBe('read')
    expect(legacy.surfaces).toEqual(['gui'])
    expect(legacy.input).toBe(listPageOps.input)
    expect(listPageOps.effect).toBe('read')
    expect('reversibility' in listPageOps).toBe(false)
    expect('undo' in listPageOps).toBe(false)
    expect(() => legacy.run(w.ctx, w.agent, undefined as never)).toThrow(AppError)
  })

  it('refuses a role without page.read', async () => {
    // Publisher, editor and admin all have page.read. Role none is the role that does not.
    const w = await world()
    const none = { id: w.publisher.id, role: 'none' as const, isOperator: false }
    const refused = await failure(() => invoke(w.ctx, guiPrincipal(none), 'list_page_ops', { page_id: w.pageId, since: 0 }))
    expect(refused.code).toBe('forbidden')
    expect(refused.message).toBe("You don't have permission to do that.")
  })

  it('stays off MCP tools/list', async () => {
    const w = await world()
    const reply = handleRpc(w.ctx, w.agent, { jsonrpc: '2.0', id: 1, method: 'tools/list' }) as { result: { tools: { name: string }[] } }
    expect(reply.result.tools.map((tool) => tool.name)).not.toContain('list_page_ops')
    expect(OPERATIONS.some((op) => op.name === 'list_page_ops')).toBe(false)
    const token = await failure(() => invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'list_page_ops', { page_id: w.pageId }))
    expect(token.code).toBe('not_found')
    expect(token.message).toBe('There is no tool called "list_page_ops".')
  })
})
