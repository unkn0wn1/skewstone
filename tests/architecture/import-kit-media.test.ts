// import_kit_media is one invoke, one schema, a snapshot undo, and the upload audit.
import { describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { auditEvents, changes, media } from '../../server/db/schema'
import { OPERATION_BY_NAME, agentPrincipal, guiPrincipal, inputJsonSchema, invoke } from '../../server/services/agent/operations'
import { loadTools } from '../../server/services/agent/mcp'
import { buildOpenApi } from '../../server/services/agent/openapi'
import { AppError } from '../../server/services/errors'
import { importKitMedia } from '../../server/services/ops/media/import_kit_media'
import { authorise } from '../../server/services/policy/authorise'
import { world, type World } from '../agent-helpers'

const REASON = 'The owner asked for this.'
const KIT = 'riverside'
const PICTURE = 'logo'
const SOURCE = 'kit:riverside:logo'
const REFUSAL = "You don't have permission to do that."

type Saved = { media_ids: Record<string, string>; created_ids: string[]; site_content_notice?: string }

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

function logos(w: World) {
  return w.ctx.db.select().from(media).where(eq(media.kitSource, SOURCE)).all()
}

function liveLogos(w: World) {
  return logos(w).filter((row) => !row.deletedAt)
}

function audits(w: World) {
  return w.ctx.db.select().from(auditEvents).where(eq(auditEvents.action, 'agent.media.uploaded')).all()
}

function snapshots(w: World) {
  return w.ctx.db.select().from(changes).all().filter((item) => item.kind === 'snapshot' && item.title === 'import_kit_media')
}

function body(mediaKeys: string[] = [PICTURE]) {
  return { key: KIT, media: mediaKeys, reason: REASON }
}

describe('import_kit_media', () => {
  it('gives MCP, REST and the GUI the same library row', async () => {
    async function save(via: 'mcp' | 'rest' | 'gui') {
      const w = await world()
      const principal = via === 'gui' ? guiPrincipal(w.publisher) : agentPrincipal(w.agent, via)
      const saved = (await invoke(w.ctx, principal, 'import_kit_media', body())) as Saved
      const row = liveLogos(w)[0]
      const written = audits(w).find((item) => item.targetId === row?.id)
      return {
        saved,
        filename: row?.filename,
        alt: row?.alt,
        targetType: written?.targetType,
        reason: (written?.details as { reason?: string; kit?: string; picture?: string } | null)?.reason,
        kit: (written?.details as { kit?: string } | null)?.kit,
        picture: (written?.details as { picture?: string } | null)?.picture,
        tokenId: (written?.details as { tokenId?: string | null } | null)?.tokenId ?? null,
        expectedToken: via === 'gui' ? null : principal.tokenId,
        snapToken: snapshots(w).at(-1)?.tokenId,
      }
    }
    const mcp = await save('mcp')
    const rest = await save('rest')
    const gui = await save('gui')
    const stored = { media_ids: { '@logo': expect.any(String) }, created_ids: [expect.any(String)] }
    expect(strip(mcp.saved)).toEqual(stored)
    expect(strip(rest.saved)).toEqual(stored)
    expect(strip(gui.saved)).toEqual(stored)
    expect(mcp.saved.media_ids['@logo']).toBe(mcp.saved.created_ids[0])
    expect(rest.saved.media_ids['@logo']).toBe(rest.saved.created_ids[0])
    expect(gui.saved.media_ids['@logo']).toBe(gui.saved.created_ids[0])
    expect(mcp.saved.site_content_notice).toBeTruthy()
    expect(rest.saved.site_content_notice).toBeTruthy()
    expect(gui.saved.site_content_notice).toBeUndefined()
    expect(mcp.filename).toBe('pantry-logo.png')
    expect(rest.filename).toBe('pantry-logo.png')
    expect(gui.filename).toBe('pantry-logo.png')
    expect(mcp.alt).toBe('Riverside Community Pantry logo')
    expect(rest.alt).toBe(mcp.alt)
    expect(gui.alt).toBe(mcp.alt)
    expect(mcp.targetType).toBe('media')
    expect(rest.targetType).toBe('media')
    expect(gui.targetType).toBe('media')
    expect(mcp.reason).toBe(REASON)
    expect(rest.reason).toBe(REASON)
    expect(gui.reason).toBe(REASON)
    expect(mcp.kit).toBe(KIT)
    expect(rest.kit).toBe(KIT)
    expect(gui.kit).toBe(KIT)
    expect(mcp.picture).toBe(PICTURE)
    expect(rest.picture).toBe(PICTURE)
    expect(gui.picture).toBe(PICTURE)
    expect(mcp.tokenId).toBe(mcp.expectedToken)
    expect(rest.tokenId).toBe(rest.expectedToken)
    expect(gui.tokenId).toBeNull()
    expect(mcp.snapToken).toBe(mcp.expectedToken)
    expect(rest.snapToken).toBe(rest.expectedToken)
    expect(gui.snapToken).toBeNull()
  }, 30_000)

  it('refuses a call that omits reason', async () => {
    const w = await world()
    const beforeAudits = audits(w).length
    const beforeSnaps = snapshots(w).length
    const without = { key: KIT, media: [PICTURE] }
    const gui = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'import_kit_media', without))
    const mcp = await failure(() => invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'import_kit_media', without))
    expect(gui.code).toBe('validation_failed')
    expect(gui.status).toBe(400)
    expect(gui.message).toMatch(/^The input to import_kit_media is not valid: reason: /)
    expect(gui.fields).toEqual([{ path: 'reason', message: expect.any(String) }])
    expect(mcp.code).toBe(gui.code)
    expect(mcp.message).toBe(gui.message)
    expect(liveLogos(w)).toHaveLength(0)
    expect(audits(w)).toHaveLength(beforeAudits)
    expect(snapshots(w)).toHaveLength(beforeSnaps)
  })

  it('refuses a role without media.upload before it looks up the kit', async () => {
    const w = await world()
    const none = { id: w.publisher.id, role: 'none' as const, isOperator: false }
    const missing = { key: 'missing-kit', media: [PICTURE], reason: REASON }
    const refused = await failure(() => invoke(w.ctx, guiPrincipal(none), 'import_kit_media', missing))
    expect(refused.code).toBe('forbidden')
    expect(refused.message).toBe(REFUSAL)
    const token = await failure(() => invoke(w.ctx, agentPrincipal({ ...w.agent, actor: { ...w.agent.actor, role: 'none', isOperator: false } }, 'mcp'), 'import_kit_media', missing))
    expect(token.code).toBe('forbidden')
    expect(token.message).toBe(refused.message)
    const lookedUp = await failure(() => invoke(w.ctx, guiPrincipal(w.publisher), 'import_kit_media', missing))
    expect(lookedUp.code).toBe('not_found')
    expect(liveLogos(w)).toHaveLength(0)
    expect(audits(w)).toHaveLength(0)
    expect(snapshots(w)).toHaveLength(0)
  })

  it('records a snapshot a GUI undo bins the created rows', async () => {
    const w = await world()
    const saved = (await invoke(w.ctx, guiPrincipal(w.editor), 'import_kit_media', body())) as Saved
    expect(liveLogos(w)).toHaveLength(1)
    const snap = snapshots(w).at(-1)!
    expect(snap.status).toBe('published')
    expect(snap.tokenId).toBeNull()
    expect((snap.snapshot as { op?: string }).op).toBe('import_kit_media')
    await invoke(w.ctx, guiPrincipal(w.editor), 'undo_change', { change_id: snap.id, reason: 'Put the kit picture back.' })
    expect(liveLogos(w)).toHaveLength(0)
    expect(logos(w)[0]?.id).toBe(saved.created_ids[0])
    expect(logos(w)[0]?.deletedAt).toBeTruthy()
    expect(w.ctx.db.select().from(changes).where(eq(changes.id, snap.id)).get()!.status).toBe('undone')
  }, 30_000)

  it('undo bins the created rows', async () => {
    const w = await world()
    const inputBody = body()
    const saved = (await invoke(w.ctx, guiPrincipal(w.editor), 'import_kit_media', inputBody)) as Saved
    expect(liveLogos(w)).toHaveLength(1)
    const principal = guiPrincipal(w.editor)
    const input = importKitMedia.input.parse(inputBody)
    authorise(principal, importKitMedia, input)
    await importKitMedia.undo(w.ctx, principal, input)
    expect(liveLogos(w)).toHaveLength(0)
    expect(logos(w).find((row) => row.id === saved.created_ids[0])?.deletedAt).toBeTruthy()
    expect(snapshots(w).at(-1)?.status).toBe('undone')
  }, 30_000)

  it('a second import creates no copy', async () => {
    async function twice(via: 'gui' | 'mcp') {
      const w = await world()
      const principal = via === 'gui' ? guiPrincipal(w.publisher) : agentPrincipal(w.agent, via)
      const first = (await invoke(w.ctx, principal, 'import_kit_media', body())) as Saved
      const second = (await invoke(w.ctx, principal, 'import_kit_media', body())) as Saved
      return { first: strip(first), second: strip(second), live: liveLogos(w).map((row) => row.id), uploads: audits(w).length }
    }
    const gui = await twice('gui')
    const mcp = await twice('mcp')
    expect(gui.second.created_ids).toEqual([])
    expect(gui.second.media_ids).toEqual(gui.first.media_ids)
    expect(gui.live).toEqual(gui.first.created_ids)
    expect(gui.uploads).toBe(1)
    expect(mcp.second.created_ids).toEqual([])
    expect(mcp.second.media_ids).toEqual(mcp.first.media_ids)
    expect(mcp.live).toEqual(mcp.first.created_ids)
    expect(mcp.uploads).toBe(1)
    expect(mcp.first.media_ids['@logo']).not.toBe(gui.first.media_ids['@logo'])
  }, 30_000)

  it('advertises the operation schema on MCP and REST', async () => {
    const listed = OPERATION_BY_NAME.get('import_kit_media')!
    expect(listed.input).toBe(importKitMedia.input)
    expect(listed.guiInput).toBeUndefined()
    const schema = inputJsonSchema(listed)
    expect(loadTools({ names: ['import_kit_media'] }).tools[0]?.inputSchema).toEqual(schema)
    const w = await world()
    const described = invoke(w.ctx, agentPrincipal(w.agent, 'mcp'), 'describe_op', { name: 'import_kit_media' }) as { inputSchema: unknown }
    expect(described.inputSchema).toEqual(schema)
    const spec = buildOpenApi() as { paths: Record<string, Record<string, unknown>> }
    const post = spec.paths['/kits/import']?.post as Record<string, unknown>
    const requestBody = post.requestBody as { content: Record<string, { schema: { properties?: Record<string, unknown>; required?: string[] } }> }
    const bodySchema = requestBody.content['application/json']!.schema
    expect(bodySchema.properties).toEqual(schema.properties)
    expect(bodySchema.required).toEqual(schema.required)
    expect(schema.required).toEqual(expect.arrayContaining(['key', 'media', 'reason']))
  })
})
