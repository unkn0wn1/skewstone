import { demoAgentConfigured, demoAgentOrigin } from '../../../../services/demo-agent'
import { guiPrincipal, invoke } from '../../../../services/agent/operations'
import { agentGatewayEnabled } from '../../../../utils/agent'
import { defineApi, requireActor } from '../../../../utils/api'

export default defineApi((event, ctx) => {
  const listed = invoke(ctx, guiPrincipal(requireActor(event)), 'list_tokens', {}) as {
    tokens: unknown[]
    allPaused: boolean
  }
  return {
    tokens: listed.tokens,
    gatewayEnabled: agentGatewayEnabled(),
    // Where an MCP client connects. On the public demo this is the private (tailnet-only) door, not this page's origin.
    agentOrigin: demoAgentOrigin(),
    privateDoor: demoAgentConfigured(),
    allPaused: listed.allPaused,
  }
})
