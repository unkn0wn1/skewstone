import { describe, expect, it } from 'vitest'
import { OPERATIONS, toolDescription } from '../server/services/agent/operations'
import { callOperation } from './agent-helpers'
import { createAgentToken, authenticateAgent } from '../server/services/agent/tokens'
import { setup } from './helpers'

const BACKUP_OPS = ['list_backups', 'create_backup', 'create_backup_key', 'update_backup_settings'] as const

describe('backup tools are operator-only', () => {
  it('says operator-only in the summaries list_ops and describe_op send', () => {
    for (const name of BACKUP_OPS) {
      const op = OPERATIONS.find((item) => item.name === name)
      expect(op, name).toBeTruthy()
      expect(op!.doc.summary.startsWith('Operator only:'), name).toBe(true)
      expect(toolDescription(op!), name).toContain('Operator only.')
    }
  })

  it('lists those summaries for an operator and hides the tools from a site admin', () => {
    const s = setup()
    const adminToken = authenticateAgent(s.ctx, createAgentToken(s.ctx, s.admin, { name: 'Admin bot', access: 'draft' }).secret, null)
    const adminOps = (callOperation(s.ctx, adminToken, 'list_ops', {}) as { ops: { name: string; summary: string }[] }).ops
    expect(adminOps.map((op) => op.name)).not.toEqual(expect.arrayContaining([...BACKUP_OPS]))

    s.install.prepare('UPDATE identities SET platform_operator = 1 WHERE id = ?').run(s.admin.id)
    const operator = { id: s.admin.id, role: 'admin' as const, isOperator: true }
    const operatorToken = authenticateAgent(s.ctx, createAgentToken(s.ctx, operator, { name: 'Host bot', access: 'draft' }).secret, null)
    const listed = (callOperation(s.ctx, operatorToken, 'list_ops', {}) as { ops: { name: string; summary: string }[] }).ops
    for (const name of BACKUP_OPS) {
      const row = listed.find((op) => op.name === name)
      expect(row?.summary.startsWith('Operator only:'), name).toBe(true)
      const described = callOperation(s.ctx, operatorToken, 'describe_op', { name }) as { summary: string }
      expect(described.summary.startsWith('Operator only:'), name).toBe(true)
    }
  })
})
