// delete_media is one invoke, one schema, a snapshot undo, and the bin audit.
import { describe, expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { auditEvents, changes, media } from '../../server/db/schema'
import { OPERATION_BY_NAME, agentPrincipal, guiPrincipal, inputJsonSchema, invoke } from '../../server/services/agent/operations'
import { loadTools } from '../../server/services/agent/mcp'
import { buildOpenApi } from '../../server/services/agent/openapi'
import { AppError } from '../../server/services/errors'
import { deleteMedia } from '../../server/services/ops/media/delete_media'
import { authorise } from '../../server/services/policy/authorise'
import { world, type World } from '../agent-helpers'

const REASON = 'The owner asked for this.'
const VIDEO = 'med_00000000000000000000000002'
const NOTE = 'The photo is in the bin. Undo this change to restore it; list_media with deleted: true shows the bin.'

type Saved = { ok: true; media_id: string; note: string; site_content_notice?: string }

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

function row(w: World, id = VIDEO) {
  return w.ctx.db.select().from(media).where(eq(media.id, id)).get()!
}

function audits(w: World, id = VIDEO) {
  return w.ctx.db.select().from(auditEvents).where(and(eq(auditEvents.action, 'media.binned'), eq(auditEvents.targetId, id))).all()
}

function toolAudits(w: World) {
  return w.ctx.db.select().from(auditEvents).where(eq(auditEvents.action, 'agent.tool')).all()
}

function snapshots(w: World) {
  return w.ctx.db.select().from(changes).all().filter((item) => item.kind === 'snapshot' && item.title === 'delete_media')
}

function body(mediaId = VIDEO) {
  return { media_id: mediaId, reason: REASON }
}

describe('delete_media', () => {
  it('gives MCP, REST and the GUI the same bin, and a token call still writes agent.tool', async () => {
    async function save(via: 'mcp' | 'rest' | 'gui') {
      const w = await world()
      const principal = via === 'gui' ? guiPrincipal(w.editor) : agentPrincipal(w.agent, via)
      const saved = (await invoke(w.ctx, principal, 'delete_media', body())) as Saved
      const written = audits(w).at(-1)
      const tool = toolAudits(w).at(-1)
      return {
        saved,
        binned: !!row(w).deletedAt,
        targetType: written?.targetType,
        snapToken: snapshots(w).at(-1)?.tokenId,
        expectedToken: via === 'gui' ? null : principal.tokenId,
        tool: tool ? { targetType: tool.targetType, targetId: tool.targetId, details: tool.details } : null,
      }
    }
    const mcp = await save('mcp')
    const rest = await save('rest')
    const gui = await save('gui')
    expect(strip(mcp.saved)).toEqual({ ok: true, media_id: VIDEO, note: NOTE })
    expect(strip(rest.saved)).toEqual(strip(mcp.saved))
    expect(strip(gui.saved)).toEqual(strip(mcp.saved))
    expect(mcp.saved.site_content_notice).toBeTruthy()
    expect(rest.saved.site_content_notice).toBeTruthy()
    expect(gui.saved.site_content_notice).toBeUndefined()
    expect(mcp.binned).toBe(true)
    expect(rest.binned).toBe(true)
    expect(gui.binned).toBe(true)
    expect(mcp.targetType).toBe('media')
    expect(rest.targetType).toBe('media')
    expect(gui.targetType).toBe('media')
    expect(mcp.snapToken).toBe(mcp.expectedToken)
    expect(rest.snapToken).toBe(rest.expectedToken)
    expect(gui.snapToken).toBeNull()
    expect(mcp.tool).toEqual({ targetType: 'agent_token', targetId: mcp.expectedToken, details: { tool: 'delete_media', reason: REASON, agent: expect.any(Object) } })
    expect(rest.tool).toEqual({ targetType: 'agent_token', targetId: rest.expectedToken, details: { tool: 'delete_media', reason: REASON, agent: expect.any(Object) } })
    expect(gui.tool).toBeNull()
  })

  it('refuses a call that omits reason', async () => {
    const w = await world()
    const beforeAudits = audits(w).length
    const beforeSnaps = snapshots(w).length
    const beforeTools = toolAudits(w).length
    const without = { media_id: VIDEO }
    const gui = await failure(() => invoke(w.ctx, guiPrincipal(w.editor), 'delete_media', without))
    const mcp = await failure(() => invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'delete_media', without))
    expect(gui.code).toBe('validation_failed')
    expect(gui.status).toBe(400)
    expect(gui.message).toMatch(/^The input to delete_media is not valid: reason: /)
    expect(gui.fields).toEqual([{ path: 'reason', message: expect.any(String) }])
    expect(mcp.code).toBe(gui.code)
    expect(mcp.message).toBe(gui.message)
    expect(row(w).deletedAt).toBeNull()
    expect(audits(w)).toHaveLength(beforeAudits)
    expect(snapshots(w)).toHaveLength(beforeSnaps)
    expect(toolAudits(w)).toHaveLength(beforeTools)
  })

  it('refuses a publisher without media.delete before it looks up the photo', async () => {
    const w = await world()
    const missing = { media_id: 'med_missing', reason: REASON }
    const refused = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'delete_media', missing))
    expect(refused.code).toBe('forbidden')
    const token = await failure(() => invoke(w.ctx, agentPrincipal({ ...w.agent, actor: { ...w.agent.actor, role: 'publisher', isOperator: false } }, 'mcp'), 'delete_media', missing))
    expect(token.code).toBe('forbidden')
    expect(token.message).toBe(refused.message)
    const lookedUp = await failure(() => invoke(w.ctx, guiPrincipal(w.editor), 'delete_media', missing))
    expect(lookedUp.code).toBe('not_found')
    expect(row(w).deletedAt).toBeNull()
    expect(audits(w)).toHaveLength(0)
    expect(audits(w, 'med_missing')).toHaveLength(0)
    expect(snapshots(w)).toHaveLength(0)
  })

  it('records a snapshot a GUI undo restores the photo', async () => {
    const w = await world()
    await invoke(w.ctx, guiPrincipal(w.editor), 'delete_media', body())
    expect(row(w).deletedAt).toBeTruthy()
    const snap = snapshots(w).at(-1)!
    expect(snap.status).toBe('published')
    expect(snap.tokenId).toBeNull()
    expect((snap.snapshot as { op?: string }).op).toBe('delete_media')
    await invoke(w.ctx, guiPrincipal(w.editor), 'undo_change', { change_id: snap.id, reason: 'Put the photo back.' })
    expect(row(w).deletedAt).toBeNull()
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, snap.id)).get()!.status).toBe('undone')
  })

  it('undo restores the photo from the bin', async () => {
    const w = await world()
    const inputBody = body()
    await invoke(w.ctx, guiPrincipal(w.editor), 'delete_media', inputBody)
    expect(row(w).deletedAt).toBeTruthy()
    const principal = guiPrincipal(w.editor)
    const input = deleteMedia.input.parse(inputBody)
    authorise(principal, deleteMedia, input)
    await deleteMedia.undo(w.ctx, principal, input)
    expect(row(w).deletedAt).toBeNull()
    expect(snapshots(w).at(-1)?.status).toBe('undone')
  })

  it('advertises the operation schema on MCP and REST', async () => {
    const listed = OPERATION_BY_NAME.get('delete_media')!
    expect(listed.input).toBe(deleteMedia.input)
    expect(listed.guiInput).toBeUndefined()
    const schema = inputJsonSchema(listed)
    expect(loadTools({ names: ['delete_media'] }).tools[0]?.inputSchema).toEqual(schema)
    const w = await world()
    const described = invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'describe_op', { name: 'delete_media' }) as { inputSchema: unknown }
    expect(described.inputSchema).toEqual(schema)
    const spec = buildOpenApi() as { paths: Record<string, Record<string, unknown>> }
    const post = spec.paths['/manage/media/delete']?.post as Record<string, unknown>
    const requestBody = post.requestBody as { content: Record<string, { schema: { properties?: Record<string, unknown>; required?: string[] } }> }
    const bodySchema = requestBody.content['application/json']!.schema
    expect(bodySchema.properties).toEqual(schema.properties)
    expect(bodySchema.required).toEqual(schema.required)
    expect(schema.required).toEqual(expect.arrayContaining(['media_id', 'reason']))
  })
})
