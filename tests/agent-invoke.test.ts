// Principal + invoke middle tier; MCP and agent REST share one path.
import { describe, expect, it } from 'vitest'
import { handleRpc, type RpcRequest } from '../server/services/agent/mcp'
import { structuredError } from '../server/services/agent/error-catalog'
import { agentPrincipal, invoke, requireAgentToken } from '../server/services/agent/operations'
import { AppError } from '../server/services/errors'
import { addToken, world, callOperation } from './agent-helpers'

const rpc = (method: string, params: Record<string, unknown> = {}): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

async function capture(fn: () => unknown) {
  try {
    return { ok: true as const, body: await fn() }
  } catch (e) {
    if (e instanceof AppError) return { ok: false as const, body: { error: structuredError(e) } }
    throw e
  }
}

describe('Principal + invoke', () => {
  it('agentPrincipal carries actor + via + tokenId; rights are not keyed by via', async () => {
    const w = await world()
    const p = agentPrincipal(w.agent, 'mcp')
    expect(p).toMatchObject({ actor: w.agent.actor, via: 'mcp', tokenId: w.agent.token.id })
    expect(p).not.toHaveProperty('kind')
    expect(requireAgentToken(w.ctx, p).token.id).toBe(w.agent.token.id)
    expect(() => requireAgentToken(w.ctx, { actor: w.admin, via: 'gui' })).toThrow(AppError)
  })

  it('test helper callOperation matches invoke(agentPrincipal(..., rest))', async () => {
    const w = await world()
    const viaInvoke = invoke(w.ctx, agentPrincipal(w.agent, 'rest'), 'list_pages', { query: 'event' })
    const viaHelper = callOperation(w.ctx, w.agent, 'list_pages', { query: 'event' })
    expect(JSON.stringify(viaHelper)).toBe(JSON.stringify(viaInvoke))
  })

  it('MCP tools/call and invoke produce byte-identical success and structured error bodies', async () => {
    const w = await world()
    const ro = addToken(w, { name: 'Reader', access: 'read' })
    const limited = addToken(w, { name: 'Slow', access: 'draft', limits: { writePerMinute: 1 } })
    try {
      invoke(w.ctx, agentPrincipal(limited.agent, 'mcp'), 'set_alt_text', {
        media_id: 'med_01KABCDEFGHJKMNPQRSTVWXYZ0',
        alt: 'Use up the write quota.',
        reason: 'Use up the write quota for parity.',
      })
    } catch (e) {
      if (!(e instanceof AppError) || e.code !== 'not_found') throw e
    }

    const cases: Array<{ name: string; args: Record<string, unknown>; agent: typeof w.agent; wantOk: boolean; code?: string }> = [
      { name: 'get_site', args: {}, agent: w.agent, wantOk: true },
      { name: 'list_pages', args: { query: 'event' }, agent: w.agent, wantOk: true },
      { name: 'get_page', args: {}, agent: w.agent, wantOk: false, code: 'validation_failed' },
      {
        name: 'edit_text',
        args: { path: '/events', find: 'Join', replace: 'Meet', reason: 'Should be refused for read-only.' },
        agent: ro.agent,
        wantOk: false,
        code: 'forbidden',
      },
      {
        name: 'edit_text',
        args: { path: '/events', find: 'Join', replace: 'Meet', reason: 'Should hit the write rate limit.' },
        agent: limited.agent,
        wantOk: false,
        code: 'rate_limited',
      },
    ]

    for (const c of cases) {
      const rest = await capture(() => invoke(w.ctx, agentPrincipal(c.agent, 'mcp'), c.name, c.args))
      const mcp = (await handleRpc(w.ctx, c.agent, rpc('tools/call', { name: c.name, arguments: c.args }))) as {
        result: { structuredContent: unknown; isError: boolean }
      }
      expect(rest.ok, c.name).toBe(c.wantOk)
      expect(mcp.result.isError, c.name).toBe(!c.wantOk)
      if (c.wantOk) {
        expect(JSON.stringify(mcp.result.structuredContent), c.name).toBe(JSON.stringify(rest.body))
      } else {
        expect(JSON.stringify(mcp.result.structuredContent), c.name).toBe(JSON.stringify(rest.body))
        expect((rest.body as { error: { code: string } }).error.code).toBe(c.code)
        expect((rest.body as { error: { recovery: string; next: string[] } }).error.recovery).toBeTruthy()
        expect((rest.body as { error: { next: string[] } }).error.next?.length).toBeGreaterThan(0)
      }
    }
  })
})
