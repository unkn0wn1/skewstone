// ADR 0029: every mutating registry op declares undo; TODO(0029) gaps stay visible until area PRs land.
import { describe, expect, it } from 'vitest'
import { allRegisteredOperations, type Operation } from '../server/services/agent/operations'
import { isTodoUndo } from '../server/services/agent/undo'

type MutatingOp = Extract<Operation, { level: 'draft' | 'decide' | 'manage' }>

function mutating(ops: Operation[]): MutatingOp[] {
  return ops.filter((o): o is MutatingOp => o.level !== 'read')
}

describe('undo policy on the registry (ADR 0029)', () => {
  it('requires undo on every mutating op, and nothing on reads', () => {
    const all = allRegisteredOperations()
    for (const o of all) {
      if (o.level === 'read') {
        expect(o.undo, `${o.name} is read and must not declare undo`).toBeUndefined()
        continue
      }
      expect(o.undo, `${o.name} (${o.level}) is missing undo`).toBeTruthy()
      expect(['draft', 'snapshot', 'exempt'], o.name).toContain(o.undo.kind)
      if (o.undo.kind === 'exempt') {
        expect(o.undo.reason.trim().length, `${o.name} exempt reason`).toBeGreaterThan(3)
      }
      if (o.undo.kind === 'snapshot') {
        expect(typeof o.undo.capture, `${o.name}.capture`).toBe('function')
        expect(typeof o.undo.restore, `${o.name}.restore`).toBe('function')
      }
    }
  })

  it('lists remaining TODO(0029) gaps (shrinks PR by PR; final PR makes this empty)', () => {
    const todos = mutating(allRegisteredOperations())
      .filter((o) => isTodoUndo(o.undo))
      .map((o) => `${o.name}: ${o.undo.kind === 'exempt' ? o.undo.reason : ''}`)
      .sort()
    // Visible in CI logs so the backlog is honest.
    console.log(`TODO(0029) undo gaps (${todos.length}):\n${todos.map((t) => `  - ${t}`).join('\n')}`)
    expect(todos.length).toBeGreaterThan(0)
    for (const line of todos) expect(line).toMatch(/TODO\(0029\): /)
  })

  it('keeps permanent exemptions free of TODO(0029)', () => {
    const permanent = mutating(allRegisteredOperations()).filter((o) => o.undo.kind === 'exempt' && !isTodoUndo(o.undo))
    expect(permanent.length).toBeGreaterThan(0)
    for (const o of permanent) {
      expect(o.undo.kind === 'exempt' && o.undo.reason.includes('TODO(0029)'), o.name).toBe(false)
    }
  })

  it('never marks credential-revoking ops as snapshot (would restore a revoked secret)', () => {
    // Same class as token revoke: undoing must not silently put a credential back.
    const credentialRevoking = new Set([
      'revoke_token',
      'rotate_token',
      'create_token',
      'disconnect_google_mail',
      'disconnect_xai_login',
      'reset_user_totp',
      'create_backup_key',
    ])
    const byName = new Map(allRegisteredOperations().map((o) => [o.name, o]))
    for (const name of credentialRevoking) {
      const o = byName.get(name)
      expect(o, name).toBeTruthy()
      expect(o!.level, name).not.toBe('read')
      expect(o!.undo?.kind, `${name} must be exempt, not snapshot`).toBe('exempt')
    }
  })
})
