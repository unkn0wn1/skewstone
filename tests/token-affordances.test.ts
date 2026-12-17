import { describe, expect, it } from 'vitest'
import { tokenAffordances } from '../server/services/policy/affordances'

const admin = { id: 'usr_admin', isOperator: false }
const operator = { id: 'usr_op', isOperator: true }

describe('tokenAffordances', () => {
  it('lets you set your own token to every site you can open', () => {
    expect(tokenAffordances(admin, { ownerUserId: admin.id, ownerIsOperator: false })).toEqual({ followOwner: true })
  })

  it('lets an operator clear the list on another operator\'s token', () => {
    expect(tokenAffordances(operator, { ownerUserId: 'usr_other_op', ownerIsOperator: true })).toEqual({ followOwner: true })
  })

  it('keeps a named list when an operator edits someone who is not an operator', () => {
    expect(tokenAffordances(operator, { ownerUserId: 'usr_editor', ownerIsOperator: false })).toEqual({ followOwner: false })
  })

  it('keeps a named list when a non-operator admin edits an operator\'s token', () => {
    expect(tokenAffordances(admin, { ownerUserId: operator.id, ownerIsOperator: true })).toEqual({ followOwner: false })
  })
})
