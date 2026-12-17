// OpenAPI 3.1 generated from the same route list the REST router accepts.
import { ERROR_CATALOG, OPERATION_BY_NAME, inputJsonSchema, toolDescription, type Operation } from './operations'
import { SERVER_VERSION } from './mcp'
import { acceptedRoutes, type RestDoor } from './rest-routes'

type Schema = { properties?: Record<string, Record<string, unknown>>; required?: string[]; [k: string]: unknown }

const STATUS_DESCRIPTIONS = new Map<number, string>()
for (const e of ERROR_CATALOG) STATUS_DESCRIPTIONS.set(e.http, [STATUS_DESCRIPTIONS.get(e.http), `${e.code}: ${e.meaning} ${e.recovery}`].filter(Boolean).join('\n\n'))

function pathParams(path: string): string[] {
  return [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!)
}

function operationObject(o: Operation, door: RestDoor) {
  const schema = inputJsonSchema(o) as Schema
  const inPath = pathParams(o.path)
  const props = { ...(schema.properties ?? {}) }
  for (const p of inPath) delete props[p]
  const required = (schema.required ?? []).filter((r) => !inPath.includes(r))
  const parameters: unknown[] = inPath.map((name) => ({ name, in: 'path', required: true, description: String(schema.properties?.[name]?.description ?? ''), schema: { type: 'string' } }))
  const base = {
    operationId: o.name,
    summary: o.doc.summary,
    description: toolDescription(o),
    tags: [o.level === 'read' ? 'Read' : o.level === 'draft' ? 'Edit (drafts)' : o.level === 'manage' ? 'Manage the site' : 'Decide'],
    ...(door === 'agent' ? { security: [{ bearer: [] }] } : {}),
    responses: {
      '200': { description: o.doc.returns, content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } } },
      ...Object.fromEntries([...STATUS_DESCRIPTIONS.keys()].map((status) => [String(status), { $ref: `#/components/responses/Error${status}` }])),
    },
    'x-example-input': o.doc.example.input,
  }
  if (o.method === 'GET') {
    for (const [name, def] of Object.entries(props)) parameters.push({ name, in: 'query', required: required.includes(name), description: def.description, schema: def })
    return { ...base, parameters }
  }
  return {
    ...base,
    ...(parameters.length ? { parameters } : {}),
    requestBody: { required: true, content: { 'application/json': { schema: { ...schema, properties: props, required }, example: o.doc.example.input } } },
  }
}

const TAGS = [
  { name: 'Read', description: 'Never changes anything.' },
  { name: 'Edit (drafts)', description: 'Saves a draft inside a change. Never changes the live site.' },
  { name: 'Decide', description: 'Sends, publishes, discards or undoes a change.' },
]

const AGENT_INFO = {
  title: 'Skewstone agent API',
  version: SERVER_VERSION,
  description:
    'Read and change a Skewstone site with a scoped token. Page and site-part edits are drafts until publish_change. A write tool\'s Effect line says DRAFT or LIVE. The token acts as its owner, with exactly the access of its owner; there is no approval step. The same tools are available over MCP. Start with GET /site. Docs: docs/agent-gateway.md.',
}

function errorSchema() {
  return {
    responses: Object.fromEntries([...STATUS_DESCRIPTIONS].map(([status, description]) => [`Error${status}`, { description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }])),
    schemas: {
        Error: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: {
                code: { type: 'string', enum: ERROR_CATALOG.map((e) => e.code), description: 'What went wrong, in a form you can act on. See each response for what to do.' },
                message: { type: 'string', description: 'A sentence saying what happened and often what to do.' },
                fields: { type: 'array', description: 'For validation_failed: each input that was wrong.', items: { type: 'object', properties: { path: { type: 'string' }, message: { type: 'string' } } } },
                retryAfterSeconds: { type: 'integer', description: 'For rate_limited: seconds until the oldest counted call leaves the window, at least 1. The message names the same number.' },
              },
              additionalProperties: true,
            },
          },
        },
      },
  }
}

export function buildOpenApi(door: RestDoor = 'agent'): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const route of acceptedRoutes(door)) {
    const op = OPERATION_BY_NAME.get(route.name)
    if (!op) continue
    ;(paths[route.path] ??= {})[route.method.toLowerCase()] = operationObject(op, door)
  }
  const agent = door === 'agent'
  const errors = errorSchema()
  return {
    openapi: '3.1.0',
    info: agent
      ? AGENT_INFO
      : {
          title: 'Skewstone API',
          version: SERVER_VERSION,
          description: 'Builder session door for the operations a signed-in person may call. API tokens use the /agent door, not this prefix.',
        },
    servers: [{ url: agent ? '/agent/v1' : '/api/v1' }],
    ...(agent ? { security: [{ bearer: [] }] } : {}),
    tags: TAGS,
    paths,
    components: {
      responses: errors.responses,
      ...(agent ? { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', description: 'A token starting sbt_, made by an admin. Sent as "Authorization: Bearer sbt_...".' } } } : {}),
      schemas: errors.schemas,
    },
  }
}
