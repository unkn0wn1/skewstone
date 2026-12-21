// A site with no header or footer can gain one from the builder and from an agent, and the edit stays in a change.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { auditEvents, siteParts } from '../server/db/schema'
import { handleRpc, type RpcRequest } from '../server/services/agent/mcp'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken } from '../server/services/agent/tokens'
import { callOperation, code, drain } from './agent-helpers'
import { setup } from './helpers'

const REASON = 'The owner asked for this in chat'
const rpc = (method: string, params?: Record<string, unknown>): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

function kinds(ctx: ReturnType<typeof setup>['ctx']) {
  return ctx.db.select().from(siteParts).all().map((part) => part.kind).sort()
}

async function mcp(ctx: ReturnType<typeof setup>['ctx'], agent: ReturnType<typeof authenticateAgent>, name: string, args: Record<string, unknown>) {
  const res = (await handleRpc(ctx, agent, rpc('tools/call', { name, arguments: args }))) as {
    result: { isError: boolean; structuredContent?: { error?: { code?: string }; id?: string; key?: string } }
  }
  if (res.result.isError) throw new Error(res.result.structuredContent?.error?.code ?? 'MCP call failed')
  return res.result.structuredContent ?? {}
}

describe('creating a missing header or footer', () => {
  it('adds a header from the builder and a footer from MCP, then refuses a second of each', async () => {
    const s = setup()
    const { secret } = createAgentToken(s.ctx, s.admin, { name: 'Admin parts', access: 'draft', rules: [] })
    const agent = authenticateAgent(s.ctx, secret, null)

    const header = invoke(s.ctx, guiPrincipal(s.admin), 'add_site_part', { kind: 'header' }) as { id: string; key: string }
    expect(header.key).toBe('header')
    const footer = await mcp(s.ctx, agent, 'add_site_part', { kind: 'footer', reason: REASON })
    expect(footer.key).toBe('footer')
    expect(kinds(s.ctx)).toEqual(['footer', 'header'])
    expect(s.ctx.db.select().from(auditEvents).where(eq(auditEvents.action, 'site_part.created')).all()).toHaveLength(2)

    expect(await code(() => invoke(s.ctx, guiPrincipal(s.admin), 'add_site_part', { kind: 'header', label: 'Again' }))).toBe('conflict')
    expect(await code(() => callOperation(s.ctx, agent, 'add_site_part', { kind: 'footer', reason: REASON }))).toBe('conflict')
    expect(await code(() => callOperation(s.ctx, agent, 'add_site_part', { kind: 'menu', reason: REASON }))).toBe('validation_failed')
    expect(kinds(s.ctx)).toEqual(['footer', 'header'])
  })

  it('refuses a publisher and a read-only token', async () => {
    const s = setup()
    const pub = authenticateAgent(s.ctx, createAgentToken(s.ctx, s.publisher, { name: 'Pub parts', access: 'draft', rules: [] }).secret, null)
    const read = authenticateAgent(s.ctx, createAgentToken(s.ctx, s.admin, { name: 'Read parts', access: 'read', rules: [] }).secret, null)

    expect(await code(() => invoke(s.ctx, guiPrincipal(s.publisher), 'add_site_part', { kind: 'header', label: 'Header' }))).toBe('forbidden')
    expect(await code(() => callOperation(s.ctx, pub, 'add_site_part', { kind: 'footer', label: 'Footer', reason: REASON }))).toBe('forbidden')
    expect(await code(() => callOperation(s.ctx, read, 'add_site_part', { kind: 'header', reason: REASON }))).toBe('forbidden')
    expect(await code(() => callOperation(s.ctx, read, 'set_header', { over_hero: true, reason: REASON }))).toBe('forbidden')
    expect(await code(() => callOperation(s.ctx, pub, 'set_footer', { charity_number: '1234567', reason: REASON }))).toBe('forbidden')
    expect(kinds(s.ctx)).toEqual([])
  })

  it('set_header on a site with no header and no menu creates the part in a change, and a bad input leaves no row', async () => {
    const s = setup()
    const agent = authenticateAgent(s.ctx, createAgentToken(s.ctx, s.admin, { name: 'Header maker', access: 'draft', rules: [] }).secret, null)
    const call = (name: string, input: Record<string, unknown>) => callOperation(s.ctx, agent, name, input) as {
      change: { id: string; status: string; targets: { actions: string[] }[] }
      result: { header_now: { overHero: boolean; menuKey: string } }
    }

    expect(await code(() => call('set_header', { menu_key: 'missing', reason: REASON }))).toBe('validation_failed')
    expect(await code(() => call('set_header', { button: { label: 'Both', url: 'https://example.org/a', page_id: 'pg_x' }, reason: REASON }))).toBe('validation_failed')
    expect(kinds(s.ctx)).toEqual([])

    const made = call('set_header', { over_hero: true, reason: REASON })
    expect(made.result.header_now).toMatchObject({ overHero: true, menuKey: 'main' })
    expect(made.change.status).toBe('open')
    expect(made.change.targets[0]?.actions).toEqual(['edit_header'])
    expect(kinds(s.ctx)).toEqual(['header'])
    expect(s.ctx.db.select().from(auditEvents).where(eq(auditEvents.action, 'site_part.created')).all()).toHaveLength(1)

    call('discard_change', { change_id: made.change.id, reason: REASON })
    const after = callOperation(s.ctx, agent, 'get_site_part', { kind: 'header' }) as { document: { overHero: boolean; menuKey: string } }
    expect(after.document).toMatchObject({ overHero: false, menuKey: 'main' })
    expect(kinds(s.ctx)).toEqual(['header'])
  })

  it('set_footer on a site with no footer creates it, publishes, and undo puts the words back', async () => {
    const s = setup()
    const agent = authenticateAgent(s.ctx, createAgentToken(s.ctx, s.admin, { name: 'Footer maker', access: 'draft', rules: [] }).secret, null)
    const call = (name: string, input: Record<string, unknown>) => callOperation(s.ctx, agent, name, input) as {
      change: { id: string; targets: { actions: string[] }[] }
      result: { footer_now: { charityNumber: string | null } }
    }

    expect(await code(() => call('set_footer', { contact: { phone: 'call me' }, reason: REASON }))).toBe('validation_failed')
    expect(kinds(s.ctx)).toEqual([])

    const made = call('set_footer', { charity_number: '1234567', reason: REASON })
    expect(made.result.footer_now.charityNumber).toBe('1234567')
    expect(made.change.targets[0]?.actions).toEqual(['edit_footer'])
    call('publish_change', { change_id: made.change.id })
    await drain({ ctx: s.ctx })
    expect((callOperation(s.ctx, agent, 'get_site_part', { kind: 'footer' }) as { document: { charityNumber: string | null } }).document.charityNumber).toBe('1234567')

    await call('undo_change', { change_id: made.change.id, reason: REASON })
    await drain({ ctx: s.ctx })
    expect((callOperation(s.ctx, agent, 'get_site_part', { kind: 'footer' }) as { document: { charityNumber: string | null } }).document.charityNumber).toBeNull()
    expect(kinds(s.ctx)).toEqual(['footer'])
  })
})
