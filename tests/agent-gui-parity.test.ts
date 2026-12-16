// Same page edit via GUI invoke path and MCP → identical draft; audits differ only in via.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { auditEvents } from '../server/db/schema'
import { handleRpc, type RpcRequest } from '../server/services/agent/mcp'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { withComponentDefaults } from '../server/services/components'
import { createPage, getPage } from '../server/services/pages'
import { world } from './agent-helpers'

const rpc = (method: string, params?: Record<string, unknown>): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

function stripBlockIds(doc: { title: string; blocks: { type: string; props: Record<string, unknown> }[] }) {
  return {
    title: doc.title,
    blocks: doc.blocks.map((b) => ({ type: b.type, props: b.props })),
  }
}

describe('GUI ↔ MCP edit parity', () => {
  it('apply_page_ops via GUI and add_component via MCP yield the same draft; audits differ only in via', async () => {
    const w = await world()
    const props = { text: 'Keep them warm this winter' }
    const expectedProps = withComponentDefaults(w.ctx, 'Quote', props)

    const guiPage = createPage(w.ctx, w.editor, { title: 'Parity page', template: 'standard', slug: 'parity-gui' }).page
    const mcpPage = createPage(w.ctx, w.editor, { title: 'Parity page', template: 'standard', slug: 'parity-mcp-gui' }).page
    expect(getPage(w.ctx, guiPage.id).doc.blocks).toEqual([])
    expect(getPage(w.ctx, mcpPage.id).doc.blocks).toEqual([])

    const gui = invoke(w.ctx, guiPrincipal(w.editor), 'apply_page_ops', {
      page_id: guiPage.id,
      base_revision: 0, reason: 'Autosaved in the page editor',
      ops: [{ op: 'add_block', block: { type: 'Quote', props } }],
    }) as { revision: number; opIds: string[]; doc: { blocks: { type: string }[] } }
    expect(gui.revision).toBe(1)
    expect(gui.doc.blocks.some((b) => b.type === 'Quote')).toBe(true)

    const mcp = (await handleRpc(
      w.ctx,
      w.agent,
      rpc('tools/call', {
        name: 'add_component',
        arguments: { page_id: mcpPage.id, type: 'Quote', props, reason: 'The owner asked for a quote on the page.' },
      }),
    )) as { result: { isError: boolean; structuredContent: { result: { sections_now: { type: string }[] } } } }
    expect(mcp.result.isError).toBe(false)
    expect(mcp.result.structuredContent.result.sections_now.some((b) => b.type === 'Quote')).toBe(true)

    expect(stripBlockIds(getPage(w.ctx, guiPage.id).doc)).toEqual(stripBlockIds(getPage(w.ctx, mcpPage.id).doc))
    expect(getPage(w.ctx, guiPage.id).doc.blocks.find((b) => b.type === 'Quote')!.props).toEqual(expectedProps)

    const pageEdits = w.ctx.db.select().from(auditEvents).where(eq(auditEvents.action, 'page.edited')).all()
    const guiEdit = pageEdits.find((e) => e.targetId === guiPage.id)!
    const mcpEdit = pageEdits.find((e) => e.targetId === mcpPage.id)!
    expect(guiEdit).toBeTruthy()
    expect(mcpEdit).toBeTruthy()
    expect((guiEdit.details as { ops: string[]; revision: number }).ops).toEqual((mcpEdit.details as { ops: string[] }).ops)
    expect((guiEdit.details as { revision: number }).revision).toBe((mcpEdit.details as { revision: number }).revision)
    expect(guiEdit.actorType).toBe('user')
    expect(mcpEdit.actorType).toBe('agent')
    expect((mcpEdit.details as { agent?: unknown }).agent).toBeTruthy()
    expect((guiEdit.details as { agent?: unknown }).agent).toBeUndefined()
  })
})
