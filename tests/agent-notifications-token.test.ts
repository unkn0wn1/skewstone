// The bell is the signed-in person's rows. No role gate: a token and a session with the same id see the same list.
import { describe, expect, it } from 'vitest'
import { notifications } from '../server/db/schema'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { newId } from '../shared/ids'
import { addToken, code, world, callOperation } from './agent-helpers'

function note(w: Awaited<ReturnType<typeof world>>, userId: string, message: string) {
  const id = newId('notification', w.ctx.now().getTime())
  w.ctx.db.insert(notifications).values({
    id,
    siteId: w.ctx.siteId,
    userId,
    kind: 'publish_failed',
    message,
    createdAt: w.ctx.now().toISOString(),
  }).run()
  return id
}

function ids(result: { items: { id: string }[] }) {
  return result.items.map((item) => item.id).sort()
}

describe('list_notifications is the person\'s own rows on a token and a session', () => {
  it('a publisher token sees the same rows as a publisher session, and not an admin\'s', async () => {
    const w = await world()
    const pubId = note(w, w.publisher.id, 'Your publish failed.')
    const adminId = note(w, w.admin.id, 'Backup failed.')
    const publisher = addToken(w, { name: 'Publisher bell', access: 'draft', ownerUserId: w.publisher.id })
    const adminTok = addToken(w, { name: 'Admin bell', access: 'read' })

    const viaToken = callOperation(w.ctx, publisher.agent, 'list_notifications', {}) as { items: { id: string; message: string }[] }
    const viaGui = invoke(w.ctx, guiPrincipal(w.publisher), 'list_notifications', {}) as { items: { id: string }[] }
    expect(ids(viaToken)).toEqual(ids(viaGui))
    expect(ids(viaToken)).toContain(pubId)
    expect(ids(viaToken)).not.toContain(adminId)
    expect(viaToken.items.find((item) => item.id === pubId)?.message).toBe('Your publish failed.')
    expect(viaGui).not.toHaveProperty('site_content_notice')

    const asAdmin = callOperation(w.ctx, adminTok.agent, 'list_notifications', {}) as { items: { id: string }[] }
    const adminGui = invoke(w.ctx, guiPrincipal(w.admin), 'list_notifications', {}) as { items: { id: string }[] }
    expect(ids(asAdmin)).toEqual(ids(adminGui))
    expect(ids(asAdmin)).toContain(adminId)
    expect(ids(asAdmin)).not.toContain(pubId)
  })

  it('a role-none principal is not forbidden: both surfaces return that person\'s rows', async () => {
    const w = await world()
    const publisher = addToken(w, { name: 'Publisher bell', access: 'draft', ownerUserId: w.publisher.id })
    const noneAgent = { ...publisher.agent, actor: { ...publisher.agent.actor, role: 'none' as const, isOperator: false } }
    const session = { id: w.publisher.id, role: 'none' as const, isOperator: false }
    const id = note(w, w.publisher.id, 'Still yours.')
    expect(ids(callOperation(w.ctx, noneAgent, 'list_notifications', {}) as { items: { id: string }[] })).toEqual([id])
    expect(ids(invoke(w.ctx, guiPrincipal(session), 'list_notifications', {}) as { items: { id: string }[] })).toEqual([id])
    expect(await code(() => callOperation(w.ctx, noneAgent, 'list_notifications', {}))).toBe('ok')
  })
})
