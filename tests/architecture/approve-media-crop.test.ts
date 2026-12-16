// approve_media_crop is one invoke, one schema, a snapshot undo, and one audit row.
import { describe, expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { auditEvents, changes, mediaCrops } from '../../server/db/schema'
import { OPERATION_BY_NAME, agentPrincipal, guiPrincipal, inputJsonSchema, invoke } from '../../server/services/agent/operations'
import { loadTools } from '../../server/services/agent/mcp'
import { buildOpenApi } from '../../server/services/agent/openapi'
import { AppError } from '../../server/services/errors'
import { approveMediaCrop } from '../../server/services/ops/media/approve_media_crop'
import { authorise } from '../../server/services/policy/authorise'
import { world, type World } from '../agent-helpers'
import { IMG } from '../helpers'

const REASON = 'The owner asked for this.'
const VIDEO = 'med_00000000000000000000000002'
const WIDE = { x: 0, y: 0, width: 1920, height: 1080 }
const TIGHT = { x: 160, y: 90, width: 1600, height: 900 }

type Saved = { cropId: string; jobId: string; site_content_notice?: string }
type Rect = { x: number; y: number; width: number; height: number }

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

function crops(w: World, id = IMG.media) {
  return w.ctx.db.select().from(mediaCrops).where(eq(mediaCrops.mediaId, id)).all()
}

function rectOf(w: World, id = IMG.media): Rect | null {
  const row = crops(w, id)[0]
  if (!row) return null
  return { x: row.x, y: row.y, width: row.width, height: row.height }
}

function audits(w: World, id = IMG.media) {
  return w.ctx.db.select().from(auditEvents).where(and(eq(auditEvents.action, 'media.crop_approved'), eq(auditEvents.targetId, id))).all()
}

function snapshots(w: World) {
  return w.ctx.db.select().from(changes).all().filter((item) => item.kind === 'snapshot' && item.title === 'approve_media_crop')
}

function body(rect: Rect = WIDE, mediaId = IMG.media) {
  return { media_id: mediaId, ratio: '16:9', rect, reason: REASON }
}

describe('approve_media_crop', () => {
  it('gives MCP, REST and the GUI the same crop', async () => {
    async function save(via: 'mcp' | 'rest' | 'gui') {
      const w = await world()
      const principal = via === 'gui' ? guiPrincipal(w.publisher) : agentPrincipal(w.agent, via)
      const saved = (await invoke(w.ctx, principal, 'approve_media_crop', body())) as Saved
      const written = audits(w).at(-1)
      const stored = crops(w)[0]!
      return {
        saved,
        stored: { ratio: stored.ratio, breakpoint: stored.breakpoint, x: stored.x, y: stored.y, width: stored.width, height: stored.height },
        targetType: written?.targetType,
        snapToken: snapshots(w).at(-1)?.tokenId,
        expectedToken: via === 'gui' ? null : principal.tokenId,
      }
    }
    const mcp = await save('mcp')
    const rest = await save('rest')
    const gui = await save('gui')
    expect(strip(mcp.saved).cropId).toMatch(/^crp_/)
    expect(strip(mcp.saved).jobId).toMatch(/^job_/)
    expect(strip(rest.saved).cropId).toMatch(/^crp_/)
    expect(strip(rest.saved).jobId).toMatch(/^job_/)
    expect(strip(gui.saved).cropId).toMatch(/^crp_/)
    expect(strip(gui.saved).jobId).toMatch(/^job_/)
    expect(mcp.saved.site_content_notice).toBeTruthy()
    expect(rest.saved.site_content_notice).toBeTruthy()
    expect(gui.saved.site_content_notice).toBeUndefined()
    expect(mcp.stored).toEqual({ ratio: '16:9', breakpoint: 'all', ...WIDE })
    expect(rest.stored).toEqual(mcp.stored)
    expect(gui.stored).toEqual(mcp.stored)
    expect(mcp.targetType).toBe('media')
    expect(rest.targetType).toBe('media')
    expect(gui.targetType).toBe('media')
    expect(mcp.snapToken).toBe(mcp.expectedToken)
    expect(rest.snapToken).toBe(rest.expectedToken)
    expect(gui.snapToken).toBeNull()
  })

  it('refuses a call that omits reason', async () => {
    const w = await world()
    const beforeAudits = audits(w).length
    const beforeSnaps = snapshots(w).length
    const without = { media_id: IMG.media, ratio: '16:9', rect: WIDE }
    const gui = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'approve_media_crop', without))
    const mcp = await failure(() => invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'approve_media_crop', without))
    expect(gui.code).toBe('validation_failed')
    expect(gui.status).toBe(400)
    expect(gui.message).toMatch(/^The input to approve_media_crop is not valid: reason: /)
    expect(gui.fields).toEqual([{ path: 'reason', message: expect.any(String) }])
    expect(mcp.code).toBe(gui.code)
    expect(mcp.message).toBe(gui.message)
    expect(crops(w)).toHaveLength(0)
    expect(audits(w)).toHaveLength(beforeAudits)
    expect(snapshots(w)).toHaveLength(beforeSnaps)
  })

  it('refuses a role without media.upload before it looks up the photo', async () => {
    const w = await world()
    const none = { id: w.publisher.id, role: 'none' as const, isOperator: false }
    const missing = { media_id: 'med_missing', ratio: '16:9', rect: WIDE, reason: REASON }
    const refused = await failure(() => invoke(w.ctx, guiPrincipal(none), 'approve_media_crop', missing))
    expect(refused.code).toBe('forbidden')
    const token = await failure(() => invoke(w.ctx, agentPrincipal({ ...w.agent, actor: { ...w.agent.actor, role: 'none', isOperator: false } }, 'mcp'), 'approve_media_crop', missing))
    expect(token.code).toBe('forbidden')
    expect(token.message).toBe(refused.message)
    const lookedUp = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'approve_media_crop', missing))
    expect(lookedUp.code).toBe('not_found')
    expect(crops(w)).toHaveLength(0)
    expect(audits(w)).toHaveLength(0)
  })

  it('refuses a video', async () => {
    const w = await world()
    const input = body(WIDE, VIDEO)
    const gui = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'approve_media_crop', input))
    const mcp = await failure(() => invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'approve_media_crop', input))
    expect(gui.code).toBe('validation_failed')
    expect(gui.message).toMatch(/still images/)
    expect(mcp.message).toBe(gui.message)
    expect(crops(w, VIDEO)).toHaveLength(0)
    expect(audits(w, VIDEO)).toHaveLength(0)
    expect(snapshots(w)).toHaveLength(0)
  })

  it('records a snapshot a GUI undo restores the prior crop', async () => {
    const w = await world()
    await invoke(w.ctx, guiPrincipal(w.publisher), 'approve_media_crop', body(WIDE))
    await invoke(w.ctx, guiPrincipal(w.publisher), 'approve_media_crop', body(TIGHT))
    expect(rectOf(w)).toEqual(TIGHT)
    const snap = snapshots(w).at(-1)!
    expect(snap.status).toBe('published')
    expect(snap.tokenId).toBeNull()
    expect((snap.snapshot as { op?: string }).op).toBe('approve_media_crop')
    await invoke(w.ctx, guiPrincipal(w.publisher), 'undo_change', { change_id: snap.id, reason: 'Put the earlier crop back.' })
    expect(rectOf(w)).toEqual(WIDE)
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, snap.id)).get()!.status).toBe('undone')
  })

  it('undo removes a crop that had no predecessor', async () => {
    const w = await world()
    const inputBody = body()
    await invoke(w.ctx, guiPrincipal(w.publisher), 'approve_media_crop', inputBody)
    expect(rectOf(w)).toEqual(WIDE)
    const principal = guiPrincipal(w.publisher)
    const input = approveMediaCrop.input.parse(inputBody)
    authorise(principal, approveMediaCrop, input)
    await approveMediaCrop.undo(w.ctx, principal, input)
    expect(crops(w)).toHaveLength(0)
    expect(snapshots(w).at(-1)?.status).toBe('undone')
  })

  it('advertises the operation schema on MCP and REST', async () => {
    const listed = OPERATION_BY_NAME.get('approve_media_crop')!
    expect(listed.input).toBe(approveMediaCrop.input)
    expect(listed.guiInput).toBeUndefined()
    const schema = inputJsonSchema(listed)
    expect(loadTools({ names: ['approve_media_crop'] }).tools[0]?.inputSchema).toEqual(schema)
    const w = await world()
    const described = invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'describe_op', { name: 'approve_media_crop' }) as { inputSchema: unknown }
    expect(described.inputSchema).toEqual(schema)
    const spec = buildOpenApi() as { paths: Record<string, Record<string, unknown>> }
    const post = spec.paths['/media/{media_id}/crop']?.post as Record<string, unknown>
    const requestBody = post.requestBody as { content: Record<string, { schema: { properties?: Record<string, unknown>; required?: string[] } }> }
    const bodySchema = requestBody.content['application/json']!.schema
    const properties = { ...(schema.properties as Record<string, unknown>) }
    delete properties.media_id
    expect(bodySchema.properties).toEqual(properties)
    expect(schema.required).toEqual(expect.arrayContaining(['media_id', 'ratio', 'rect', 'reason']))
    expect(bodySchema.required).toEqual((schema.required as string[]).filter((name) => name !== 'media_id'))
    expect(bodySchema.required).toContain('reason')
    expect(bodySchema.required).toContain('ratio')
    expect(bodySchema.required).toContain('rect')
  })
})
