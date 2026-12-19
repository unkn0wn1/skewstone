// ADR 0036: one expiry rule. Create goes through invoke (GUI and REST) and MCP tools/call.
// Sign-in (authenticateAgent, the check on every bearer request) refuses an expired token
// with the same 401 body as a revoked one.
import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { INSTALL_MIGRATIONS } from '../server/db/install-migrations'
import { runMigrations } from '../server/db/migrate'
import { structuredError } from '../server/services/agent/error-catalog'
import { handleRpc, type RpcRequest } from '../server/services/agent/mcp'
import { agentPrincipal, guiPrincipal, invoke } from '../server/services/agent/operations'
import { TOKEN_DEFAULT_EXPIRY_DAYS } from '../server/services/agent/token-expiry'
import { tokenById } from '../server/services/agent/token-store'
import { authenticateAgent, updateAgentToken } from '../server/services/agent/tokens'
import { installOf } from '../server/services/install-db'
import { createUser } from '../server/services/auth'
import { AppError } from '../server/services/errors'
import { updateUser } from '../server/services/users'
import { callOperation, code, world } from './agent-helpers'
import { setup } from './helpers'

const DAY = 86_400_000
const REASON = 'The owner asked for a token.'
const rpc = (method: string, params: Record<string, unknown> = {}): RpcRequest => ({ jsonrpc: '2.0', id: 1, method, params })

function refusal(ctx: ReturnType<typeof setup>['ctx'], secret: string) {
  try {
    authenticateAgent(ctx, secret, null)
  } catch (e) {
    if (!(e instanceof AppError)) throw e
    return { status: e.status, body: e.toBody(), rest: { error: structuredError(e) } }
  }
  throw new Error('expected the token to be refused')
}

describe('90-day agent token expiry', () => {
  it('GUI, REST and MCP create default to 90 days and return the same expiresAt', async () => {
    const w = await world()
    const at = w.clock.now().getTime() + TOKEN_DEFAULT_EXPIRY_DAYS * DAY
    const expect90 = (iso: string | null) => expect(Date.parse(iso ?? '')).toBe(at)

    const gui = invoke(w.ctx, guiPrincipal(w.admin), 'create_token', { name: 'Laptop', access: 'draft' }) as { token: { id: string; expiresAt: string } }
    expect90(gui.token.expiresAt)

    const issued = invoke(w.ctx, guiPrincipal(w.admin), 'create_token', { user_id: w.publisher.id }) as { token: { id: string; expiresAt: string } }
    expect90(issued.token.expiresAt)

    const rest = invoke(w.ctx, agentPrincipal(w.agent, 'rest'), 'create_token', { name: 'From REST', reason: REASON }) as {
      token: { id: string; expiresAt: string }
    }
    expect90(rest.token.expiresAt)

    const mcp = (await handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'create_token', arguments: { name: 'From MCP', reason: REASON } }))) as {
      result: { isError: boolean; structuredContent: { token: { id: string; expiresAt: string } } }
    }
    expect(mcp.result.isError).toBe(false)
    expect90(mcp.result.structuredContent.token.expiresAt)

    const restListed = invoke(w.ctx, agentPrincipal(w.agent, 'rest'), 'list_tokens', {}) as { tokens: { id: string; expiresAt: string }[] }
    const mcpListed = (await handleRpc(w.ctx, w.agent, rpc('tools/call', { name: 'list_tokens', arguments: {} }))) as {
      result: { structuredContent: { tokens: { id: string; expiresAt: string }[] } }
    }
    const guiListed = invoke(w.ctx, guiPrincipal(w.admin), 'list_tokens', {}) as { tokens: { id: string; expiresAt: string }[] }
    for (const id of [gui.token.id, issued.token.id, rest.token.id, mcp.result.structuredContent.token.id]) {
      const fromRest = restListed.tokens.find((t) => t.id === id)!
      const fromMcp = mcpListed.result.structuredContent.tokens.find((t) => t.id === id)!
      const fromGui = guiListed.tokens.find((t) => t.id === id)!
      expect(fromRest.expiresAt).toBe(fromMcp.expiresAt)
      expect(fromGui.expiresAt).toBe(fromRest.expiresAt)
    }
    const open = invoke(w.ctx, guiPrincipal(w.admin), 'create_token', { name: 'Open', access: 'draft', expiresAt: null }) as {
      token: { expiresAt: string | null }
    }
    expect(open.token.expiresAt).toBeNull()
  })

  it('an expired token gets the same 401 as a revoked token', async () => {
    const w = await world()
    const short = callOperation(w.ctx, w.agent, 'create_token', { name: 'Short', expires_in_days: 1, reason: REASON }) as { secret: string }
    const doomed = callOperation(w.ctx, w.agent, 'create_token', { name: 'Doomed', expires_in_days: 30, reason: REASON }) as {
      secret: string
      token: { id: string }
    }
    callOperation(w.ctx, w.agent, 'revoke_token', { token_id: doomed.token.id, reason: REASON })
    expect(authenticateAgent(w.ctx, short.secret, null).token.name).toBe('Short')
    w.clock.advance(DAY + 1000)
    const expired = refusal(w.ctx, short.secret)
    const revoked = refusal(w.ctx, doomed.secret)
    expect(expired.status).toBe(401)
    expect(expired.body).toEqual(revoked.body)
    expect(expired.rest).toEqual(revoked.rest)
    expect(expired.body.error).toMatchObject({ code: 'unauthenticated' })
    expect(expired.body.error.message).toMatch(/expired or revoked/)
  })

  it('the install migration sets only null expiries, and a later run leaves a new null alone', () => {
    const step = INSTALL_MIGRATIONS.find((m) => m.name === '0004_agent_token_expiry.sql')
    expect(step?.sql).toContain('WHERE expires_at IS NULL')
    expect(step?.sql).toContain(`+${TOKEN_DEFAULT_EXPIRY_DAYS} days`)
    const prior = INSTALL_MIGRATIONS.filter((m) => m.name !== '0004_agent_token_expiry.sql')
    const db = new Database(':memory:')
    runMigrations(db, prior)
    db.prepare(`INSERT INTO identities (id, email, name, status, platform_operator, created_at) VALUES ('idn_old', 'old@example.org', 'Old', 'active', 0, '2026-01-01T00:00:00.000Z')`).run()
    const insert = db.prepare(`INSERT INTO agent_tokens (
      id, identity_id, name, secret_hash, prefix, access, rules, status, expires_at, created_at, created_by, created_site_id
    ) VALUES (?, 'idn_old', ?, ?, 'sbt_test', 'draft', '[]', 'active', ?, '2026-01-01T00:00:00.000Z', 'idn_old', 'site_test')`)
    insert.run('agt_null', 'Blank', 'hash-null', null)
    insert.run('agt_set', 'Dated', 'hash-set', '2026-06-01T00:00:00.000Z')
    const before = Date.now()
    expect(runMigrations(db, INSTALL_MIGRATIONS)).toEqual(['0004_agent_token_expiry.sql'])
    const after = Date.now()
    const nulled = db.prepare('SELECT expires_at FROM agent_tokens WHERE id = ?').get('agt_null') as { expires_at: string }
    const kept = db.prepare('SELECT expires_at FROM agent_tokens WHERE id = ?').get('agt_set') as { expires_at: string }
    expect(kept.expires_at).toBe('2026-06-01T00:00:00.000Z')
    const exp = Date.parse(nulled.expires_at)
    expect(exp).toBeGreaterThanOrEqual(before + TOKEN_DEFAULT_EXPIRY_DAYS * DAY - 5_000)
    expect(exp).toBeLessThanOrEqual(after + TOKEN_DEFAULT_EXPIRY_DAYS * DAY + 5_000)
    insert.run('agt_never', 'Chosen', 'hash-never', null)
    expect(runMigrations(db, INSTALL_MIGRATIONS)).toEqual([])
    expect(db.prepare('SELECT expires_at FROM agent_tokens WHERE id = ?').get('agt_never')).toEqual({ expires_at: null })
    expect(db.prepare('SELECT expires_at FROM agent_tokens WHERE id = ?').get('agt_null')).toEqual({ expires_at: nulled.expires_at })
    db.close()
  })

  it('clearing the operator flag or reactivating an account leaves a paused token paused', async () => {
    const s = setup()
    const op = (email: string, name: string) => {
      const { user } = createUser(s.ctx, { email, name, role: 'admin', isOperator: true, password: 'a-long-test-password' })
      return { id: user.id, role: 'admin' as const, isOperator: true }
    }
    const owner = op('owner-flag@example.org', 'Owner')
    const other = op('other-flag@example.org', 'Other')
    const made = invoke(s.ctx, guiPrincipal(owner), 'create_token', { name: 'Held', access: 'draft' }) as { secret: string; token: { id: string } }
    updateAgentToken(s.ctx, other, made.token.id, { status: 'paused' })
    updateUser(s.ctx, other, owner.id, { isOperator: false })
    expect(tokenById(installOf(s.ctx), made.token.id)?.status).toBe('paused')
    updateUser(s.ctx, other, owner.id, { status: 'deactivated' })
    updateUser(s.ctx, other, owner.id, { status: 'active' })
    const row = tokenById(installOf(s.ctx), made.token.id)
    expect(row?.status).toBe('paused')
    expect(row?.pausedReason).toBeTruthy()
    expect(await code(() => authenticateAgent(s.ctx, made.secret, null))).toBe('agent_paused')
  })

  it('pausing and resuming a read-only token keeps its access and deny rules', () => {
    const s = setup()
    const { user } = createUser(s.ctx, { email: 'keep-access@example.org', name: 'Keeper', role: 'admin', isOperator: true, password: 'a-long-test-password' })
    const admin = { id: user.id, role: 'admin' as const, isOperator: true }
    const rules = [{ label: 'No operator tools', actions: ['operator'], result: 'deny' }]
    const made = invoke(s.ctx, guiPrincipal(admin), 'create_token', { name: 'Reader', access: 'read', rules }) as { token: { id: string } }
    updateAgentToken(s.ctx, admin, made.token.id, { status: 'paused' })
    updateAgentToken(s.ctx, admin, made.token.id, { status: 'active' })
    const row = tokenById(installOf(s.ctx), made.token.id)
    expect(row?.access).toBe('read')
    expect(row?.rules).toHaveLength(1)
  })
})
