// Unnamed catch-all. A named `[...path]` is registered as `**:path`, which h3's method fallback does not see, so a request onto a file that lacks that method would be the HTML app.
import { defineEventHandler, getRequestURL, setResponseHeader, setResponseStatus } from 'h3'
import { buildOpenApi } from '../../services/agent/openapi'
import { guiPrincipal } from '../../services/agent/principal'
import { requireActor } from '../../utils/api'
import { doorPath, matchRoute, refuseWrongMethod, restFailure, runRest } from '../../utils/rest-router'
import { useServiceCtx } from '../../utils/state'

const MISSING = { error: { code: 'not_found' as const, message: 'There is no such API route.' } }

export default defineEventHandler(async (event) => {
  try {
    const path = doorPath('gui', getRequestURL(event).pathname)
    if (path === '/openapi.json' && event.method === 'GET') {
      requireActor(event)
      setResponseHeader(event, 'content-type', 'application/json; charset=utf-8')
      return buildOpenApi('gui')
    }
    const route = matchRoute('gui', event.method, path)
    if (route === null) {
      setResponseStatus(event, 404)
      return MISSING
    }
    if (route === 'wrong-method') return refuseWrongMethod(event, 'gui', path)
    return await runRest(event, guiPrincipal(requireActor(event)), useServiceCtx(event), route)
  } catch (error) {
    return restFailure(event, error)
  }
})
