// ADR 0029: every mutating registry op declares undo; any leftover TODO(0029) fails CI.
import { describe, expect, it } from 'vitest'
import { allRegisteredOperations, OPERATION_BY_NAME, type Operation } from '../server/services/agent/operations'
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
        expect(o.revokesCredential, `${o.name} is read and must not set revokesCredential`).toBeUndefined()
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

  it('has no remaining TODO(0029) gaps (area PRs closed the backlog)', () => {
    const todos = mutating(allRegisteredOperations())
      .filter((o) => isTodoUndo(o.undo))
      .map((o) => `${o.name}: ${o.undo.kind === 'exempt' ? o.undo.reason : ''}`)
      .sort()
    // Visible in CI logs; must stay empty after the last area PR.
    console.log(`TODO(0029) undo gaps (${todos.length}):\n${todos.map((t) => `  - ${t}`).join('\n')}`)
    expect(todos).toEqual([])
  })

  it('keeps admin_undo_agent_change as an alias of admin_undo_change', () => {
    const canonical = OPERATION_BY_NAME.get('admin_undo_change')
    const alias = OPERATION_BY_NAME.get('admin_undo_agent_change')
    expect(canonical?.name).toBe('admin_undo_change')
    expect(alias).toBe(canonical)
  })

  it('counts draft, snapshot and exempt writes', () => {
    const counts = { draft: 0, snapshot: 0, exempt: 0 }
    for (const o of mutating(allRegisteredOperations())) counts[o.undo.kind] += 1
    expect(counts).toEqual({ draft: 35, snapshot: 40, exempt: 45 })
  })

  it('keeps permanent exemptions free of TODO(0029)', () => {
    const permanent = mutating(allRegisteredOperations()).filter((o) => o.undo.kind === 'exempt' && !isTodoUndo(o.undo))
    expect(permanent.length).toBeGreaterThan(0)
    for (const o of permanent) {
      expect(o.undo.kind === 'exempt' && o.undo.reason.includes('TODO(0029)'), o.name).toBe(false)
    }
  })

  it('forces exempt undo on every revokesCredential op (structural; no hand-kept name list)', () => {
    const flagged = mutating(allRegisteredOperations()).filter((o) => o.revokesCredential === true)
    expect(flagged.map((o) => o.name).sort()).toEqual(
      [
        'create_backup_key',
        'create_token',
        'disconnect_google_mail',
        'disconnect_xai_login',
        'reset_user_totp',
        'revoke_all_preview_links',
        'revoke_preview_link',
        'revoke_token',
        'rotate_token',
      ].sort(),
    )
    for (const o of flagged) {
      expect(o.undo.kind, `${o.name} revokesCredential ⇒ exempt`).toBe('exempt')
    }
    // Snapshot undo must never claim to revoke a credential (would restore it on undo).
    for (const o of mutating(allRegisteredOperations())) {
      if (o.undo.kind === 'snapshot') {
        expect(o.revokesCredential, `${o.name} is snapshot and must not set revokesCredential`).not.toBe(true)
      }
    }
  })
})
