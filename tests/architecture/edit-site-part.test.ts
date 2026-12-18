// edit_site_part is the layering exemplar: one invoke, one right, a draft undo, one audit row.
import { describe, expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { auditEvents } from '../../server/db/schema'
import { OPERATION_BY_NAME, agentPrincipal, guiPrincipal, inputJsonSchema, invoke } from '../../server/services/agent/operations'
import { loadTools } from '../../server/services/agent/mcp'
import { buildOpenApi } from '../../server/services/agent/openapi'
import { AppError } from '../../server/services/errors'
import { editSitePart } from '../../server/services/ops/site-parts/edit_site_part'
import { authorise } from '../../server/services/policy/authorise'
import { getSitePart } from '../../server/services/site-parts'
import { world, type World } from '../agent-helpers'

const REASON = 'The owner asked for this.'

type MenuDoc = { schemaVersion: number; items: { id: string; label: string; target: { type: 'url'; url: string }; children: [] }[] }
type Saved = { revision: number; doc: MenuDoc; site_content_notice?: string }

function withLabel(label: string): MenuDoc {
  return { schemaVersion: 1, items: [{ id: 'b_home0001', label, target: { type: 'url', url: '/' }, children: [] }] }
}

function strip(value: Saved): Omit<Saved, 'site_content_notice'> {
  const { site_content_notice: _notice, ...rest } = value
  return rest
}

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

function menu(w: World) {
  return getSitePart(w.ctx, w.menuId)
}

function audits(w: World) {
  return w.ctx.db.select().from(auditEvents).where(and(eq(auditEvents.action, 'site_part.edited'), eq(auditEvents.targetId, w.menuId))).all()
}

function saveBody(sitePartId: string, revision: number, doc: unknown) {
  return { site_part_id: sitePartId, base_revision: revision, ops: [{ op: 'replace', doc }], reason: REASON }
}

describe('edit_site_part', () => {
  it('refuses someone with no content right before lookup, and lets a publisher save menu words', async () => {
    const w = await world()
    const missing = saveBody('sp_missing', 0, withLabel('Home'))
    const none = { id: w.publisher.id, role: 'none' as const, isOperator: false }
    const refused = await failure(() => invoke(w.ctx, guiPrincipal(none), 'edit_site_part', missing))
    expect(refused.code).toBe('forbidden')
    expect(refused.message).toBe("You can't change menu items, the banner or the footer.")
    const lookedUp = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'edit_site_part', missing))
    expect(lookedUp.code).toBe('not_found')

    const current = menu(w)
    const next = withLabel('Home publisher')
    const saved = (await invoke(w.ctx, guiPrincipal(w.publisher), 'edit_site_part', saveBody(w.menuId, current.revision, next))) as Saved
    expect(saved.site_content_notice).toBeUndefined()
    expect(saved.revision).toBe(current.revision + 1)
    expect(saved.doc.items[0]!.label).toBe('Home publisher')
  })

  it('gives MCP, REST and the GUI the same draft', async () => {
    async function save(via: 'mcp' | 'rest' | 'gui') {
      const w = await world()
      const current = menu(w)
      const next = withLabel('Home shared')
      const body = saveBody(w.menuId, current.revision, next)
      const principal = via === 'gui' ? guiPrincipal(w.editor) : agentPrincipal(w.agent, via)
      const saved = (await invoke(w.ctx, principal, 'edit_site_part', body)) as Saved
      return { saved, stored: menu(w).doc }
    }
    const mcp = await save('mcp')
    const rest = await save('rest')
    const gui = await save('gui')
    expect(strip(mcp.saved)).toEqual(strip(rest.saved))
    expect(strip(rest.saved)).toEqual(strip(gui.saved))
    expect(mcp.saved.site_content_notice).toBeTruthy()
    expect(rest.saved.site_content_notice).toBeTruthy()
    expect(gui.saved.site_content_notice).toBeUndefined()
    expect(mcp.stored).toEqual(rest.stored)
    expect(rest.stored).toEqual(gui.stored)
  })

  it('undo restores the previous draft', async () => {
    const w = await world()
    const before = menu(w)
    const body = saveBody(w.menuId, before.revision, withLabel('Home briefly'))
    await invoke(w.ctx, guiPrincipal(w.editor), 'edit_site_part', body)
    expect((menu(w).doc as MenuDoc).items[0]!.label).toBe('Home briefly')
    const principal = guiPrincipal(w.editor)
    const input = editSitePart.input.parse(body)
    authorise(principal, editSitePart, input)
    const restored = editSitePart.undo(w.ctx, principal, input)
    expect(restored.doc).toEqual(before.doc)
    expect((menu(w).doc as MenuDoc).items[0]!.label).toBe((before.doc as MenuDoc).items[0]!.label)
  })

  it('writes the audit row in the same transaction as the draft', async () => {
    const w = await world()
    const current = menu(w)
    const beforeAudits = audits(w).length
    const next = withLabel('Home rolled back')
    const body = saveBody(w.menuId, current.revision, next)
    expect(() => {
      w.ctx.db.transaction(() => {
        invoke(w.ctx, guiPrincipal(w.editor), 'edit_site_part', body)
        throw new Error('rollback')
      })
    }).toThrow('rollback')
    expect(menu(w).revision).toBe(current.revision)
    expect(audits(w).length).toBe(beforeAudits)

    const saved = (await invoke(w.ctx, guiPrincipal(w.editor), 'edit_site_part', body)) as Saved
    const rows = audits(w)
    expect(rows).toHaveLength(beforeAudits + 1)
    expect(rows.at(-1)?.details).toMatchObject({ revision: saved.revision, reason: REASON })

    const bad = await failure(() => invoke(w.ctx, guiPrincipal(w.editor), 'edit_site_part', saveBody(w.menuId, saved.revision, { schemaVersion: 1 })))
    expect(bad.code).toBe('validation_failed')
    expect(audits(w)).toHaveLength(beforeAudits + 1)
    expect(menu(w).revision).toBe(saved.revision)
  })

  it('refuses a call that omits reason', async () => {
    const w = await world()
    const current = menu(w)
    const before = audits(w).length
    const without = { site_part_id: w.menuId, base_revision: current.revision, ops: [{ op: 'replace', doc: withLabel('Home') }] }
    const gui = await failure(() => invoke(w.ctx, guiPrincipal(w.editor), 'edit_site_part', without))
    const mcp = await failure(() => invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'edit_site_part', without))
    expect(gui.code).toBe('validation_failed')
    expect(gui.status).toBe(400)
    expect(gui.message).toMatch(/^The input to edit_site_part is not valid: reason: /)
    expect(gui.fields).toEqual([{ path: 'reason', message: expect.any(String) }])
    expect(mcp.code).toBe(gui.code)
    expect(mcp.message).toBe(gui.message)
    expect(menu(w).revision).toBe(current.revision)
    expect(audits(w)).toHaveLength(before)
  })

  it('advertises the operation schema on MCP and REST', async () => {
    const listed = OPERATION_BY_NAME.get('edit_site_part')!
    expect(listed.input).toBe(editSitePart.input)
    expect(listed.guiInput).toBeUndefined()
    const schema = inputJsonSchema(listed)
    expect(loadTools({ names: ['edit_site_part'] }).tools[0]?.inputSchema).toEqual(schema)
    const w = await world()
    const described = invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'describe_op', { name: 'edit_site_part' }) as { inputSchema: unknown }
    expect(described.inputSchema).toEqual(schema)
    const spec = buildOpenApi() as { paths: Record<string, Record<string, unknown>> }
    const post = spec.paths['/site-parts/{site_part_id}/ops']?.post as Record<string, unknown>
    const requestBody = post.requestBody as { content: Record<string, { schema: { properties?: Record<string, unknown>; required?: string[] } }> }
    const body = requestBody.content['application/json']!.schema
    const properties = { ...(schema.properties as Record<string, unknown>) }
    delete properties.site_part_id
    expect(body.properties).toEqual(properties)
    expect(schema.required).toEqual(expect.arrayContaining(['site_part_id', 'base_revision', 'ops', 'reason']))
    expect(body.required).toEqual((schema.required as string[]).filter((name) => name !== 'site_part_id'))
    expect(body.required).toContain('reason')
  })

  it('reads a site part without affordances', async () => {
    const w = await world()
    const doc = await invoke(w.ctx, guiPrincipal(w.editor), 'get_site_part_doc', { site_part_id: w.menuId })
    expect(doc).not.toHaveProperty('affordances')
  })
})
