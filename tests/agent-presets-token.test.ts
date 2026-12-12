// Ready-made token presets: an admin token sees the same list as an admin session. A publisher is forbidden on both.
import { describe, expect, it } from 'vitest'
import { AppError } from '../server/services/errors'
import { guiPrincipal, invoke } from '../server/services/agent/operations'
import { addToken, world, callOperation } from './agent-helpers'

function denial(fn: () => unknown): { code: string; message: string } | null {
  try {
    fn()
    return null
  } catch (e) {
    if (e instanceof AppError) return { code: e.code, message: e.message }
    throw e
  }
}

describe('agent_presets', () => {
  it('an admin token sees the same presets as an admin session', async () => {
    const w = await world()
    const admin = addToken(w, { name: 'Admin presets', access: 'read' })
    const viaToken = callOperation(w.ctx, admin.agent, 'agent_presets', {}) as { presets: { key: string }[]; actions: { key: string }[] }
    const viaGui = invoke(w.ctx, guiPrincipal(w.admin), 'agent_presets', {}) as { presets: { key: string }[]; actions: { key: string }[] }
    expect(viaToken.presets.map((p) => p.key)).toEqual(['read-only', 'drafts', 'takedown', 'copy-editor'])
    expect(viaToken.presets).toEqual(viaGui.presets)
    expect(viaToken.actions).toEqual(viaGui.actions)
    expect(viaGui).not.toHaveProperty('site_content_notice')
  })

  it('denies a publisher token with the same error as a publisher session', async () => {
    const w = await world()
    const publisher = addToken(w, { name: 'Publisher presets', access: 'draft', ownerUserId: w.publisher.id })
    const token = denial(() => callOperation(w.ctx, publisher.agent, 'agent_presets', {}))
    const session = denial(() => invoke(w.ctx, guiPrincipal(w.publisher), 'agent_presets', {}))
    expect(token).toEqual({ code: 'forbidden', message: 'Only admins can see agent rule presets.' })
    expect(session).toEqual(token)
  })
})
