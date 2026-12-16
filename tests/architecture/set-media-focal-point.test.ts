// set_media_focal_point is one invoke, one schema, a snapshot undo, and one audit row.
import { describe, expect, it } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { auditEvents, changes, media } from '../../server/db/schema'
import { OPERATION_BY_NAME, agentPrincipal, guiPrincipal, inputJsonSchema, invoke } from '../../server/services/agent/operations'
import { loadTools } from '../../server/services/agent/mcp'
import { buildOpenApi } from '../../server/services/agent/openapi'
import { AppError } from '../../server/services/errors'
import { setMediaFocalPoint } from '../../server/services/ops/media/set_media_focal_point'
import { authorise } from '../../server/services/policy/authorise'
import { world, type World } from '../agent-helpers'
import { IMG } from '../helpers'

const REASON = 'The owner asked for this.'
const FOCAL = { x: 50, y: 30 }
const VIDEO = 'med_00000000000000000000000002'

type Saved = { media: { media_id: string; focal: { x: number; y: number } | null }; note: string; site_content_notice?: string }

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

function row(w: World, id = IMG.media) {
  return w.ctx.db.select().from(media).where(eq(media.id, id)).get()!
}

function audits(w: World, id = IMG.media) {
  return w.ctx.db.select().from(auditEvents).where(and(eq(auditEvents.action, 'agent.media.focal_set'), eq(auditEvents.targetId, id))).all()
}

function snapshots(w: World) {
  return w.ctx.db.select().from(changes).all().filter((item) => item.kind === 'snapshot' && item.title === 'set_media_focal_point')
}

function body(focal: { x: number; y: number } | null = FOCAL) {
  return { media_id: IMG.media, focal, reason: REASON }
}

describe('set_media_focal_point', () => {
  it('gives MCP, REST and the GUI the same focal point', async () => {
    async function save(via: 'mcp' | 'rest' | 'gui') {
      const w = await world()
      const principal = via === 'gui' ? guiPrincipal(w.publisher) : agentPrincipal(w.agent, via)
      const saved = (await invoke(w.ctx, principal, 'set_media_focal_point', body())) as Saved
      const written = audits(w).at(-1)
      const stored = row(w)
      return {
        saved,
        pixels: [stored.focalX, stored.focalY],
        tokenId: (written?.details as { tokenId?: string | null } | null)?.tokenId,
        expectedToken: via === 'gui' ? null : principal.tokenId,
      }
    }
    const mcp = await save('mcp')
    const rest = await save('rest')
    const gui = await save('gui')
    expect(strip(mcp.saved)).toEqual(strip(rest.saved))
    expect(strip(rest.saved)).toEqual(strip(gui.saved))
    expect(mcp.saved.site_content_notice).toBeTruthy()
    expect(rest.saved.site_content_notice).toBeTruthy()
    expect(gui.saved.site_content_notice).toBeUndefined()
    expect(mcp.saved.media).toMatchObject({ media_id: IMG.media, focal: FOCAL })
    expect(mcp.pixels).toEqual([960, 324])
    expect(rest.pixels).toEqual([960, 324])
    expect(gui.pixels).toEqual([960, 324])
    expect(mcp.tokenId).toBe(mcp.expectedToken)
    expect(rest.tokenId).toBe(rest.expectedToken)
    expect(gui.tokenId).toBeNull()
  })

  it('refuses a call that omits reason', async () => {
    const w = await world()
    const before = [row(w).focalX, row(w).focalY]
    const beforeAudits = audits(w).length
    const beforeSnaps = snapshots(w).length
    const without = { media_id: IMG.media, focal: FOCAL }
    const gui = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'set_media_focal_point', without))
    const mcp = await failure(() => invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'set_media_focal_point', without))
    expect(gui.code).toBe('validation_failed')
    expect(gui.status).toBe(400)
    expect(gui.message).toMatch(/^The input to set_media_focal_point is not valid: reason: /)
    expect(gui.fields).toEqual([{ path: 'reason', message: expect.any(String) }])
    expect(mcp.code).toBe(gui.code)
    expect(mcp.message).toBe(gui.message)
    expect([row(w).focalX, row(w).focalY]).toEqual(before)
    expect(audits(w)).toHaveLength(beforeAudits)
    expect(snapshots(w)).toHaveLength(beforeSnaps)
  })

  it('refuses a role without media.upload before it looks up the photo', async () => {
    const w = await world()
    const none = { id: w.publisher.id, role: 'none' as const, isOperator: false }
    const missing = { media_id: 'med_missing', focal: FOCAL, reason: REASON }
    const refused = await failure(() => invoke(w.ctx, guiPrincipal(none), 'set_media_focal_point', missing))
    expect(refused.code).toBe('forbidden')
    const token = await failure(() => invoke(w.ctx, agentPrincipal({ ...w.agent, actor: { ...w.agent.actor, role: 'none', isOperator: false } }, 'mcp'), 'set_media_focal_point', missing))
    expect(token.code).toBe('forbidden')
    expect(token.message).toBe(refused.message)
    const lookedUp = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'set_media_focal_point', missing))
    expect(lookedUp.code).toBe('not_found')
    expect(row(w).focalX).toBeNull()
  })

  it('refuses a video', async () => {
    const w = await world()
    const input = { media_id: VIDEO, focal: FOCAL, reason: REASON }
    const gui = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'set_media_focal_point', input))
    const mcp = await failure(() => invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'set_media_focal_point', input))
    expect(gui.code).toBe('validation_failed')
    expect(gui.message).toMatch(/video/)
    expect(mcp.message).toBe(gui.message)
    expect(row(w, VIDEO).focalX).toBeNull()
    expect(audits(w, VIDEO)).toHaveLength(0)
  })

  it('records a snapshot a GUI undo restores', async () => {
    const w = await world()
    const before = [row(w).focalX, row(w).focalY]
    await invoke(w.ctx, guiPrincipal(w.publisher), 'set_media_focal_point', body())
    expect([row(w).focalX, row(w).focalY]).toEqual([960, 324])
    const snap = snapshots(w).at(-1)!
    expect(snap.status).toBe('published')
    expect(snap.tokenId).toBeNull()
    expect((snap.snapshot as { op?: string }).op).toBe('set_media_focal_point')
    await invoke(w.ctx, guiPrincipal(w.publisher), 'undo_change', { change_id: snap.id, reason: 'Put the focal point back.' })
    expect([row(w).focalX, row(w).focalY]).toEqual(before)
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, snap.id)).get()!.status).toBe('undone')
  })

  it('undo restores the previous focal point', async () => {
    const w = await world()
    const before = [row(w).focalX, row(w).focalY]
    const inputBody = body()
    await invoke(w.ctx, guiPrincipal(w.publisher), 'set_media_focal_point', inputBody)
    const principal = guiPrincipal(w.publisher)
    const input = setMediaFocalPoint.input.parse(inputBody)
    authorise(principal, setMediaFocalPoint, input)
    await setMediaFocalPoint.undo(w.ctx, principal, input)
    expect([row(w).focalX, row(w).focalY]).toEqual(before)
    expect(snapshots(w).at(-1)?.status).toBe('undone')
  })

  it('advertises the operation schema on MCP and REST', async () => {
    const listed = OPERATION_BY_NAME.get('set_media_focal_point')!
    expect(listed.input).toBe(setMediaFocalPoint.input)
    expect(listed.guiInput).toBeUndefined()
    const schema = inputJsonSchema(listed)
    expect(loadTools({ names: ['set_media_focal_point'] }).tools[0]?.inputSchema).toEqual(schema)
    const w = await world()
    const described = invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'describe_op', { name: 'set_media_focal_point' }) as { inputSchema: unknown }
    expect(described.inputSchema).toEqual(schema)
    const spec = buildOpenApi() as { paths: Record<string, Record<string, unknown>> }
    const post = spec.paths['/media/{media_id}/focal-point']?.post as Record<string, unknown>
    const requestBody = post.requestBody as { content: Record<string, { schema: { properties?: Record<string, unknown>; required?: string[] } }> }
    const bodySchema = requestBody.content['application/json']!.schema
    const properties = { ...(schema.properties as Record<string, unknown>) }
    delete properties.media_id
    expect(bodySchema.properties).toEqual(properties)
    expect(schema.required).toEqual(expect.arrayContaining(['media_id', 'focal', 'reason']))
    expect(bodySchema.required).toEqual((schema.required as string[]).filter((name) => name !== 'media_id'))
    expect(bodySchema.required).toContain('reason')
    expect(bodySchema.required).toContain('focal')
  })
})
