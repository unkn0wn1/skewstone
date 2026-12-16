// The media inspector is the same read for a token and a session (ADR 0005).
// list_media does not return crops or which pages use the file. get_media does.
// Alt and focal saves are set_alt_text and set_media_focal_point. The builder click
// sends pixels; MCP sends a percent. Both store through updateMedia and snapshot.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { media } from '../server/db/schema'
import { operationRight } from '../server/services/agent/discovery'
import { GUI_ONLY_OPERATIONS, OPERATION_BY_NAME, guiPrincipal, invoke } from '../server/services/agent/operations'
import { AppError } from '../server/services/errors'
import { addToken, callOperation, world, type World } from './agent-helpers'
import { IMG } from './helpers'

const REASON = 'The owner asked for this.'

function call(w: World, name: string, input: Record<string, unknown>, agent = w.agent) {
  return callOperation(w.ctx, agent, name, input)
}

function stripNotice(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const { site_content_notice: _notice, ...rest } = value as Record<string, unknown>
  return rest
}

describe('media inspector on MCP uses the same gate as the builder', () => {
  it('reads the same file, crops and usage', async () => {
    const op = OPERATION_BY_NAME.get('get_media')!
    expect(op.level).toBe('read')
    expect(operationRight(op)).toBe('page.read')
    expect(GUI_ONLY_OPERATIONS.some((g) => g.name === 'get_media' || g.name === 'update_media')).toBe(false)
    expect(OPERATION_BY_NAME.has('update_media')).toBe(false)

    const w = await world()
    const publisher = addToken(w, { name: 'Publisher media', access: 'draft', ownerUserId: w.publisher.id })
    const token = stripNotice(call(w, 'get_media', { media_id: IMG.media }, publisher.agent))
    const session = invoke(w.ctx, guiPrincipal(w.publisher), 'get_media', { media_id: IMG.media })
    expect(token).toEqual(session)
    expect(token).toMatchObject({ media: { id: IMG.media }, crops: expect.any(Array), usedOn: expect.any(Array) })
  })

  it('a principal with no content role is forbidden the same way on both', async () => {
    const w = await world()
    const noneAgent = { ...w.agent, actor: { ...w.agent.actor, role: 'none' as const, isOperator: false } }
    const session = { id: w.agent.actor.id, role: 'none' as const, isOperator: false }
    async function failure(fn: () => unknown) {
      try {
        await fn()
        expect.unreachable()
      } catch (error) {
        expect(error).toBeInstanceOf(AppError)
        return error as AppError
      }
    }
    const tokenRead = await failure(() => call(w, 'get_media', { media_id: IMG.media }, noneAgent))
    const sessionRead = await failure(() => invoke(w.ctx, guiPrincipal(session), 'get_media', { media_id: IMG.media }))
    expect(tokenRead.code).toBe('forbidden')
    expect(tokenRead.message).toBe(sessionRead.message)
    expect(tokenRead.message).toBe('You may not read media.')

    const tokenAlt = await failure(() => call(w, 'set_alt_text', { media_id: IMG.media, alt: 'A dog in the street.', reason: REASON }, noneAgent))
    const sessionAlt = await failure(() => invoke(w.ctx, guiPrincipal(session), 'set_alt_text', { media_id: IMG.media, alt: 'A dog in the street.', decorative: false, reason: REASON }))
    expect(tokenAlt.code).toBe('forbidden')
    expect(tokenAlt.message).toBe(sessionAlt.message)
    expect(w.ctx.db.select().from(media).where(eq(media.id, IMG.media)).get()!.alt).not.toBe('A dog in the street.')
  })

  it('a publisher token and a publisher session store the same alt', async () => {
    const w = await world()
    const publisher = addToken(w, { name: 'Publisher alt', access: 'draft', ownerUserId: w.publisher.id })
    const token = stripNotice(call(w, 'set_alt_text', { media_id: IMG.media, alt: 'A dog after treatment.', reason: REASON }, publisher.agent)) as { media: { alt: string } }
    expect(token.media.alt).toBe('A dog after treatment.')
    expect(w.ctx.db.select().from(media).where(eq(media.id, IMG.media)).get()!.alt).toBe('A dog after treatment.')
    const session = invoke(w.ctx, guiPrincipal(w.publisher), 'set_alt_text', { media_id: IMG.media, alt: 'Volunteers with the dog.', decorative: false, reason: REASON }) as { media: { alt: string } }
    expect(session.media.alt).toBe('Volunteers with the dog.')
    expect(w.ctx.db.select().from(media).where(eq(media.id, IMG.media)).get()!.alt).toBe('Volunteers with the dog.')
  })
})
