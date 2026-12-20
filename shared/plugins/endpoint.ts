// A plugin backend is a contract plus an address the site owner sets. The server never calls that address.
import { zodIssues, type FieldIssue } from '../issues'
import { compileObjectSchema } from './schema-subset'
import { coreRangeFor } from './semver'

export const ENDPOINT_MIN_CORE = '0.4.0'
/** Range a backend contract should declare: floor 0.4.0 through the next minor of that line. */
export const ENDPOINT_CORE_RANGE = coreRangeFor(ENDPOINT_MIN_CORE)
/** The core this checkout still is. A range for the floor must not include it. */
export const ENDPOINT_PREVIOUS_CORE = '0.3.1'

const NAME = /^[a-z][a-zA-Z0-9]{0,31}$/
const SITE_PATH = /^\/[A-Za-z0-9._~%+/-]*$/
const MAX_ADDRESS = 200
const MAX_ENDPOINTS = 4
const MAX_PARAMS = 8
const MAX_BODY = 8192
const ENDPOINT_KEYS = ['name', 'method', 'params', 'response', 'example', 'exampleParams']
const PARAM_KEYS = ['name', 'in', 'type', 'required']
const PARAM_TYPES = new Set(['string', 'number', 'boolean'])

export interface PluginEndpointParam {
  name: string
  in: 'query'
  type: 'string' | 'number' | 'boolean'
  required: boolean
}

export interface PluginEndpoint {
  name: string
  method: 'GET'
  params: PluginEndpointParam[]
  response: { type: 'object'; fields: Record<string, unknown> }
  example: unknown
  exampleParams?: Record<string, string | number | boolean>
}

export interface EndpointFieldRef {
  name: string
  key: string
}

type ParsedEndpoint =
  | { kind: 'empty' }
  | { kind: 'path'; path: string }
  | { kind: 'url'; href: string; origin: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** True when the package declares a backend or an address setting. Used before the contract is parsed. */
export function declaresEndpoint(raw: Record<string, unknown>): boolean {
  if (raw.endpoints !== undefined) return true
  if (!isRecord(raw.settings) || !isRecord(raw.settings.fields)) return false
  return Object.values(raw.settings.fields).some((field) => isRecord(field) && field.type === 'endpoint')
}

export function endpointFieldsOf(settings: unknown): EndpointFieldRef[] {
  if (!isRecord(settings) || !isRecord(settings.fields)) return []
  const fields: EndpointFieldRef[] = []
  for (const [key, field] of Object.entries(settings.fields)) {
    if (isRecord(field) && field.type === 'endpoint' && typeof field.endpoint === 'string') fields.push({ name: field.endpoint, key })
  }
  return fields
}

function refusedHost(hostname: string): string | null {
  const host = hostname.toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.')) {
    return 'Use a public https address, or a path on this site.'
  }
  if (host.includes(':') || host.startsWith('[') || host.startsWith('0x') || /^\d+$/.test(host) || /^(?:\d+\.)+\d+$/.test(host)) {
    return 'Use a hostname. An IP address is not allowed.'
  }
  return null
}

function parseHttps(value: string): { ok: true; value: ParsedEndpoint } | { ok: false; message: string } {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return { ok: false, message: 'Use https, or a path on this site.' }
  }
  if (url.protocol !== 'https:') return { ok: false, message: 'An https page cannot call http. Use https, or a path on this site.' }
  if (url.username || url.password) return { ok: false, message: 'An address cannot include a username or password.' }
  if (url.search) return { ok: false, message: 'An address cannot include a query. A key would be published on the page.' }
  if (url.hash) return { ok: false, message: 'An address cannot include a hash.' }
  const host = refusedHost(url.hostname)
  if (host) return { ok: false, message: host }
  const href = url.origin + url.pathname
  if (value !== href) return { ok: false, message: 'Write the full address, including a path that starts with /.' }
  return { ok: true, value: { kind: 'url', href, origin: url.origin } }
}

/** A site path, or an https address written exactly as the page will call it. Empty means unset. */
export function parseEndpointAddress(value: string): { ok: true; value: ParsedEndpoint } | { ok: false; message: string } {
  if (value === '') return { ok: true, value: { kind: 'empty' } }
  if (value.length > MAX_ADDRESS) return { ok: false, message: 'Keep this address under 200 characters.' }
  if (value.includes('*')) return { ok: false, message: 'An address cannot use a wildcard.' }
  if (value.includes('\\') || /\s/.test(value)) return { ok: false, message: 'This address is not a site path or an https address.' }
  if (value.startsWith('/')) {
    if (SITE_PATH.test(value) && !value.includes('//')) return { ok: true, value: { kind: 'path', path: value } }
    return { ok: false, message: 'A site path starts with / and stays on this site.' }
  }
  if (value.startsWith('http:') || value.startsWith('ws:') || value.startsWith('wss:')) {
    return { ok: false, message: 'An https page cannot call http. Use https, or a path on this site.' }
  }
  return parseHttps(value)
}

/** Origins a saved document would add beyond 'self'. The site's own origin is not one of them. */
export function endpointOrigins(settings: unknown, doc: Record<string, unknown>, siteOrigin: string | null): string[] {
  const origins = new Set<string>()
  for (const field of endpointFieldsOf(settings)) {
    const raw = doc[field.key]
    if (typeof raw !== 'string' || raw === '') continue
    const parsed = parseEndpointAddress(raw)
    if (!parsed.ok || parsed.value.kind !== 'url' || parsed.value.origin === siteOrigin) continue
    origins.add(parsed.value.origin)
  }
  return [...origins]
}

/** Attributes and connect-src origins for a published block. A value that does not parse is left off. */
export function endpointPublish(fields: EndpointFieldRef[], settings: Record<string, unknown>, siteOrigin: string | null): { attrs: Record<string, string>; origins: string[] } {
  const attrs: Record<string, string> = {}
  const origins: string[] = []
  for (const field of fields) {
    const raw = settings[field.key]
    if (typeof raw !== 'string' || raw === '') continue
    const parsed = parseEndpointAddress(raw)
    if (!parsed.ok || parsed.value.kind === 'empty') continue
    attrs[`data-endpoint-${field.name}`] = parsed.value.kind === 'path' ? parsed.value.path : parsed.value.href
    if (parsed.value.kind === 'url' && parsed.value.origin !== siteOrigin) origins.push(parsed.value.origin)
  }
  return { attrs, origins }
}

function push(issues: FieldIssue[], path: string, message: string) {
  issues.push({ path, message })
}

function readParams(raw: unknown, path: string, issues: FieldIssue[]): PluginEndpointParam[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > MAX_PARAMS) {
    push(issues, path, 'List at most 8 query parameters.')
    return []
  }
  const params: PluginEndpointParam[] = []
  const seen = new Set<string>()
  raw.forEach((item, index) => {
    const itemPath = `${path}.${index}`
    if (!isRecord(item)) {
      push(issues, itemPath, 'A query parameter needs a name, in, type and required.')
      return
    }
    for (const key of Object.keys(item)) if (!PARAM_KEYS.includes(key)) push(issues, `${itemPath}.${key}`, 'This field is not allowed.')
    if (typeof item.name !== 'string' || !NAME.test(item.name) || seen.has(item.name)) push(issues, `${itemPath}.name`, 'Use a short name, once.')
    else seen.add(item.name)
    if (item.in !== 'query') push(issues, `${itemPath}.in`, 'A parameter is a query field. Write "query".')
    if (typeof item.type !== 'string' || !PARAM_TYPES.has(item.type)) push(issues, `${itemPath}.type`, 'A query parameter is text, a number, or yes or no.')
    if (typeof item.required !== 'boolean') push(issues, `${itemPath}.required`, 'Say whether this parameter is required.')
    if (typeof item.name === 'string' && (item.type === 'string' || item.type === 'number' || item.type === 'boolean') && typeof item.required === 'boolean' && item.in === 'query') {
      params.push({ name: item.name, in: 'query', type: item.type, required: item.required })
    }
  })
  return params
}

function rejectReplyDefaults(fields: unknown, path: string, issues: FieldIssue[]) {
  if (!isRecord(fields)) return
  for (const [key, field] of Object.entries(fields)) {
    if (isRecord(field) && 'default' in field) push(issues, `${path}.fields.${key}.default`, 'A reply field has no default.')
  }
}

function readResponse(raw: unknown, example: unknown, path: string, issues: FieldIssue[]): PluginEndpoint['response'] | null {
  if (!isRecord(raw) || raw.type !== 'object' || !isRecord(raw.fields)) {
    push(issues, path, 'A reply is one object with its fields.')
    return null
  }
  const count = Object.keys(raw.fields).length
  if (count < 1 || count > 16) push(issues, `${path}.fields`, 'A reply has between 1 and 16 fields.')
  rejectReplyDefaults(raw.fields, path, issues)
  const compiled = compileObjectSchema(raw, { path, mode: 'settings', allowEndpoint: false })
  issues.push(...compiled.issues)
  if (compiled.schema && example !== undefined) {
    const parsed = compiled.schema.safeParse(example)
    if (!parsed.success) issues.push(...zodIssues(parsed.error, path.replace(/\.response$/, '.example')))
  }
  if (!compiled.schema) return null
  return { type: 'object', fields: raw.fields }
}

function readExampleParams(raw: unknown, params: PluginEndpointParam[], path: string, issues: FieldIssue[]): PluginEndpoint['exampleParams'] {
  const known = new Map(params.map((param) => [param.name, param]))
  if (raw === undefined) {
    if (params.some((param) => param.required)) push(issues, path, 'Give an example for each required query parameter.')
    return undefined
  }
  if (!isRecord(raw)) {
    push(issues, path, 'Example query values are an object.')
    return undefined
  }
  const values: Record<string, string | number | boolean> = {}
  for (const [key, value] of Object.entries(raw)) {
    const param = known.get(key)
    if (!param) push(issues, `${path}.${key}`, 'This query parameter is not declared.')
    else if (typeof value !== param.type) push(issues, `${path}.${key}`, 'This example does not match the parameter type.')
    else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') values[key] = value
  }
  for (const param of params) if (param.required && !Object.prototype.hasOwnProperty.call(raw, param.name)) push(issues, `${path}.${param.name}`, 'Give an example for this query parameter.')
  return values
}

function readOneEndpoint(raw: unknown, path: string, issues: FieldIssue[]): PluginEndpoint | null {
  if (!isRecord(raw)) {
    push(issues, path, 'A backend needs a name, method, params, response and example.')
    return null
  }
  for (const key of Object.keys(raw)) if (!ENDPOINT_KEYS.includes(key)) push(issues, `${path}.${key}`, 'This field is not allowed.')
  if (typeof raw.name !== 'string' || !NAME.test(raw.name)) push(issues, `${path}.name`, 'Use a short name, like "total".')
  if (raw.method !== 'GET') push(issues, `${path}.method`, 'A backend is read with GET. There is no request body.')
  const params = readParams(raw.params, `${path}.params`, issues)
  if (raw.example === undefined) push(issues, `${path}.example`, 'Add an example reply.')
  const response = readResponse(raw.response, raw.example, `${path}.response`, issues)
  const exampleParams = readExampleParams(raw.exampleParams, params, `${path}.exampleParams`, issues)
  if (typeof raw.name !== 'string' || raw.method !== 'GET' || !response) return null
  return { name: raw.name, method: 'GET', params, response, example: raw.example, ...(exampleParams ? { exampleParams } : {}) }
}

function linkEndpoints(endpoints: PluginEndpoint[], settings: unknown, issues: FieldIssue[]) {
  const fields = endpointFieldsOf(settings)
  const byName = new Map<string, string>()
  for (const field of fields) {
    if (byName.has(field.name)) push(issues, `settings.fields.${field.key}.endpoint`, 'Each backend is named by one setting.')
    else byName.set(field.name, field.key)
  }
  const seen = new Set<string>()
  for (const endpoint of endpoints) {
    if (seen.has(endpoint.name)) push(issues, 'endpoints', 'Two backends use the same name.')
    seen.add(endpoint.name)
    if (!byName.has(endpoint.name)) push(issues, 'endpoints', 'Add an endpoint setting for this backend.')
  }
  for (const [name, key] of byName) {
    if (!seen.has(name)) push(issues, `settings.fields.${key}.endpoint`, 'This setting names a backend that is not declared.')
  }
}

/** Parse `endpoints` and check each one has exactly one endpoint setting. Pushes issues. Returns the valid list. */
export function readEndpointContract(raw: Record<string, unknown>, permissions: readonly string[], issues: FieldIssue[]): PluginEndpoint[] {
  const declared = raw.endpoints !== undefined || endpointFieldsOf(raw.settings).length > 0
  if (!declared) return []
  if (!permissions.includes('settings') && raw.settings === undefined) push(issues, 'permissions', 'Add the settings permission to use settings.')
  if (raw.endpoints !== undefined && !Array.isArray(raw.endpoints)) {
    push(issues, 'endpoints', 'List the backends this plugin calls.')
    return []
  }
  const list = Array.isArray(raw.endpoints) ? raw.endpoints : []
  if (list.length > MAX_ENDPOINTS) push(issues, 'endpoints', 'A plugin declares at most 4 backends.')
  const endpoints: PluginEndpoint[] = []
  list.slice(0, MAX_ENDPOINTS).forEach((item, index) => {
    const parsed = readOneEndpoint(item, `endpoints.${index}`, issues)
    if (parsed) endpoints.push(parsed)
  })
  linkEndpoints(endpoints, raw.settings, issues)
  return endpoints
}

/** Check a reply the caller already fetched. This does not fetch. */
export function checkEndpointReply(endpoint: PluginEndpoint, body: unknown): { ok: true } | { ok: false; issues: FieldIssue[] } {
  let text: string
  try {
    text = JSON.stringify(body)
  } catch {
    return { ok: false, issues: [{ path: 'body', message: 'The reply could not be read.' }] }
  }
  if (text === undefined || text.length > MAX_BODY) return { ok: false, issues: [{ path: 'body', message: 'The reply is too large.' }] }
  const compiled = compileObjectSchema(endpoint.response, { path: 'response', mode: 'settings', allowEndpoint: false })
  if (!compiled.schema) return { ok: false, issues: [{ path: 'body', message: 'This contract has no response schema.' }] }
  const parsed = compiled.schema.safeParse(body)
  if (!parsed.success) return { ok: false, issues: zodIssues(parsed.error, 'body') }
  return { ok: true }
}

export interface EndpointRequest {
  url: string
  sameOrigin: boolean
}

/** The GET the admin browser runs. A site path uses the site's public host, never the builder's. */
export function endpointRequestUrl(address: string, endpoint: PluginEndpoint, primaryDomain: string | null): { ok: true; value: EndpointRequest } | { ok: false; message: string } {
  const parsed = parseEndpointAddress(address.trim())
  if (!parsed.ok) return parsed
  if (parsed.value.kind === 'empty') return { ok: false, message: 'Enter an address first.' }
  let base: string
  let sameOrigin = false
  if (parsed.value.kind === 'path') {
    const host = primaryDomain?.trim()
    if (!host) return { ok: false, message: 'This site has no public address yet, so this cannot call a path on it.' }
    base = `https://${host}${parsed.value.path}`
    sameOrigin = true
  } else {
    base = parsed.value.href
    sameOrigin = primaryDomain ? parsed.value.origin === `https://${primaryDomain.trim()}` : false
  }
  const url = new URL(base)
  for (const param of endpoint.params) {
    const value = endpoint.exampleParams?.[param.name]
    if (value === undefined) {
      if (param.required) return { ok: false, message: 'This contract has no example for a required query parameter.' }
      continue
    }
    url.searchParams.set(param.name, String(value))
  }
  return { ok: true, value: { url: url.toString(), sameOrigin } }
}
