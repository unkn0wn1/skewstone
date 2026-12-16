// Which operations each REST door accepts. Derived from the operation table, not from HTTP.
import { OPERATION_BY_NAME, OPERATIONS, onSurface } from './operations'
import { definedOperations } from '../ops/registry'

export type RestDoor = 'agent' | 'gui'

/** `path` is the table path, with `{param}` segments and no door prefix. */
export interface RestRoute {
  name: string
  method: 'GET' | 'POST'
  path: string
}

function guiRoute(name: string): RestRoute | undefined {
  const legacy = OPERATION_BY_NAME.get(name)
  if (!legacy || !onSurface(legacy, 'gui') || !legacy.allowGui || !legacy.runGui) return undefined
  return { name, method: legacy.method, path: legacy.path }
}

export function acceptedRoutes(door: RestDoor): readonly RestRoute[] {
  if (door === 'agent') return OPERATIONS.filter((op) => onSurface(op, 'rest')).map((op) => ({ name: op.name, method: op.method, path: op.path }))
  return definedOperations.flatMap((op) => {
    const route = guiRoute(op.name)
    return route ? [route] : []
  })
}

export function openApiPath(door: RestDoor): string {
  return door === 'agent' ? '/agent/v1/openapi.json' : '/api/v1/openapi.json'
}
