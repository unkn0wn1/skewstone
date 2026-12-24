// Every operation on the new registry declares the fields ADR 0052 requires.
// Plan PR 4 (ADR 0042) adds tests/architecture/role-matrix.test.ts beside this file.
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { agentCalls, changes } from '../../server/db/schema'
import { AppError } from '../../server/services/errors'
import { OPERATION_BY_NAME, agentPrincipal, guiPrincipal, invoke } from '../../server/services/agent/operations'
import { defineOperation, type DefinedOperation, type DemoPolicy } from '../../server/services/ops/define'
import { invokeDefined } from '../../server/services/ops/invoke'
import { definedOperations } from '../../server/services/ops/registry'
import { addToken, world } from '../agent-helpers'
import { siteContentFingerprint } from './site-content'

const SITE_DATA = new Set(['page', 'block', 'site_part', 'media', 'brand', 'menu', 'settings', 'domain', 'site', 'navigation'])
const EXEMPTION = /user-level|credential|derived/i
const READ_ONLY = 'This token is read-only. Ask the site owner for a token that can make drafts.'

const input = z.object({}).strict()

// Declaring reversibility or undo on a read must fail typecheck. These are not called.
function readDeclaresNothing(): void {
  defineOperation<Record<string, never>>()({
    name: 'read_declares_reversibility',
    effect: 'read',
    input,
    right: { kind: 'public' },
    audit: { action: 'x', targetType: 'x' },
    execute: () => undefined,
    // @ts-expect-error a read declares no reversibility
    reversibility: { kind: 'none', reason: 'user-level' },
  })
  defineOperation<Record<string, never>>()({
    name: 'read_declares_undo',
    effect: 'read',
    input,
    right: { kind: 'public' },
    audit: { action: 'x', targetType: 'x' },
    execute: () => undefined,
    // @ts-expect-error a read declares no undo
    undo: () => undefined,
  })
  // @ts-expect-error effect is required
  defineOperation<Record<string, never>>()({
    name: 'missing_effect',
    input,
    right: { kind: 'public' },
    audit: { action: 'x', targetType: 'x' },
    execute: () => undefined,
    reversibility: { kind: 'none', reason: 'user-level' },
  })
  // @ts-expect-error demo policy is required on writes
  defineOperation<Record<string, never>>()({
    name: 'write_missing_demo',
    effect: 'write',
    input,
    right: { kind: 'public' },
    audit: { action: 'x', targetType: 'x' },
    execute: () => undefined,
    reversibility: { kind: 'none', reason: 'user-level' },
  })
}
void readDeclaresNothing

function isValidDemoPolicy(policy: DemoPolicy | undefined): boolean {
  if (policy === 'allow' || policy === 'when_agent_door') return true
  return typeof policy === 'object' && policy !== null && typeof policy.deny === 'string' && policy.deny.trim().length > 0
}

describe('defined operations', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('declares name, input, right, effect and audit, and a write of site data can be reversed', () => {
    const ops = definedOperations as readonly DefinedOperation<unknown>[]
    expect(ops.length).toBeGreaterThan(0)
    for (const op of ops) {
      expect(op.name).toMatch(/^[a-z0-9_]+$/)
      expect(op.input).toBeTruthy()
      expect(op.right.kind === 'ladder' || op.right.kind === 'self' || op.right.kind === 'public').toBe(true)
      expect(op.audit.action).toBeTruthy()
      expect(op.audit.targetType).toBeTruthy()
      expect(typeof op.execute).toBe('function')
      if (op.effect === 'read') {
        expect(op.reversibility, op.name).toBeUndefined()
        expect(op.undo, op.name).toBeUndefined()
        if (op.demo !== undefined) expect(isValidDemoPolicy(op.demo), op.name).toBe(true)
        continue
      }
      expect(isValidDemoPolicy(op.demo), `${op.name} must declare a valid demo policy`).toBe(true)
      if (op.reversibility.kind === 'undo') {
        if (!('undo' in op)) throw new Error(`${op.name} declares an undo and has no undo function`)
        expect(typeof op.undo).toBe('function')
      }
      if (op.reversibility.kind === 'soft_delete') expect(op.reversibility.graceDays).toBe(30)
      if (op.reversibility.kind === 'none') {
        // A release written by this op is site data. rollback_site is the reversal, so the reason names it.
        const reversedByRollback = /rollback_site/.test(op.reversibility.reason)
        if (reversedByRollback) expect(op.reversibility.reason.trim().length, op.name).toBeGreaterThan(3)
        else {
          expect(op.reversibility.reason).toMatch(EXEMPTION)
          expect(SITE_DATA.has(op.audit.targetType), `${op.name} is site data and must be reversible`).toBe(false)
        }
      }
    }
  })

  it('matches the legacy level: a read is level read, and a write is not', () => {
    const ops = definedOperations as readonly DefinedOperation<unknown>[]
    for (const op of ops) {
      const legacy = OPERATION_BY_NAME.get(op.name)
      expect(legacy, op.name).toBeTruthy()
      if (op.effect === 'read') expect(legacy!.level, op.name).toBe('read')
      else expect(legacy!.level, op.name).not.toBe('read')
    }
  })

  it('lets a read-only token call a read, counts it as a read, and records no snapshot', async () => {
    const w = await world()
    const ro = addToken(w, { name: 'Reader', access: 'read' })
    const probe = defineOperation<Record<string, never>>()({
      name: 'registry_read_probe',
      effect: 'read',
      input,
      right: { kind: 'public' },
      audit: { action: 'registry.read_probe', targetType: 'probe' },
      execute: () => ({ ok: true }),
    })
    const before = siteContentFingerprint(w.ctx)
    const snapshotsBefore = w.ctx.db.select().from(changes).all().filter((row) => row.kind === 'snapshot').length
    let wrapped = false
    const result = invokeDefined(w.ctx, agentPrincipal(ro.agent, 'rest'), probe, {}, {
      legacy: undefined,
      decorate: (value) => value,
      onBlocked: () => undefined,
      aroundExecute: () => {
        wrapped = true
        return { wrapped: true }
      },
    })
    expect(result).toEqual({ ok: true })
    expect(wrapped).toBe(false)
    expect(siteContentFingerprint(w.ctx)).toEqual(before)
    expect(w.ctx.db.select().from(changes).all().filter((row) => row.kind === 'snapshot')).toHaveLength(snapshotsBefore)
    const calls = w.ctx.db.select().from(agentCalls).where(eq(agentCalls.tokenId, ro.agent.token.id)).all()
    expect(calls.map((row) => row.kind)).toEqual(['read'])

    try {
      invoke(w.ctx, agentPrincipal(ro.agent, 'rest'), 'set_alt_text', { media_id: 'med_x', alt: 'A field.', reason: 'Should be refused.' })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect((error as AppError).message).toBe(READ_ONLY)
    }
    expect(w.ctx.db.select().from(agentCalls).where(eq(agentCalls.tokenId, ro.agent.token.id)).all().map((row) => row.kind)).toEqual(['read'])
  })

  it('enforces declarative demo policy in invokeDefined before authorise and execute', async () => {
    const w = await world()
    vi.stubEnv('SITEBUILDER_DEMO_MODE', '1')
    vi.stubEnv('SITEBUILDER_DEMO_AGENT_HOST', '')
    let executed = false
    const denied = defineOperation<Record<string, never>>()({
      name: 'demo_denied_probe',
      effect: 'write',
      demo: { deny: 'Disabled in demo.' },
      input,
      right: { kind: 'ladder', action: 'system.write', target: [{ kind: 'operator_only' }] },
      reversibility: { kind: 'none', reason: 'user-level' },
      audit: { action: 'probe.denied', targetType: 'probe' },
      execute: () => {
        executed = true
        return { ok: true }
      },
    })
    const agentDoorOnly = defineOperation<Record<string, never>>()({
      name: 'demo_door_probe',
      effect: 'write',
      demo: 'when_agent_door',
      input,
      right: { kind: 'public' },
      reversibility: { kind: 'none', reason: 'user-level' },
      audit: { action: 'probe.door', targetType: 'probe' },
      execute: () => ({ ok: true }),
    })
    const guiHooks = {
      legacy: { allowGui: true, runGui: () => undefined },
      decorate: (value: unknown) => value,
      onBlocked: () => undefined,
    }
    const nonOperator = guiPrincipal({ id: w.admin.id, role: 'publisher', isOperator: false })
    expect(() => invokeDefined(w.ctx, nonOperator, denied, {}, guiHooks)).toThrowError(new AppError('forbidden', 'Disabled in demo.'))
    expect(executed).toBe(false)
    expect(() => invokeDefined(w.ctx, nonOperator, agentDoorOnly, {}, guiHooks)).toThrowError(new AppError('forbidden', 'Agent tokens are turned off on the public demo.'))
    vi.stubEnv('SITEBUILDER_DEMO_AGENT_HOST', 'demo-agent.internal')
    vi.stubEnv('SITEBUILDER_AGENT_GATEWAY', '1')
    expect(invokeDefined(w.ctx, nonOperator, agentDoorOnly, {}, guiHooks)).toEqual({ ok: true })
  })
})
