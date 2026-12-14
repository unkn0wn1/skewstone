// Access settings (users, roles, the operator flag, invites and tokens) are not undoable: they get an audit trail instead.
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { changes } from '../server/db/schema'
import { invoke, guiPrincipal } from '../server/services/agent/operations'
import { addToken, callOperation, world } from './agent-helpers'
import { requireAgentToken } from '../server/services/agent/tokens'

const REASON = 'The owner asked for this in the chat.'

afterEach(() => {
  delete process.env.SITEBUILDER_SECRET_KEY
})

const tokenSnapshots = (ctx: Parameters<typeof callOperation>[0]) =>
  ctx.db
    .select()
    .from(changes)
    .where(eq(changes.kind, 'snapshot'))
    .all()
    .filter((r) => (r.snapshot as { op?: string } | null)?.op === 'update_token')

describe('update_token is not undoable', () => {
  it('MCP: update_token applies and records no undo snapshot', async () => {
    const w = await world()
    const b = addToken(w, { name: 'Token B', access: 'draft' })
    callOperation(w.ctx, w.agent, 'update_token', { token_id: b.id, status: 'paused', reason: REASON })
    expect(requireAgentToken(w.ctx, b.id).status).toBe('paused')
    expect(tokenSnapshots(w.ctx)).toHaveLength(0)
  })

  it('GUI: update_token applies and records no undo snapshot', async () => {
    const w = await world()
    const b = addToken(w, { name: 'Token B', access: 'draft' })
    invoke(w.ctx, guiPrincipal(w.admin), 'update_token', { token_id: b.id, access: 'read' })
    expect(requireAgentToken(w.ctx, b.id).access).toBe('read')
    expect(tokenSnapshots(w.ctx)).toHaveLength(0)
  })
})
