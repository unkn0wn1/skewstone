import { z } from 'zod'
import { reason } from '../../agent/schemas'
import { audit } from '../../audit'
import { writeAppConnections } from '../../../repos/agent-settings'
import { defineOperation, type Principal, type ServiceCtx } from '../define'

export const setAppConnectionsInput = z.object({
  enabled: z.boolean().meta({ description: 'true lets AI apps connect to this site. false stops them. Bearer tokens are not affected.' }),
  reason,
}).strict()

export type SetAppConnectionsInput = z.infer<typeof setAppConnectionsInput>

export const setAppConnections = defineOperation<SetAppConnectionsInput>()({
  name: 'set_app_connections',
  effect: 'write',
  demo: 'when_agent_door',
  input: setAppConnectionsInput,
  right: { kind: 'ladder', action: 'settings.manage' },
  reversibility: { kind: 'none', reason: 'A user-level switch. Turn it back on with the same operation. Connections are not deleted.' },
  audit: { action: 'agent.app_connections_changed', targetType: 'agent_settings' },
  execute: (ctx: ServiceCtx, principal: Principal, input: SetAppConnectionsInput) => {
    writeAppConnections(ctx.db, ctx.siteId, input.enabled)
    audit(ctx, principal.actor, input.enabled ? 'agent.app_connections_on' : 'agent.app_connections_off', { type: 'site', id: ctx.siteId }, { reason: input.reason })
    return { enabled: input.enabled }
  },
})
