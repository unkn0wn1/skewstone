// Native Google Gemini API adapter implementing Skewstone's ModelProvider interface.
// Uses x-goog-api-key header exclusively (never ?key= query params), pins baseUrl to
// https://generativelanguage.googleapis.com/(v1|v1beta), preserves functionCall.id & thoughtSignature,
// filters thoughts, sanitizes tool schemas, and translates vision data URLs to inlineData.
import { fetchSafely, type Resolver } from './net-guard'
import {
  PROVIDER_BASE_URLS,
  ProviderError,
  type ChatContentPart,
  type ChatMessage,
  type ChatRequest,
  type ChatResult,
  type ChatTool,
  type ModelProvider,
  type ToolCall,
} from './ai-provider'

const DEFAULT_MAX_OUTPUT_TOKENS = 32_768
const DATA_URL_RE = /^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/
const BLOCKED_FINISH_REASONS = new Set(['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'])
const ALLOWED_GEMINI_HOST = 'generativelanguage.googleapis.com'
const ALLOWED_GEMINI_PATHS = new Set(['/v1beta', '/v1'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function scrubSecret(message: string, secret: string): string {
  if (!secret) return message
  return message.split(secret).join('[redacted]')
}

/**
 * Pin Gemini API baseUrl strictly to https://generativelanguage.googleapis.com/(v1beta|v1)
 * with default HTTPS port (443), no userinfo, no query, and no hash. Prevents SSRF and key exfiltration.
 */
export function validateGeminiBaseUrl(raw?: string | null): string {
  const input = (raw ?? PROVIDER_BASE_URLS.gemini).trim()
  if (!input) return PROVIDER_BASE_URLS.gemini
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new ProviderError('Invalid Gemini base URL.')
  }
  const normPath = url.pathname.replace(/\/+$/, '')
  if (
    url.protocol !== 'https:'
    || url.username !== ''
    || url.password !== ''
    || url.port !== ''
    || url.hostname.toLowerCase() !== ALLOWED_GEMINI_HOST
    || url.search !== ''
    || url.hash !== ''
    || !ALLOWED_GEMINI_PATHS.has(normPath)
  ) {
    throw new ProviderError('Gemini base URL must be https://generativelanguage.googleapis.com/v1beta or /v1.')
  }
  return `https://${ALLOWED_GEMINI_HOST}${normPath}`
}

/** Reject path traversal, query injection, whitespace and control characters in a model id. */
export function validateGeminiModelId(model: string): string {
  if (
    !model
    || model !== model.trim()
    || model.includes('..')
    || model.includes('/')
    || model.includes('?')
    || model.includes('#')
    || /\s/.test(model)
    || /[\u0000-\u001F\u007F]/.test(model)
  ) {
    throw new ProviderError('Invalid Gemini model id.')
  }
  return model
}

/** Choose the appropriate thinkingConfig for a Gemini model id. */
export function geminiThinkingConfig(model: string): { thinkingBudget: number } | { thinkingLevel: 'low' } {
  if (/^gemini-2\.5-flash-lite(?:-|$)/i.test(model)) {
    return { thinkingBudget: 1024 }
  }
  return { thinkingLevel: 'low' }
}

function flattenNullableUnion(branches: unknown[]): Record<string, unknown> | null {
  if (branches.length !== 2) return null
  const nullIdx = branches.findIndex((b) => isRecord(b) && b.type === 'null')
  if (nullIdx === -1) return null
  const other = branches[nullIdx === 0 ? 1 : 0]
  if (!isRecord(other)) return null
  return { ...sanitizeGeminiSchema(other), nullable: true }
}

/** Convert OpenAI-style JSON Schema to Gemini function declaration schema. */
export function sanitizeGeminiSchema(raw: unknown): Record<string, unknown> {
  if (!isRecord(raw)) return {}
  if (Array.isArray(raw.anyOf)) {
    const flattened = flattenNullableUnion(raw.anyOf)
    if (flattened) return { ...flattened, ...(typeof raw.description === 'string' ? { description: raw.description } : {}) }
  }
  if (Array.isArray(raw.oneOf)) {
    const flattened = flattenNullableUnion(raw.oneOf)
    if (flattened) return { ...flattened, ...(typeof raw.description === 'string' ? { description: raw.description } : {}) }
  }
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'additionalProperties' || key === '$schema') continue
    if (key === 'type' && Array.isArray(value)) {
      const types = value.filter((item): item is string => typeof item === 'string')
      const nonNull = types.filter((item) => item !== 'null')
      if (nonNull[0]) out.type = nonNull[0]
      if (types.includes('null')) out.nullable = true
      continue
    }
    if (key === 'properties' && isRecord(value)) {
      const props: Record<string, unknown> = {}
      for (const [propKey, propVal] of Object.entries(value)) {
        props[propKey] = sanitizeGeminiSchema(propVal)
      }
      out.properties = props
      continue
    }
    if (key === 'items' && isRecord(value)) {
      out.items = sanitizeGeminiSchema(value)
      continue
    }
    out[key] = value
  }
  return out
}

function hasObjectProperties(schema: Record<string, unknown>): boolean {
  if (schema.type !== 'object') return Object.keys(schema).length > 0
  return isRecord(schema.properties) && Object.keys(schema.properties).length > 0
}

function buildTools(tools: ChatTool[] | undefined): Record<string, unknown>[] | undefined {
  if (!tools?.length) return undefined
  const declarations = tools.map((tool) => {
    const sanitized = sanitizeGeminiSchema(tool.function.parameters)
    return {
      name: tool.function.name,
      description: tool.function.description,
      ...(hasObjectProperties(sanitized) ? { parameters: sanitized } : {}),
    }
  })
  return [{ functionDeclarations: declarations }]
}

function contentParts(content: ChatMessage['content']): Record<string, unknown>[] {
  if (typeof content === 'string') return content ? [{ text: content }] : []
  if (!Array.isArray(content)) return []
  const parts: Record<string, unknown>[] = []
  for (const item of content as ChatContentPart[]) {
    if (item.type === 'text' && item.text) {
      parts.push({ text: item.text })
    } else if (item.type === 'image_url') {
      const match = DATA_URL_RE.exec(item.image_url.url)
      if (match) {
        parts.push({ inlineData: { mimeType: match[1]!, data: match[2]!.replace(/\s+/g, '') } })
      }
    }
  }
  return parts
}

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw)
    return isRecord(parsed) ? parsed : { value: parsed }
  } catch {
    return {}
  }
}

function serializeFunctionArgs(args: unknown): string {
  if (isRecord(args)) return JSON.stringify(args)
  if (typeof args === 'string') {
    const parsed = parseJsonObject(args)
    return JSON.stringify(parsed)
  }
  return '{}'
}

function parseToolResponse(content: ChatMessage['content']): Record<string, unknown> {
  if (typeof content !== 'string') return { result: content ?? null }
  try {
    const parsed = JSON.parse(content)
    return isRecord(parsed) ? parsed : { result: parsed }
  } catch {
    return { result: content }
  }
}

function buildContents(messages: ChatMessage[]): { systemText: string; contents: { role: 'user' | 'model'; parts: Record<string, unknown>[] }[] } {
  const systemChunks: string[] = []
  const contents: { role: 'user' | 'model'; parts: Record<string, unknown>[] }[] = []
  const callInfo = new Map<string, { name: string; providerCallId?: string }>()

  const pushTurn = (role: 'user' | 'model', parts: Record<string, unknown>[]) => {
    if (!parts.length) return
    const prev = contents[contents.length - 1]
    if (prev && prev.role === role) prev.parts.push(...parts)
    else contents.push({ role, parts })
  }

  for (const msg of messages) {
    const { role } = msg
    switch (role) {
      case 'system': {
        if (typeof msg.content === 'string' && msg.content.trim()) systemChunks.push(msg.content.trim())
        break
      }
      case 'user': {
        pushTurn('user', contentParts(msg.content))
        break
      }
      case 'assistant': {
        const parts = contentParts(msg.content)
        for (const tc of msg.tool_calls ?? []) {
          const providerCallId = typeof tc.providerCallId === 'string' && tc.providerCallId ? tc.providerCallId : undefined
          callInfo.set(tc.id, { name: tc.name, providerCallId })
          parts.push({
            functionCall: {
              ...(providerCallId ? { id: providerCallId } : {}),
              name: tc.name,
              args: parseJsonObject(tc.arguments),
            },
            ...(tc.thoughtSignature ? { thoughtSignature: tc.thoughtSignature } : {}),
          })
        }
        pushTurn('model', parts)
        break
      }
      case 'tool': {
        const info = msg.tool_call_id ? callInfo.get(msg.tool_call_id) : undefined
        const name = info?.name ?? 'tool'
        pushTurn('user', [{
          functionResponse: {
            ...(info?.providerCallId ? { id: info.providerCallId } : {}),
            name,
            response: parseToolResponse(msg.content),
          },
        }])
        break
      }
    }
  }
  return { systemText: systemChunks.join('\n\n'), contents }
}

function extractGeminiParts(rawParts: unknown[]): { text: string; toolCalls: ToolCall[]; sawThought: boolean } {
  const textParts: string[] = []
  const toolCalls: ToolCall[] = []
  let sawThought = false

  for (const part of rawParts) {
    if (!isRecord(part)) continue
    if (part.thought === true) {
      sawThought = true
      continue
    }
    if (typeof part.text === 'string' && part.text.length > 0) textParts.push(part.text)
    if (isRecord(part.functionCall) && typeof part.functionCall.name === 'string') {
      const providerId = typeof part.functionCall.id === 'string' && part.functionCall.id.trim()
        ? part.functionCall.id.trim()
        : undefined
      const sig = typeof part.thoughtSignature === 'string' && part.thoughtSignature ? part.thoughtSignature : undefined
      toolCalls.push({
        id: providerId ?? `call_${toolCalls.length + 1}`,
        ...(providerId ? { providerCallId: providerId } : {}),
        name: part.functionCall.name,
        arguments: serializeFunctionArgs(part.functionCall.args),
        ...(sig ? { thoughtSignature: sig } : {}),
      })
    }
  }
  return { text: textParts.join(''), toolCalls, sawThought }
}

function parseGeminiUsage(raw: Record<string, unknown>): { tokensIn: number; tokensOut: number } {
  const usageRaw = isRecord(raw.usageMetadata) ? raw.usageMetadata : {}
  return {
    tokensIn: Number(usageRaw.promptTokenCount) || 0,
    tokensOut: (Number(usageRaw.candidatesTokenCount) || 0) + (Number(usageRaw.thoughtsTokenCount) || 0),
  }
}

function firstCandidate(raw: Record<string, unknown>, apiKey: string): { candidate: Record<string, unknown>; finishReason: string } {
  const promptFeedback = isRecord(raw.promptFeedback) ? raw.promptFeedback : null
  if (promptFeedback && typeof promptFeedback.blockReason === 'string' && promptFeedback.blockReason) {
    throw new ProviderError(scrubSecret(`Gemini blocked the request (${promptFeedback.blockReason}).`, apiKey))
  }
  const candidate = Array.isArray(raw.candidates) && isRecord(raw.candidates[0]) ? raw.candidates[0] : null
  if (!candidate) throw new ProviderError('The model provider sent an empty reply.')
  const finishReason = typeof candidate.finishReason === 'string' ? candidate.finishReason : ''
  if (BLOCKED_FINISH_REASONS.has(finishReason)) {
    throw new ProviderError(scrubSecret(`Gemini stopped the reply (${finishReason}).`, apiKey))
  }
  return { candidate, finishReason }
}

function parseGeminiResponse(raw: Record<string, unknown>, apiKey: string): ChatResult {
  const { candidate, finishReason } = firstCandidate(raw, apiKey)
  const contentObj = isRecord(candidate.content) ? candidate.content : null
  const rawParts = Array.isArray(contentObj?.parts) ? contentObj.parts : []
  const { text, toolCalls, sawThought } = extractGeminiParts(rawParts)
  if (!text && !toolCalls.length) {
    if (finishReason === 'MAX_TOKENS') {
      throw new ProviderError('Gemini reached its output token limit before producing a reply.')
    }
    throw new ProviderError(sawThought ? 'Gemini returned only internal thinking with no reply.' : 'The model provider sent an empty reply.')
  }
  return {
    message: {
      role: 'assistant',
      content: text || null,
      ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
    },
    usage: parseGeminiUsage(raw),
  }
}

export function geminiProvider(opts: {
  apiKey: string
  baseUrl?: string
  fetch?: typeof fetch
  resolve?: Resolver
  timeoutMs?: number
}): ModelProvider {
  const useCustomFetch = opts.fetch !== undefined && opts.fetch !== globalThis.fetch
  const timeoutMs = opts.timeoutMs ?? 30_000

  async function complete(req: ChatRequest): Promise<ChatResult> {
    const baseUrl = validateGeminiBaseUrl(opts.baseUrl)
    const model = validateGeminiModelId(req.model)
    const { systemText, contents } = buildContents(req.messages)
    const tools = buildTools(req.tools)
    const body: Record<string, unknown> = {
      contents,
      ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
      ...(tools ? { tools } : {}),
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
        thinkingConfig: geminiThinkingConfig(model),
      },
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const signal = req.signal ? AbortSignal.any([req.signal, controller.signal]) : controller.signal
    const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`
    const init: RequestInit = {
      method: 'POST',
      signal,
      redirect: 'error',
      headers: {
        'x-goog-api-key': opts.apiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    }

    try {
      const res = useCustomFetch
        ? await opts.fetch!(url, init)
        : await fetchSafely(url, init, { allowPrivate: false, resolve: opts.resolve, urlOpts: { field: 'ai.baseUrl' } })
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => {})
        throw new ProviderError(`The model provider returned a redirect (${res.status}), which is not allowed.`, res.status)
      }
      const raw = (await res.json().catch(() => ({}))) as Record<string, unknown>
      if (!res.ok) {
        const errObj = isRecord(raw.error) ? raw.error : undefined
        const msg = typeof errObj?.message === 'string' ? scrubSecret(errObj.message, opts.apiKey) : `The model provider returned ${res.status}.`
        throw new ProviderError(msg, res.status)
      }
      return parseGeminiResponse(raw, opts.apiKey)
    } catch (error) {
      if (error instanceof ProviderError) throw error
      if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
        throw new ProviderError('The model provider timed out.')
      }
      const rawMsg = error instanceof Error ? error.message : 'The model provider could not be reached.'
      throw new ProviderError(scrubSecret(rawMsg, opts.apiKey))
    } finally {
      clearTimeout(timer)
    }
  }

  return { complete }
}
