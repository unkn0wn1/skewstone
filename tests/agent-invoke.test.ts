// PR1: Principal + invoke is the middle tier; MCP and the callOperation alias share one path.
import { describe, expect, it } from 'vitest'
import { handleRpc, type RpcRequest } from '../server/services/agent/mcp'
import { agentPrincipal, callOperation, invoke, requireAgent } from '../server/services/agent/operations'
import { AppError } from '../server/services/errors'
import { addToken, world } from './agent-helpers'

const rpc = (method: string, params: Record<string, unknown> = {}): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

async function capture(fn: () => unknown) {
  try {
    return { ok: true as const, body: await fn() }
  } catch (e) {
    if (e instanceof AppError) return { ok: false as const, body: e.toBody() }
    throw e
  }
}

describe('Principal + invoke', () => {
  it('agentPrincipal / requireAgent round-trip; non-agent is refused', async () => {
    const w = await world()
    const p = agentPrincipal(w.agent)
    expect(p.kind).toBe('agent')
    expect(requireAgent(p)).toBe(w.agent)
    expect(() => requireAgent({ kind: 'user', actor: w.admin })).toThrow(AppError)
  })

  it('callOperation is a thin alias of invoke(agentPrincipal(...))', async () => {
    const w = await world()
    const viaInvoke = invoke(w.ctx, agentPrincipal(w.agent), 'list_pages', { query: 'event' })
    const viaAlias = callOperation(w.ctx, w.agent, 'list_pages', { query: 'event' })
    expect(JSON.stringify(viaAlias)).toBe(JSON.stringify(viaInvoke))
  })

  it('MCP tools/call and invoke produce byte-identical success and error bodies', async () => {
    const w = await world()
    const ro = addToken(w, { name: 'Reader', access: 'read' })
    const limited = addToken(w, { name: 'Slow', access: 'draft', limits: { writePerMinute: 1 } })
    try {
      invoke(w.ctx, agentPrincipal(limited.agent), 'set_alt_text', {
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
      const rest = await capture(() => invoke(w.ctx, agentPrincipal(c.agent), c.name, c.args))
      const mcp = (await handleRpc(w.ctx, c.agent, rpc('tools/call', { name: c.name, arguments: c.args }))) as {
        result: { structuredContent: unknown; isError: boolean }
      }
      expect(rest.ok, c.name).toBe(c.wantOk)
      expect(mcp.result.isError, c.name).toBe(!c.wantOk)
      expect(JSON.stringify(mcp.result.structuredContent), c.name).toBe(JSON.stringify(rest.body))
      if (!c.wantOk) expect((rest.body as { error: { code: string } }).error.code).toBe(c.code)
    }
  })
})
