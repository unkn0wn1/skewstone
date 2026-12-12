// can() parity for site-parts / media list: same role allowed or denied via GUI invoke and MCP where twins exist.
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

describe('GUI ↔ MCP can() parity (site-parts / media)', () => {
  it('editor may add_site_part and list_media on both surfaces; publisher may list_media but not add_site_part', async () => {
    const s = setup()
    const edTok = createAgentToken(s.ctx, s.editor, { name: 'Ed infra', access: 'draft', rules: [] })
    const edAgent = authenticateAgent(s.ctx, edTok.secret, null)
    const pubTok = createAgentToken(s.ctx, s.publisher, { name: 'Pub infra', access: 'draft', rules: [] })
    const pubAgent = authenticateAgent(s.ctx, pubTok.secret, null)

    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.editor), 'list_media', {}))).toBe('ok')
    expect(await mcpCode(s.ctx, edAgent, 'list_media')).toBe('ok')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'list_media', {}))).toBe('ok')
    expect(await mcpCode(s.ctx, pubAgent, 'list_media')).toBe('ok')

    expect(
      await codeOf(() => invoke(s.ctx, guiPrincipal(s.editor), 'add_site_part', { kind: 'banner', label: 'Appeal banner' })),
    ).toBe('ok')
    expect(
      await mcpCode(s.ctx, edAgent, 'add_site_part', {
        kind: 'banner',
        label: 'MCP banner',
        reason: 'The owner asked for a second banner.',
      }),
    ).toBe('ok')
    expect(
      await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'add_site_part', { kind: 'banner', label: 'No' })),
    ).toBe('forbidden')
    expect(
      await mcpCode(s.ctx, pubAgent, 'add_site_part', {
        kind: 'banner',
        label: 'No',
        reason: 'The owner asked for a second banner.',
      }),
    ).toBe('forbidden')
  })

  it('publisher may list_site_parts; only admin may list_domains (multisite off → not_set_up after can)', async () => {
    const s = setup()
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'list_site_parts', {}))).toBe('ok')
    // No multisite in unit setup: admin passes settings.manage then hits not_set_up; publisher is forbidden first.
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.admin), 'list_domains', {}))).toBe('not_set_up')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'list_domains', {}))).toBe('forbidden')
    const adminTok = createAgentToken(s.ctx, s.admin, { name: 'Admin domains', access: 'draft', rules: [] })
    const adminAgent = authenticateAgent(s.ctx, adminTok.secret, null)
    const pubTok = createAgentToken(s.ctx, s.publisher, { name: 'Pub domains', access: 'draft', rules: [] })
    const pubAgent = authenticateAgent(s.ctx, pubTok.secret, null)
    const REASON = 'The owner asked to list this site\'s addresses.'
    expect(await mcpCode(s.ctx, adminAgent, 'list_domains')).toBe('not_set_up')
    expect(await mcpCode(s.ctx, pubAgent, 'list_domains')).toBe('forbidden')
    expect(await mcpCode(s.ctx, adminAgent, 'change_domain', { change: 'add', hostname: 'www.example.org', reason: REASON })).toBe('not_set_up')
    expect(await mcpCode(s.ctx, pubAgent, 'change_domain', { change: 'add', hostname: 'www.example.org', reason: REASON })).toBe('forbidden')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.admin), 'change_domain', { change: 'add', hostname: 'www.example.org' }))).toBe('not_set_up')
    expect(await codeOf(() => invoke(s.ctx, guiPrincipal(s.publisher), 'change_domain', { change: 'add', hostname: 'www.example.org' }))).toBe('forbidden')
  })
})
