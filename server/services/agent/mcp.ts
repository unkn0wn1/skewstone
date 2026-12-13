// A small MCP server (streamable HTTP, stateless, JSON responses only) over the operation table.
// Spec: modelcontextprotocol.io, revision 2025-06-18. Handles initialize, ping, tools, resources and prompts.
// The HTTP route does authentication; this file turns one JSON-RPC message into one reply.
import type { ServiceCtx } from '../context'
import { AppError } from '../errors'
import { getSite } from './gateway'
import { strippedSoul } from '../soul'
import { PROMPTS, RESOURCES, SERVER_INSTRUCTIONS, SERVER_NAME, SERVER_TITLE } from './mcp-docs'
import { structuredError } from './error-catalog'
import { canCallOperation, toolGroupOf } from './discovery'
import { OPERATIONS, agentPrincipal, invoke, inputJsonSchema, onSurface, operationAnnotations, toolDescription, type Operation } from './operations'
import type { SignedInAgent } from './tokens'
import { CORE_MCP_TOOL_NAMES, TOOL_GROUPS, type ToolGroup, type ToolListSelection } from '../../../shared/agent/toolsets'

export const MCP_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const
export const SERVER_VERSION = '1.0.0'

type Id = string | number | null
export interface RpcRequest {
  jsonrpc: '2.0'
  id?: Id
  method: string
  params?: Record<string, unknown>
}
export type RpcReply = { jsonrpc: '2.0'; id: Id; result: unknown } | { jsonrpc: '2.0'; id: Id; error: { code: number; message: string; data?: unknown } }

const ok = (id: Id, result: unknown): RpcReply => ({ jsonrpc: '2.0', id, result })
const fail = (id: Id, code: number, message: string, data?: unknown): RpcReply => ({ jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } })

/** The group a tool belongs to (shared/agent/toolsets.ts). Site-management tools by their rule action; the rest are content. */
export function toolGroup(o: Operation): ToolGroup {
  return toolGroupOf(o)
}

function toolEntry(o: Operation) {
  return { name: o.name, title: o.doc.summary, description: toolDescription(o), inputSchema: inputJsonSchema(o), annotations: operationAnnotations(o) }
}

/** MCP-only helpers, listed whenever some groups are not shown. They are not REST operations. */
export const META_TOOLS = ['load_tools', 'call_tool'] as const

/** One task's schemas. Eight covers a takedown or a new page. A whole group does not fit. */
export const LOAD_TOOLS_MAX_NAMES = 8

function metaTools() {
  return [
    {
      name: 'load_tools',
      title: 'Load full schemas for the few tools this task will call.',
      description: `Returns the full description and input schema of the tools you name (at most ${LOAD_TOOLS_MAX_NAMES}), so you can call them with call_tool. Use list_ops for names and describe_op for one tool. Name only the tools this task will call, not a group. This does not register tools: the server does not send tools/list_changed. A connection that wants schemas in tools/list names groups in the address (?tools=site_admin). Loading changes nothing on the site and is not a permission.`,
      inputSchema: { type: 'object', properties: { names: { type: 'array', items: { type: 'string', maxLength: 64 }, minItems: 1, maxItems: LOAD_TOOLS_MAX_NAMES, description: `Tool names from list_ops. At most ${LOAD_TOOLS_MAX_NAMES}, the ones this task will call.`, examples: [['get_page', 'edit_text']] } }, required: ['names'], additionalProperties: false },
      annotations: { title: 'Load tool schemas', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    {
      name: 'call_tool',
      title: 'Call any gateway tool by name, including ones describe_op or load_tools described.',
      description: 'Runs one tool by name with its arguments, exactly as if you had called it directly: same access check, deny rules, rate limits and audit. Use it for tools that describe_op or load_tools described but your client does not list. Returns that tool\'s reply.',
      inputSchema: { type: 'object', properties: { name: { type: 'string', maxLength: 64, description: 'The tool name, like "update_settings".', examples: ['update_settings'] }, arguments: { type: 'object', description: 'The tool input, as its schema in load_tools or describe_op says.', examples: [{ patch: { name: 'Riverside Community Pantry' }, reason: 'The owner asked to rename the site.' }] } }, required: ['name'], additionalProperties: false },
      annotations: { title: 'Call a tool by name', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
  ]
}

/** Same gate as list_ops / load_tools: one predicate, not a copy. */
function callableOnMcp(agent: SignedInAgent | undefined, o: Operation): boolean {
  if (!onSurface(o, 'mcp')) return false
  return !agent || canCallOperation(agent, o)
}

function coreToolList(agent?: SignedInAgent) {
  const listed = CORE_MCP_TOOL_NAMES.map((name) => OPERATIONS.find((o) => o.name === name && callableOnMcp(agent, o))).filter((o): o is Operation => !!o).map(toolEntry)
  return [...listed, ...metaTools()]
}

function groupsToolList(groups: readonly ToolGroup[], agent?: SignedInAgent) {
  const shown = new Set(groups)
  const listed = OPERATIONS.filter((o) => shown.has(toolGroup(o))).filter((o) => callableOnMcp(agent, o)).map(toolEntry)
  const hidden = TOOL_GROUPS.filter((g) => !shown.has(g))
  return hidden.length ? [...listed, ...metaTools()] : listed
}

/** tools/list for the chosen selection. Core is the default; with every group shown there are no helper tools. When `agent` is set, filter with canCallOperation (same as list_ops / load_tools). */
export function toolList(selection: ToolListSelection | readonly ToolGroup[] = { mode: 'core', groups: [], unknown: [] }, agent?: SignedInAgent) {
  if (!selection || typeof selection !== 'object' || !('mode' in selection)) return groupsToolList(selection as readonly ToolGroup[], agent)
  if (selection.mode === 'core') return coreToolList(agent)
  return groupsToolList(selection.groups, agent)
}

/** The reply of load_tools: schemas for the named tools this task will call. A group does not fit. */
export function loadTools(input: unknown, agent?: SignedInAgent) {
  const body = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  if ('groups' in body) {
    throw new AppError('validation_failed', 'load_tools takes names, not groups. Use list_ops, then the few tools this task will call.', [{ path: 'names', message: 'Pass names.' }])
  }
  const raw = body.names
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > LOAD_TOOLS_MAX_NAMES || raw.some((n) => typeof n !== 'string' || n.length < 1 || n.length > 64)) {
    throw new AppError('validation_failed', `names must be 1 to ${LOAD_TOOLS_MAX_NAMES} tool names from list_ops.`, [{ path: 'names', message: 'Use list_ops, then the few tools this task will call.' }])
  }
  const names = raw as string[]
  if (new Set(names).size !== names.length) {
    throw new AppError('validation_failed', 'Each tool name once.', [{ path: 'names', message: 'Repeated name.' }])
  }
  const tools: ReturnType<typeof toolEntry>[] = []
  const skipped: { name: string; why_not: string }[] = []
  for (const name of names) {
    if ((META_TOOLS as readonly string[]).includes(name)) {
      throw new AppError('validation_failed', 'load_tools loads gateway tools, not load_tools or call_tool.', [{ path: 'names', message: 'Not a gateway tool.' }])
    }
    const o = OPERATIONS.find((op) => op.name === name)
    if (!o || !onSurface(o, 'mcp')) throw new AppError('not_found', `There is no tool called "${name}". Use list_ops for names this token may call.`)
    if (agent && !canCallOperation(agent, o)) {
      skipped.push({ name, why_not: 'Your owner\'s role, this token\'s access, or an unscoped deny rule closes this tool. Use list_ops for what you may call.' })
      continue
    }
    tools.push(toolEntry(o))
  }
  return {
    tools,
    ...(skipped.length ? { skipped } : {}),
    next_steps: 'Call these with call_tool { name, arguments }, or by name if your client listed them. Each still checks your owner\'s access and deny rules.',
  }
}

/** What a failed tool call looks like to the model: the code, the message, and what to do about it. */
export function errorText(error: AppError): string {
  const body = structuredError(error)
  const lines = [`ERROR ${body.code}: ${body.message}`]
  if (body.recovery) lines.push(`What to do: ${body.recovery}`)
  const { code: _c, message: _m, recovery: _r, next: _n, ...rest } = body
  if (Object.keys(rest).length) lines.push(`Details: ${JSON.stringify(rest)}`)
  return lines.join('\n')
}

function toolError(error: AppError) {
  const body = structuredError(error)
  return { content: [{ type: 'text', text: errorText(error) }], structuredContent: { error: body }, isError: true as const }
}

function toolBody(result: unknown) {
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], structuredContent: result, isError: false as const }
}

function toolResult(ctx: ServiceCtx, agent: SignedInAgent, params: Record<string, unknown>) {
  let name = typeof params.name === 'string' ? params.name : ''
  let args: unknown = params.arguments ?? {}
  try {
    if (name === 'load_tools') return toolBody(loadTools(args, agent))
    if (name === 'call_tool') {
      const inner = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
      name = typeof inner.name === 'string' ? inner.name : ''
      if ((META_TOOLS as readonly string[]).includes(name)) throw new AppError('validation_failed', 'call_tool runs gateway tools, not load_tools or call_tool.', [{ path: 'name', message: 'Not a gateway tool.' }])
      args = inner.arguments ?? {}
    }
    const result = invoke(ctx, agentPrincipal(agent, 'mcp'), name, args)
    if (result instanceof Promise) {
      return result.then(toolBody, (error: unknown) => {
        if (error instanceof AppError) return toolError(error)
        throw error
      })
    }
    return toolBody(result)
  } catch (error) {
    if (error instanceof AppError) return toolError(error)
    throw error
  }
}

/** Handle one JSON-RPC message. Returns null for notifications (the HTTP layer answers 202). */
export function handleRpc(ctx: ServiceCtx, agent: SignedInAgent, msg: RpcRequest, opts: { selection?: ToolListSelection; groups?: readonly ToolGroup[] } = {}): RpcReply | Promise<RpcReply> | null {
  const id = msg.id ?? null
  const isNotification = msg.id === undefined
  const params = msg.params ?? {}
  if (isNotification) return null
  switch (msg.method) {
    case 'initialize': {
      const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
      const version = (MCP_VERSIONS as readonly string[]).includes(asked) ? asked : MCP_VERSIONS[0]
      return ok(id, {
        protocolVersion: version,
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false, subscribe: false }, prompts: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, title: SERVER_TITLE, version: SERVER_VERSION },
        instructions: SERVER_INSTRUCTIONS,
      })
    }
    case 'ping':
      return ok(id, {})
    case 'tools/list': {
      const selection = opts.selection ?? (opts.groups ? { mode: 'groups' as const, groups: [...opts.groups], unknown: [] } : { mode: 'core' as const, groups: [], unknown: [] })
      return ok(id, { tools: toolList(selection, agent) })
    }
    case 'tools/call': {
      const produced = toolResult(ctx, agent, params)
      if (produced instanceof Promise) return produced.then((value) => ok(id, value))
      return ok(id, produced)
    }
    case 'resources/list':
      return ok(id, { resources: [{ uri: 'sitebuilder://you', name: 'you', title: 'Your permissions right now', description: 'Live: what this token may do, its rules and rate limits. The same as get_site.', mimeType: 'application/json' }, { uri: 'sitebuilder://soul', name: 'soul', title: 'Site personality', description: 'The site tone of voice, with comments removed. Read-only. An owner who may manage settings changes it with update_soul (site_admin group). It does not change what this token may do.', mimeType: 'text/markdown' }, ...RESOURCES.map(({ uri, name, title, description, mimeType }) => ({ uri, name, title, description, mimeType }))] })
    case 'resources/templates/list':
      return ok(id, { resourceTemplates: [] })
    case 'resources/read': {
      const uri = typeof params.uri === 'string' ? params.uri : ''
      if (uri === 'sitebuilder://you') return ok(id, { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(getSite(ctx, agent), null, 2) }] })
      if (uri === 'sitebuilder://soul') return ok(id, { contents: [{ uri, mimeType: 'text/markdown', text: strippedSoul(ctx) }] })
      const res = RESOURCES.find((r) => r.uri === uri)
      if (!res) return fail(id, -32002, `No resource ${uri}. Use resources/list.`, { uri })
      return ok(id, { contents: [{ uri, mimeType: res.mimeType, text: res.text() }] })
    }
    case 'prompts/list':
      return ok(id, { prompts: PROMPTS.map(({ name, title, description, arguments: args }) => ({ name, title, description, arguments: args })) })
    case 'prompts/get': {
      const prompt = PROMPTS.find((p) => p.name === params.name)
      if (!prompt) return fail(id, -32602, `No prompt ${String(params.name)}. Use prompts/list.`)
      const args = Object.fromEntries(Object.entries((params.arguments ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(v)]))
      const missing = prompt.arguments.filter((a) => a.required && !args[a.name]).map((a) => a.name)
      if (missing.length) return fail(id, -32602, `Missing arguments: ${missing.join(', ')}.`)
      return ok(id, { description: prompt.description, messages: [{ role: 'user', content: { type: 'text', text: prompt.render(args) } }] })
    }
    case 'logging/setLevel':
      return ok(id, {})
    default:
      return fail(id, -32601, `Method not found: ${msg.method}`)
  }
}

/** Parse a POST body (one message or a batch) into messages. Returns an error reply if it is not JSON-RPC. */
export function parseRpc(body: unknown): { messages: RpcRequest[]; batch: boolean } | { error: RpcReply } {
  const list = Array.isArray(body) ? body : [body]
  if (!list.length) return { error: fail(null, -32600, 'Empty batch.') }
  const messages: RpcRequest[] = []
  for (const m of list) {
    if (!m || typeof m !== 'object' || (m as RpcRequest).jsonrpc !== '2.0' || typeof (m as RpcRequest).method !== 'string') {
      // A reply or response message from the client: nothing to do, accepted silently.
      if (m && typeof m === 'object' && ('result' in m || 'error' in m)) continue
      return { error: fail(null, -32600, 'Not a JSON-RPC 2.0 request.') }
    }
    messages.push(m as RpcRequest)
  }
  return { messages, batch: Array.isArray(body) }
}
