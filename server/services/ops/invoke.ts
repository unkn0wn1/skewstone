// The new path. Legacy invoke() is still the only front door and delegates here.
import { isManageAction, manageDenial } from '../../../shared/agent/rules'
import { contentDenialUnscoped } from '../agent/discovery'
import type { ServiceCtx } from '../context'
import { demoAgentConfigured } from '../demo-agent'
import { demoMode } from '../demo-mode'
import { AppError } from '../errors'
import { requireAgentToken, type Principal } from '../agent/principal'
import { violationGuard } from '../agent/changes'
import { assertCanPublish, recordViolation, takeCall } from '../agent/limits'
import { tokenRules, type SignedInAgent } from '../agent/tokens'
import { authorise } from '../policy/authorise'
import type { DefinedOperation } from './define'
import { parseInput } from './parse'

export type LegacyDoor = {
  allowGui?: boolean
  runGui?: unknown
  action?: string
  surfaces?: readonly string[]
}

type Hooks = {
  legacy: LegacyDoor | undefined
  decorate: (result: unknown, input: unknown) => unknown
  onBlocked: (agent: SignedInAgent, error: unknown) => void
  /** After authorise, before execute. The front door records a legacy snapshot undo here. Never called for a read. */
  aroundExecute?: (input: unknown, run: () => unknown) => unknown
}

const BLOCKED = ['rule_denied', 'forbidden'] as const
const DEMO_AGENT_DOOR_REFUSAL = 'Agent tokens are turned off on the public demo.'

function assertDemoAllowed(op: DefinedOperation<unknown>): void {
  if (!demoMode()) return
  const policy = op.demo ?? 'allow'
  if (policy === 'allow') return
  if (policy === 'when_agent_door') {
    if (!demoAgentConfigured()) throw new AppError('forbidden', DEMO_AGENT_DOOR_REFUSAL)
    return
  }
  throw new AppError('forbidden', policy.deny)
}

function onSurface(door: LegacyDoor, surface: string): boolean {
  return !door.surfaces || door.surfaces.includes(surface)
}

function readOnly(): AppError {
  return new AppError('forbidden', 'This token is read-only. Ask the site owner for a token that can make drafts.')
}

function denyRule(label: string, action: string, name: string, ruleId: string): AppError {
  return new AppError('rule_denied', `Rule "${label}" on this token does not allow "${action}" (${name}). Do not look for another way: tell the person.`, undefined, { ruleId, action })
}

function run(ctx: ServiceCtx, principal: Principal, op: DefinedOperation<unknown>, input: unknown, hooks: Hooks, agent?: SignedInAgent) {
  assertDemoAllowed(op)
  authorise(principal, op, input, ctx)
  // After the right is checked, so a refusal does not look like a used-up publish budget.
  if (agent && op.effect !== 'read' && op.publishBudget) assertCanPublish(ctx, agent.token)
  const go = () => op.execute(ctx, principal, input)
  // The front door's snapshot wrapper must never wrap a read, even if a caller passed one.
  if (op.effect === 'read') return go()
  return hooks.aroundExecute ? hooks.aroundExecute(input, go) : go()
}

/** Count a publish only after the write succeeds. A thrown refusal, including a never-published site, is not a publish. */
function chargePublish(ctx: ServiceCtx, agent: SignedInAgent, op: DefinedOperation<unknown>, out: unknown): unknown {
  if (op.effect === 'read' || !op.publishBudget) return out
  if (out instanceof Promise) {
    return out.then((value) => {
      takeCall(ctx, agent.token, 'publish')
      return value
    })
  }
  takeCall(ctx, agent.token, 'publish')
  return out
}

export function invokeDefined(ctx: ServiceCtx, principal: Principal, op: DefinedOperation<unknown>, raw: unknown, hooks: Hooks): unknown {
  const input = parseInput(op, raw)
  const door = hooks.legacy
  if (!principal.tokenId) {
    if (principal.via !== 'gui' || !door?.allowGui || !door.runGui || (door.surfaces && !onSurface(door, 'gui'))) {
      throw new AppError('internal', principal.via === 'gui' ? `invoke() GUI path does not support "${op.name}".` : 'invoke() requires tokenId until this op supports chat.')
    }
    return run(ctx, principal, op, input, hooks)
  }
  if (door && !onSurface(door, principal.via === 'rest' ? 'rest' : 'mcp')) {
    throw new AppError('not_found', `There is no tool called "${op.name}".`)
  }
  const agent = requireAgentToken(ctx, principal)
  if (op.effect !== 'read' && agent.token.access !== 'draft') throw readOnly()
  try {
    const result = violationGuard(ctx, agent.token, () => {
      takeCall(ctx, agent.token, op.effect === 'read' ? 'read' : 'write')
      if (door?.action && isManageAction(door.action)) {
        const rule = manageDenial(tokenRules(agent.token), door.action)
        if (rule) throw denyRule(rule.label, door.action, op.name, rule.id)
      }
      if (door?.action === 'edit_sections') {
        const rule = contentDenialUnscoped(tokenRules(agent.token), 'edit_sections')
        if (rule) throw denyRule(rule.label, door.action, op.name, rule.id)
      }
      return chargePublish(ctx, agent, op, run(ctx, principal, op, input, hooks, agent))
    })
    if (result instanceof Promise) {
      return result.then(
        (value) => hooks.decorate(value, input),
        (error: unknown) => {
          if (error instanceof AppError && BLOCKED.includes(error.code as (typeof BLOCKED)[number])) recordViolation(ctx, agent.token)
          hooks.onBlocked(agent, error)
          throw error
        },
      )
    }
    return hooks.decorate(result, input)
  } catch (error) {
    hooks.onBlocked(agent, error)
    throw error
  }
}
