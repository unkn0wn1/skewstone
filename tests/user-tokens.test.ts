// AI tokens belong to a person and inherit their role (Spencer, 3 Dec 2026). Site A tokens on site B: tests/multisite/stage6.test.ts.
import { describe, expect, it } from 'vitest'
import { auditEvents } from '../server/db/schema'
import { createUser } from '../server/services/auth'
import { guiPrincipal, invoke, OPERATION_BY_NAME } from '../server/services/agent/operations'
import { authenticateAgent, createAgentToken, listAgentTokens, revokeAgentToken } from '../server/services/agent/tokens'
import { issueUserToken, listUserTokens, regenerateAgentToken, tokenLabels } from '../server/services/agent/user-tokens'
import { claudeSnippet, mcpUrl } from '../app/utils/ai-access'
import { updateUser } from '../server/services/users'
import { setup } from './helpers'
import { code } from './agent-helpers'

describe('AI tokens that belong to a person', () => {
  it("an admin issues a token for an editor; it acts as the editor and can't do admin things", async () => {
    const s = setup()
    const { secret, token } = issueUserToken(s.ctx, s.admin, s.editor.id, {})
    expect(token.ownerUserId).toBe(s.editor.id)
    expect(token.access).toBe('draft')
    const agent = authenticateAgent(s.ctx, secret, null)
    expect(agent.actor.id).toBe(s.editor.id)
    expect(agent.actor.role).toBe('designer')
    expect(await code(() => listAgentTokens(s.ctx, agent.actor))).toBe('forbidden')
    expect(await code(() => issueUserToken(s.ctx, agent.actor, s.editor.id, {}))).toBe('forbidden')
    expect(await code(() => regenerateAgentToken(s.ctx, agent.actor, token.id))).toBe('forbidden')
  })

  it('people manage their own tokens, not anyone else\'s', async () => {
    const s = setup()
    const mine = issueUserToken(s.ctx, s.editor, s.editor.id, { name: 'Claude' })
    expect(listUserTokens(s.ctx, s.editor, s.editor.id).map((t) => t.id)).toEqual([mine.token.id])
    expect(await code(() => issueUserToken(s.ctx, s.editor, s.admin.id, {}))).toBe('forbidden')
    expect(await code(() => listUserTokens(s.ctx, s.editor, s.admin.id))).toBe('forbidden')
    const theirs = issueUserToken(s.ctx, s.admin, s.editor2.id, {})
    expect(await code(() => revokeAgentToken(s.ctx, s.editor, theirs.token.id))).toBe('forbidden')
    expect(await code(() => createAgentToken(s.ctx, s.editor, { name: 'x', ownerUserId: s.admin.id } as never))).toBe('forbidden')
  })

  it('regenerate swaps the secret; revoke and deactivation stop it; all are audited', async () => {
    const s = setup()
    const first = issueUserToken(s.ctx, s.admin, s.editor.id, {})
    const again = regenerateAgentToken(s.ctx, s.admin, first.token.id)
    expect(again.token.id).toBe(first.token.id)
    expect(await code(() => authenticateAgent(s.ctx, first.secret, null))).toBe('unauthenticated')
    expect(authenticateAgent(s.ctx, again.secret, null).actor.id).toBe(s.editor.id)
    updateUser(s.ctx, s.admin, s.editor.id, { status: 'deactivated' })
    expect(await code(() => authenticateAgent(s.ctx, again.secret, null))).toBe('unauthenticated')
    updateUser(s.ctx, s.admin, s.editor.id, { status: 'active' })
    revokeAgentToken(s.ctx, s.editor, first.token.id)
    expect(await code(() => authenticateAgent(s.ctx, again.secret, null))).toBe('unauthenticated')
    expect(listUserTokens(s.ctx, s.admin, s.editor.id)).toEqual([])
    const actions = s.ctx.db.select().from(auditEvents).all().map((e) => e.action)
    for (const a of ['agent.token.created', 'agent.token.regenerated', 'agent.token.revoked']) expect(actions).toContain(a)
    expect(JSON.stringify(s.ctx.db.select().from(auditEvents).all())).not.toContain(again.secret)
  })

  it('tokens made before this change already belong to their maker, and keep working (no data migration)', () => {
    const s = setup()
    const legacy = createAgentToken(s.ctx, s.admin, { name: 'Old bot', access: 'draft' } as never)
    expect(listUserTokens(s.ctx, s.admin, s.admin.id).map((t) => t.id)).toContain(legacy.token.id)
    expect(authenticateAgent(s.ctx, legacy.secret, null).actor.id).toBe(s.admin.id)
    expect(tokenLabels(s.ctx).get(legacy.token.id)).toMatch(/^Old bot \(.+\)$/)
  })

  it('the users screen lists and issues through list_tokens and create_token, and cannot mint above itself', async () => {
    const s = setup()
    expect(OPERATION_BY_NAME.has('list_user_tokens')).toBe(false)
    expect(OPERATION_BY_NAME.has('issue_user_token')).toBe(false)

    const made = invoke(s.ctx, guiPrincipal(s.admin), 'create_token', { user_id: s.editor.id }) as {
      secret: string
      token: { id: string; ownerUserId: string; access: string; name: string; siteIds: string[] | null }
    }
    expect(made.secret).toMatch(/^sbt_/)
    expect(made.token).toMatchObject({ ownerUserId: s.editor.id, access: 'draft', name: "asha's AI", siteIds: [s.ctx.siteId] })

    const listed = invoke(s.ctx, guiPrincipal(s.admin), 'list_tokens', { user_id: s.editor.id }) as { tokens: { id: string }[]; allPaused?: boolean }
    expect(listed.tokens.map((t) => t.id)).toEqual([made.token.id])
    expect(listed.allPaused).toBeUndefined()

    const settingsMade = invoke(s.ctx, guiPrincipal(s.admin), 'create_token', { name: 'Laptop', access: 'read', ipAllow: null }) as {
      token: { name: string; access: string; ownerUserId: string; siteIds: string[] | null }
    }
    expect(settingsMade.token).toMatchObject({ name: 'Laptop', access: 'read', ownerUserId: s.admin.id, siteIds: null })

    const settings = invoke(s.ctx, guiPrincipal(s.admin), 'list_tokens', {}) as { tokens: { id: string }[]; allPaused: boolean; appConnections: boolean; gatewayEnabled: boolean }
    expect(settings.tokens.map((t) => t.id)).toContain(made.token.id)
    expect(typeof settings.allPaused).toBe('boolean')
    expect(settings.appConnections).toBe(true)
    expect(typeof settings.gatewayEnabled).toBe('boolean')
    invoke(s.ctx, guiPrincipal(s.admin), 'set_app_connections', { enabled: false, reason: 'Turn apps off for this site.' })
    const closed = invoke(s.ctx, guiPrincipal(s.admin), 'list_tokens', {}) as { appConnections: boolean }
    expect(closed.appConnections).toBe(false)

    const self = invoke(s.ctx, guiPrincipal(s.editor), 'create_token', { user_id: s.editor.id, name: 'Mine' }) as { token: { name: string; siteIds: string[] | null } }
    expect(self.token).toMatchObject({ name: 'Mine', siteIds: null })
    const own = invoke(s.ctx, guiPrincipal(s.editor), 'list_tokens', { user_id: s.editor.id }) as { tokens: { id: string }[] }
    expect(own.tokens.map((t) => t.id)).toContain(made.token.id)

    expect(await code(() => invoke(s.ctx, guiPrincipal(s.editor), 'create_token', { user_id: s.admin.id }))).toBe('forbidden')
    expect(await code(() => invoke(s.ctx, guiPrincipal(s.editor), 'list_tokens', { user_id: s.admin.id }))).toBe('forbidden')
    expect(await code(() => invoke(s.ctx, guiPrincipal(s.editor), 'list_tokens', {}))).toBe('forbidden')

    const op = createUser(s.ctx, { email: 'op@example.org', name: 'Op', role: 'admin', isOperator: true, password: 'a-long-test-password' }).user
    expect(await code(() => invoke(s.ctx, guiPrincipal(s.admin), 'create_token', { user_id: op.id, name: 'Op AI' }))).toBe('forbidden')
    expect(JSON.stringify(s.ctx.db.select().from(auditEvents).all())).not.toContain(made.secret)
  })

  it('the setup line points at this site', () => {
    expect(mcpUrl('https://b.example', '/users')).toBe('https://b.example/agent/mcp')
    expect(mcpUrl('https://b.example', '/s/harbour/account')).toBe('https://b.example/agent/s/harbour/mcp')
    expect(mcpUrl('https://b.example', '/users', 'riverside-community-pantry')).toBe('https://b.example/agent/s/riverside-community-pantry/mcp')
    expect(claudeSnippet('https://b.example/agent/mcp', 'sbt_x')).toContain('Bearer sbt_x')
  })
})
