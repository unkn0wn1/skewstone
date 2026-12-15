import { describe, expect, it } from 'vitest'
import { holds, holdsAny } from '../shared/capabilities'
import { ACTION_NAMES, can, ROLES_WITH_NONE, type Action } from '../shared/roles'
import { agentPrincipal, chatPrincipal, guiPrincipal, type Principal } from '../server/services/agent/principal'
import type { SignedInAgent } from '../server/services/agent/tokens'
import { capabilities } from '../server/services/policy/capabilities'

describe('capabilities', () => {
  it('equals the actions can() allows, for every role and operator flag', () => {
    for (const role of ROLES_WITH_NONE) {
      for (const isOperator of [true, false]) {
        const actor = { id: 'user_1', role, isOperator }
        const expected = ACTION_NAMES.filter((action) => can(actor, action))
        expect(capabilities(guiPrincipal(actor)), `${role} operator=${isOperator}`).toEqual(expected)
      }
    }
  })

  it('is the same list for a gui, chat or agent principal, whatever via and tokenId are', () => {
    for (const role of ROLES_WITH_NONE) {
      for (const isOperator of [true, false]) {
        const actor = { id: 'user_1', role, isOperator }
        const expected = ACTION_NAMES.filter((action) => can(actor, action))
        const gui = capabilities(guiPrincipal(actor))
        const chat = capabilities(chatPrincipal(actor, 'sess_a'))
        const otherChat = capabilities(chatPrincipal(actor, 'sess_b'))
        const mcp = capabilities(agentPrincipal({ actor, token: { id: 'tok_a' } } as SignedInAgent, 'mcp'))
        const rest = capabilities(agentPrincipal({ actor, token: { id: 'tok_b' } } as SignedInAgent, 'rest'))
        const shaped: Principal = { actor, via: 'mcp', tokenId: 'tok_other', sessionId: 'sess_other' }
        expect(gui, role).toEqual(expected)
        expect(chat).toEqual(gui)
        expect(otherChat).toEqual(gui)
        expect(mcp).toEqual(gui)
        expect(rest).toEqual(gui)
        expect(capabilities(shaped)).toEqual(gui)
      }
    }
  })

  it('gives an operator with no site role every action, and a person with no role nothing', () => {
    expect(capabilities(guiPrincipal({ id: 'op', role: 'none', isOperator: true }))).toEqual([...ACTION_NAMES])
    expect(capabilities(guiPrincipal({ id: 'none', role: 'none', isOperator: false }))).toEqual([])
  })

  it('holds and holdsAny read the list', () => {
    const caps = ['page.edit', 'sitePart.edit'] as const satisfies readonly Action[]
    expect(holds(caps, 'page.edit')).toBe(true)
    expect(holds(caps, 'users.manage')).toBe(false)
    expect(holds([], 'page.edit')).toBe(false)
    expect(holdsAny(caps, ['users.manage', 'sitePart.edit'])).toBe(true)
    expect(holdsAny(caps, ['users.manage', 'audit.read'])).toBe(false)
    expect(holdsAny(caps, [])).toBe(false)
  })
})
