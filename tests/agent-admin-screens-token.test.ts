// The admin change screens and the agent audit gate on can() alone (ADR 0005): an admin token sees what an admin
// session sees, and a publisher token is refused with the same error as a publisher session.
import { describe, expect, it } from 'vitest'
import { AppError } from '../server/services/errors'
import { getAnyChange, listAgentAudit, listAllChanges, previewForAdmin } from '../server/services/agent/admin'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { addToken, callOperation, PUBLISH_ALL, SIGNUP, world } from './agent-helpers'

const REASON = 'The owner asked to take the old signup link down.'

function denial(fn: () => unknown): { code: string; message: string } | null {
  try {
    fn()
    return null
  } catch (e) {
    if (e instanceof AppError) return { code: e.code, message: e.message }
    throw e
  }
}

async function withChange() {
  const w = await world(PUBLISH_ALL)
  const r = callOperation(w.ctx, w.agent, 'remove_link', { url: SIGNUP, everywhere: true, reason: REASON }) as { change: { id: string } }
  const admin = addToken(w, { name: 'Admin screens', access: 'read' })
  const publisher = addToken(w, { name: 'Publisher screens', access: 'draft', ownerUserId: w.publisher.id })
  return { ...w, changeId: r.change.id, adminToken: admin.agent.actor, publisherToken: publisher.agent.actor, adminAgent: admin.agent, publisherAgent: publisher.agent }
}

describe('admin change screens and agent audit: a token is its owner', () => {
  it('an admin token lists, reads and previews changes exactly as an admin session does', async () => {
    const w = await withChange()
    expect(w.adminToken.agent).toBeTruthy()
    expect(listAllChanges(w.ctx, w.adminToken, { limit: 50 })).toEqual(listAllChanges(w.ctx, w.admin, { limit: 50 }))
    expect(getAnyChange(w.ctx, w.adminToken, w.changeId)).toEqual(getAnyChange(w.ctx, w.admin, w.changeId))
    expect(previewForAdmin(w.ctx, w.adminToken, w.changeId)).toEqual(previewForAdmin(w.ctx, w.admin, w.changeId))
  })

  it('a publisher token is refused like a publisher session on every admin screen', async () => {
    const w = await withChange()
    const screens: [string, (actor: typeof w.admin) => unknown][] = [
      ['list', (a) => listAllChanges(w.ctx, a, { limit: 50 })],
      ['get', (a) => getAnyChange(w.ctx, a, w.changeId)],
      ['preview', (a) => previewForAdmin(w.ctx, a, w.changeId)],
      ['audit', (a) => listAgentAudit(w.ctx, a, { page: 1, pageSize: 25 })],
    ]
    for (const [name, run] of screens) {
      const token = denial(() => run(w.publisherToken))
      expect(token, name).toEqual({ code: 'forbidden', message: 'Only admins can see and undo agent changes.' })
      expect(denial(() => run(w.publisher)), name).toEqual(token)
    }
  })

  it('list_agent_audit over a token returns the same events as the builder screen', async () => {
    const w = await withChange()
    const { site_content_notice: _notice, ...viaToken } = callOperation(w.ctx, w.adminAgent, 'list_agent_audit', { page: 1, page_size: 50 }) as Record<string, unknown>
    const viaGui = invoke(w.ctx, guiPrincipal(w.admin), 'list_agent_audit', { page: 1, pageSize: 50 })
    expect(viaToken).toEqual(viaGui)
    expect(viaToken.total).toBeGreaterThan(0)
    const byToken = callOperation(w.ctx, w.adminAgent, 'list_agent_audit', { token_id: w.tokenId }) as { items: { tokenName: string | null }[] }
    expect(byToken.items.length).toBeGreaterThan(0)
    expect(denial(() => callOperation(w.ctx, w.publisherAgent, 'list_agent_audit', {}))).toEqual(denial(() => invoke(w.ctx, guiPrincipal(w.publisher), 'list_agent_audit', {})))
  })
})
