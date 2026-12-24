import type { IncomingMessage, ServerResponse } from 'node:http'
import { createEvent } from 'h3'
import { describe, expect, it } from 'vitest'
import { OPERATIONS } from '../../server/services/agent/operations'
import { buildOpenApi } from '../../server/services/agent/openapi'
import { acceptedRoutes, openApiPath, type RestDoor } from '../../server/services/agent/rest-routes'
import { AppError } from '../../server/services/errors'
import { allowedMethods, doorPath, matchRoute, refuseWrongMethod } from '../../server/utils/rest-router'

function concrete(path: string): string {
  return path.replace(/\{(\w+)\}/g, (_m, name: string) => `${name}_abc`)
}

function advertised(door: RestDoor): { method: string; path: string; name: string }[] {
  const spec = buildOpenApi(door) as { paths: Record<string, Record<string, { operationId: string }>> }
  return Object.entries(spec.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, op]) => ({ method: method.toUpperCase(), path, name: op.operationId })))
}

describe('generated router', () => {
  it('strips the door prefix the mounts pass in', () => {
    expect(doorPath('agent', '/agent/v1')).toBe('/')
    expect(doorPath('agent', '/agent/v1/site')).toBe('/site')
    expect(doorPath('agent', '/agent/v1/site/')).toBe('/site')
    expect(doorPath('gui', '/api/v1/gui/pages/ops')).toBe('/gui/pages/ops')
  })

  it('serves registry ops the legacy table can run for a session, and keeps token-only and gui-only apart', () => {
    const gui = acceptedRoutes('gui').map((route) => route.name)
    const agent = acceptedRoutes('agent').map((route) => route.name)
    expect(gui).toContain('list_page_ops')
    expect(gui).toContain('apply_page_ops')
    expect(gui).toContain('delete_media')
    expect(gui).not.toContain('import_media')
    expect(gui).toContain('undo_page_op')
    expect(gui).not.toContain('get_site')
    expect(agent).toContain('import_media')
    expect(agent).toContain('get_site')
    expect(agent).not.toContain('list_page_ops')
    expect(agent).not.toContain('apply_page_ops')
    expect(agent).toEqual(OPERATIONS.map((op) => op.name))
  })

  it('advertises exactly the routes each door accepts', () => {
    for (const door of ['agent', 'gui'] as const) {
      const routes = acceptedRoutes(door)
      const spec = advertised(door)
      expect(spec.map((row) => `${row.method} ${row.path} ${row.name}`).sort()).toEqual(routes.map((route) => `${route.method} ${route.path} ${route.name}`).sort())
      for (const row of spec) {
        const found = matchRoute(door, row.method, concrete(row.path))
        expect(found, `${door} ${row.method} ${row.path}`).toMatchObject({ name: row.name })
      }
      const document = buildOpenApi(door) as { servers?: { url: string }[] }
      expect(document.servers).toEqual([{ url: openApiPath(door).replace(/\/openapi\.json$/, '') }])
    }
  })

  it('refuses the other method, the other door, and a path that is not a route', () => {
    expect(matchRoute('agent', 'POST', '/site')).toBe('wrong-method')
    expect(matchRoute('agent', 'GET', '/media/imports')).toBe('wrong-method')
    expect(matchRoute('gui', 'GET', '/media/med_1/alt')).toBe('wrong-method')
    expect(matchRoute('agent', 'GET', '/gui/pages/ops')).toBeNull()
    expect(matchRoute('agent', 'POST', '/gui/pages/ops')).toBeNull()
    expect(matchRoute('gui', 'GET', '/site')).toBeNull()
    expect(matchRoute('gui', 'POST', '/media/imports')).toBeNull()
    expect(matchRoute('agent', 'GET', '/nothing')).toBeNull()
  })

  it('lets the static suggest-alt path beat the parameter path on both doors', () => {
    expect(matchRoute('agent', 'POST', '/media/suggest-alt')).toMatchObject({ name: 'suggest_media_alt_batch' })
    expect(matchRoute('gui', 'POST', '/media/suggest-alt')).toMatchObject({ name: 'suggest_media_alt_batch' })
    expect(matchRoute('agent', 'POST', '/media/med_1/suggest-alt')).toMatchObject({ name: 'suggest_media_alt', params: { media_id: 'med_1' } })
    expect(matchRoute('agent', 'POST', '/media/med%2F1/alt')).toMatchObject({ name: 'set_alt_text', params: { media_id: 'med/1' } })
  })

  it('returns 400 validation_failed for malformed percent-encoding instead of leaking URIError', () => {
    try {
      matchRoute('agent', 'POST', '/media/%E0%A4%A/alt')
      expect.unreachable('expected AppError')
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect((error as AppError).code).toBe('validation_failed')
      expect((error as AppError).status).toBe(400)
      expect((error as AppError).message).toContain('invalid percent-encoding')
    }
  })

  it('returns 405 with the exact sorted Allow header for wrong methods', () => {
    function callWrongMethod(method: string, url: string) {
      const headers: Record<string, string> = {}
      const res = {
        statusCode: 200,
        setHeader(name: string, value: string | number | readonly string[]) {
          headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value)
        },
        getHeader(name: string) {
          return headers[name.toLowerCase()]
        },
      } as unknown as ServerResponse
      const event = createEvent({ headers: {}, url, method, socket: {} } as unknown as IncomingMessage, res)
      const body = refuseWrongMethod(event)
      return { status: res.statusCode, allow: headers.allow, body }
    }

    const postOnly = callWrongMethod('GET', '/api/v1/manage/media/delete')
    expect(postOnly.status).toBe(405)
    expect(postOnly.allow).toBe('POST')
    expect(postOnly.body.error.code).toBe('validation_failed')

    const getOnly = callWrongMethod('POST', '/agent/v1/site')
    expect(getOnly.status).toBe(405)
    expect(getOnly.allow).toBe('GET')
    expect(getOnly.body.error.code).toBe('validation_failed')

    const both = callWrongMethod('DELETE', '/api/v1/gui/pages/ops')
    expect(both.status).toBe(405)
    expect(both.allow).toBe('GET, POST')
    expect(allowedMethods('gui', '/gui/pages/ops')).toEqual(['GET', 'POST'])
  })

  it('keeps bearer security on the agent document only', () => {
    const agent = buildOpenApi('agent') as { security?: unknown; paths: Record<string, Record<string, { security?: unknown }>>; components: { securitySchemes?: unknown } }
    const gui = buildOpenApi('gui') as typeof agent
    expect(agent.security).toEqual([{ bearer: [] }])
    expect(agent.components.securitySchemes).toBeDefined()
    expect(gui.security).toBeUndefined()
    expect(gui.components.securitySchemes).toBeUndefined()
    expect(gui.paths['/gui/pages/ops']?.get?.security).toBeUndefined()
    expect(agent.paths['/site']?.get?.security).toEqual([{ bearer: [] }])
    const agentIds = advertised('agent').map((row) => row.name).sort()
    expect(agentIds).toEqual(OPERATIONS.map((op) => op.name).sort())
    expect(agentIds).not.toContain('list_page_ops')
  })
})
