// Every operation on the new registry declares the fields ADR 0052 requires.
// Plan PR 4 (ADR 0042) adds tests/architecture/role-matrix.test.ts beside this file.
import { describe, expect, it } from 'vitest'
import type { DefinedOperation } from '../../server/services/ops/define'
import { definedOperations } from '../../server/services/ops/registry'

const SITE_DATA = new Set(['page', 'block', 'site_part', 'media', 'brand', 'menu', 'settings', 'domain', 'site', 'navigation'])
const EXEMPTION = /user-level|credential|derived/i

describe('defined operations', () => {
  it('declares name, input, right, reversibility and audit, and site data can be reversed', () => {
    const ops = definedOperations as readonly DefinedOperation<unknown>[]
    expect(ops.length).toBeGreaterThan(0)
    for (const op of ops) {
      expect(op.name).toMatch(/^[a-z0-9_]+$/)
      expect(op.input).toBeTruthy()
      expect(op.right.kind === 'ladder' || op.right.kind === 'self' || op.right.kind === 'public').toBe(true)
      expect(op.audit.action).toBeTruthy()
      expect(op.audit.targetType).toBeTruthy()
      expect(typeof op.execute).toBe('function')
      const reversibility = op.reversibility
      if (reversibility.kind === 'undo') {
        if (!('undo' in op)) throw new Error(`${op.name} declares an undo and has no undo function`)
        expect(typeof op.undo).toBe('function')
      }
      if (reversibility.kind === 'soft_delete') expect(reversibility.graceDays).toBe(30)
      if (reversibility.kind === 'none') {
        expect(reversibility.reason).toMatch(EXEMPTION)
        expect(SITE_DATA.has(op.audit.targetType), `${op.name} is site data and must be reversible`).toBe(false)
      }
    }
  })
})
