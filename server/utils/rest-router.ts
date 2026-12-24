// One matcher and one dispatcher for both REST doors. The door is chosen by the URL prefix, before this runs.
import { randomBytes } from 'node:crypto'
import { getQuery, readBody, setResponseHeader, setResponseStatus, type H3Event } from 'h3'
import type { ServiceCtx } from '../services/context'
import type { Principal } from '../services/agent/principal'
import { structuredError, type StructuredError } from '../services/agent/error-catalog'
import { OPERATION_BY_NAME, invoke } from '../services/agent/operations'
import { acceptedRoutes, openApiPath, type RestDoor, type RestRoute } from '../services/agent/rest-routes'
import { AppError } from '../services/errors'

export type { RestDoor, RestRoute }

export type RouteMatch = { name: string; params: Record<string, string> } | 'wrong-method' | null

const PREFIX: Record<RestDoor, string> = { agent: '/agent/v1', gui: '/api/v1' }

export function doorPath(door: RestDoor, pathname: string): string {
  const prefix = PREFIX[door]
  const stripped = pathname === prefix || pathname.startsWith(`${prefix}/`) ? pathname.slice(prefix.length) : pathname
  const trimmed = stripped.replace(/\/+$/, '')
  return trimmed || '/'
}

interface Compiled {
  route: RestRoute
  re: RegExp
  params: string[]
}

function compile(route: RestRoute): Compiled {
  const params: string[] = []
  const src = route.path.replace(/\{(\w+)\}/g, (_m, name: string) => {
    params.push(name)
    return '([^/]+)'
  })
  return { route, re: new RegExp(`^${src}$`), params }
}

/** More literal text, and fewer parameters, wins. So POST /media/suggest-alt is not suggest_media_alt with id "suggest-alt". */
function specificity(pathTemplate: string): number {
  const params = (pathTemplate.match(/\{/g) ?? []).length
  return pathTemplate.replace(/\{[^}]+\}/g, '').length - params * 1000
}

const compiledByDoor = new Map<RestDoor, Compiled[]>()

function compiledRoutes(door: RestDoor): Compiled[] {
  const cached = compiledByDoor.get(door)
  if (cached) return cached
  const list = acceptedRoutes(door).map(compile)
  compiledByDoor.set(door, list)
  return list
}

function bestMatches(door: RestDoor, path: string): { row: Compiled; found: RegExpExecArray; score: number }[] {
  const hits = compiledRoutes(door).flatMap((row) => {
    const found = row.re.exec(path)
    return found ? [{ row, found, score: specificity(row.route.path) }] : []
  })
  if (hits.length === 0) return []
  const top = Math.max(...hits.map((hit) => hit.score))
  return hits.filter((hit) => hit.score === top)
}

function decodeParam(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    throw new AppError('validation_failed', 'The address contains invalid percent-encoding.')
  }
}

export function allowedMethods(door: RestDoor, path: string): string[] {
  return [...new Set(bestMatches(door, path).map((hit) => hit.row.route.method))].sort()
}

export function matchRoute(door: RestDoor, method: string, path: string): RouteMatch {
  const best = bestMatches(door, path)
  if (best.length === 0) return null
  const hit = best.find((candidate) => candidate.row.route.method === method)
  if (!hit) return 'wrong-method'
  const params = Object.fromEntries(hit.row.params.map((name, index) => [name, decodeParam(hit.found[index + 1]!)]))
  return { name: hit.row.route.name, params }
}

function doorFor(event: H3Event): RestDoor {
  const path = event.path.split('?')[0] ?? ''
  return path.startsWith('/api/') ? 'gui' : 'agent'
}

function specFor(event: H3Event): string {
  return openApiPath(doorFor(event))
}

export function refuseWrongMethod(event: H3Event, door: RestDoor = doorFor(event), path?: string): { error: StructuredError } {
  const pathname = path ?? doorPath(door, event.path.split('?')[0] ?? '')
  const methods = allowedMethods(door, pathname)
  if (methods.length) setResponseHeader(event, 'allow', methods.join(', '))
  setResponseStatus(event, 405)
  return restErrorBody(new AppError('validation_failed', `${event.method} is not how this address is used. Check the method in ${openApiPath(door)}.`))
}

export function missingOperation(event: H3Event, path: string): never {
  throw new AppError('not_found', `There is no operation at ${path}. See ${specFor(event)}.`)
}

export async function runRest(event: H3Event, principal: Principal, ctx: ServiceCtx, match: { name: string; params: Record<string, string> }): Promise<unknown> {
  const op = OPERATION_BY_NAME.get(match.name)
  if (!op) throw new AppError('not_found', `There is no operation at ${match.name}. See ${specFor(event)}.`)
  let input: Record<string, unknown>
  if (op.method === 'GET') input = { ...getQuery(event) }
  else input = await jsonBody(event)
  Object.assign(input, match.params)
  return invoke(ctx, principal, match.name, input)
}

async function jsonBody(event: H3Event): Promise<Record<string, unknown>> {
  const body = await readBody(event).catch(() => {
    throw new AppError('validation_failed', 'The body must be JSON.', [{ path: '(body)', message: 'Not valid JSON.' }])
  })
  if (body !== undefined && (typeof body !== 'object' || body === null || Array.isArray(body))) {
    throw new AppError('validation_failed', 'The body must be a JSON object.', [{ path: '(body)', message: 'Not an object.' }])
  }
  return { ...((body as Record<string, unknown> | undefined) ?? {}) }
}

export function restErrorBody(error: AppError): { error: StructuredError } {
  return { error: structuredError(error) }
}

export function restInternal(event: H3Event, error: unknown): { error: { code: 'internal'; message: string; ref: string } } {
  const ref = randomBytes(4).toString('hex')
  console.error(JSON.stringify({ level: 'error', ref, path: event.path, error: error instanceof Error ? (error.stack ?? error.message) : String(error) }))
  setResponseStatus(event, 500)
  return { error: { code: 'internal', message: `Something went wrong. Reference: ${ref}`, ref } }
}

function errorStatus(event: H3Event, error: AppError) {
  setResponseStatus(event, error.status)
  const retry = (error.extra as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds
  if (retry) setResponseHeader(event, 'retry-after', retry)
}

export function restFailure(event: H3Event, error: unknown): { error: StructuredError } | { error: { code: 'internal'; message: string; ref: string } } {
  if (error instanceof AppError) {
    errorStatus(event, error)
    return restErrorBody(error)
  }
  return restInternal(event, error)
}
