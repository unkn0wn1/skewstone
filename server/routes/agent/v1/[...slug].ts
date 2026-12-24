// REST door of the agent gateway: /agent/v1/<operation>. See docs/agent-gateway.md and /agent/v1/openapi.json.
import { defineEventHandler, getRequestURL, setResponseHeader } from 'h3'
import { buildOpenApi } from '../../../services/agent/openapi'
import { agentPrincipal } from '../../../services/agent/principal'
import { agentGatewayEnabled, agentHeaders, checkOrigin, gatewayOff, signIn } from '../../../utils/agent'
import { doorPath, matchRoute, missingOperation, refuseWrongMethod, restFailure, runRest } from '../../../utils/rest-router'
import { useServiceCtx } from '../../../utils/state'

export default defineEventHandler(async (event) => {
  if (!agentGatewayEnabled(event)) return gatewayOff(event)
  agentHeaders(event)
  const path = doorPath('agent', getRequestURL(event).pathname)
  try {
    if (path === '/openapi.json' && event.method === 'GET') {
      setResponseHeader(event, 'content-type', 'application/json; charset=utf-8')
      return buildOpenApi('agent')
    }
    checkOrigin(event)
    const ctx = useServiceCtx(event)
    const agent = signIn(event, ctx)
    const route = matchRoute('agent', event.method, path)
    if (route === 'wrong-method') return refuseWrongMethod(event, 'agent', path)
    if (!route) missingOperation(event, path)
    return await runRest(event, agentPrincipal(agent, 'rest'), ctx, route)
  } catch (error) {
    return restFailure(event, error)
  }
})
