// can() parity for redirects / backups area: same role allowed or denied via GUI invoke and MCP.
import { describe, expect, it } from 'vitest'
import { handleRpc, type RpcRequest } from '../server/services/agent/mcp'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { createAgentToken, authenticateAgent } from '../server/services/agent/tokens'
import { AppError } from '../server/services/errors'
import { setup } from './helpers'

const rpc = (method: string, params?: Record<string, unknown>): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

async function codeOf(fn: () => unknown): Promise<string> {
  try {
    await fn()
    return 'ok'
  } catch (e) {
    if (e instanceof AppError) return e.code
    throw e
  }
}

async function mcpCode(ctx: ReturnType<typeof setup>['ctx'], agent: ReturnType<typeof authenticateAgent>, name: string, args: Record<string, unknown> = {}) {
  const res = (await handleRpc(ctx, agent, rpc('tools/call', { name, arguments: args }))) as {
    result: { isError: boolean; structuredContent?: { error?: { code?: string } } }
  }
  if (!res.result.isError) return 'ok'
  return res.result.structuredContent?.error?.code ?? 'error'
}

describe('GUI ↔ MCP can() parity (redirects / page manage)', () => {
  it('admin may list_redirects; publisher is forbidden on both surfaces', async () => {
    const s = setup()
    const adminTok = createAgentToken(s.ctx, s.admin, { name: 'Admin redirects', access: 'draft', rules: [] })
    const adminAgent = authenticateAgent(s.ctx, adminTok.secret, null)
    const pubTok = createAgentToken(s.ctx, s.publisher, { name: 'Pub redirects', access: 'draft', rules: [] })
    const pubAgent = authenticateAgent(s.ctx, pubTok.secret, null)

    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.admin), 'list_redirects', {}))).toBe('ok')
    expect(await mcpCode(s.ctx, adminAgent, 'list_redirects')).toBe('ok')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'list_redirects', {}))).toBe('forbidden')
    expect(await mcpCode(s.ctx, pubAgent, 'list_redirects')).toBe('forbidden')
  })

  it('publisher may delete_page; editor may not list_redirects', async () => {
    const s = setup()
    const { createPage } = await import('../server/services/pages')
    const page = createPage(s.ctx, s.publisher, { title: 'Bin me', template: 'standard', slug: 'bin-me-parity' }).page
    const pubTok = createAgentToken(s.ctx, s.publisher, { name: 'Pub page', access: 'draft', rules: [] })
    const pubAgent = authenticateAgent(s.ctx, pubTok.secret, null)

    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'delete_page', { page_id: page.id }))).toBe('ok')
    const page2 = createPage(s.ctx, s.publisher, { title: 'Bin me mcp', template: 'standard', slug: 'bin-me-mcp' }).page
    expect(
      await mcpCode(s.ctx, pubAgent, 'delete_page', { page_id: page2.id, reason: 'The owner asked to delete the page.' }),
    ).toBe('ok')

    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.editor), 'list_redirects', {}))).toBe('forbidden')
  })
})
