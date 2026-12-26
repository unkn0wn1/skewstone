import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import { api, ApiError } from '../utils/api'
import {
  extractOpIds,
  formatToolLabel,
  isStreamingState,
  mapFinishReason,
  PAGE_MUTATING_TOOLS,
  parseSseChunk,
  type PublisherAssistantState,
  type PublisherAssistantStatus,
  type PublisherChatLine,
  type PublisherNeedsYou,
} from '../utils/publisher-chat'
import { apiBase } from '../utils/site-scope'

export interface PublisherChatOptions {
  pageId: Ref<string | null>
  onPageMutated: () => Promise<void>
  onTurnCompleted: (label: string, opIds: string[]) => Promise<void>
}

interface StoredMessage {
  id: string
  role: 'user' | 'assistant' | 'tool'
  content: Record<string, unknown>
}

interface SseTurnState {
  gen: number
  targetPageId: string
  prompt: string
  assistant: string
  opIds: string[]
  committed: boolean
}

interface ChatState {
  opts: PublisherChatOptions
  status: Ref<PublisherAssistantStatus | null>
  state: Ref<PublisherAssistantState>
  sessionId: Ref<string | null>
  lines: Ref<PublisherChatLine[]>
  needsYou: Ref<PublisherNeedsYou | null>
  draft: Ref<string>
  error: Ref<string>
  lineSeq: number
  streamGen: number
  sessionPromise: Promise<string | null> | null
  activeController: AbortController | null
  activeReader: ReadableStreamDefaultReader<Uint8Array> | null
}

function pushLine(chat: ChatState, kind: PublisherChatLine['kind'], text: string, id?: string, extra: Partial<PublisherChatLine> = {}) {
  chat.lines.value.push({ id: id ?? `pub_${++chat.lineSeq}`, kind, text, ...extra })
}

function cancelActiveServerTurn(chat: ChatState) {
  const id = chat.sessionId.value
  if (!isStreamingState(chat.state.value) || !id) return
  void fetch(`${apiBase()}/ai/sessions/${id}/cancel`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endSession: false }),
    keepalive: true,
  }).catch(() => {})
}

function abortActiveStream(chat: ChatState) {
  chat.streamGen += 1
  chat.sessionPromise = null
  chat.activeController?.abort()
  chat.activeController = null
  const reader = chat.activeReader
  chat.activeReader = null
  if (reader) void reader.cancel().catch(() => {})
}

async function fetchStatus(chat: ChatState) {
  try {
    chat.status.value = await api<PublisherAssistantStatus>('/ai/status')
    if (!chat.status.value.available) {
      chat.state.value = chat.status.value.reason === 'off' ? 'off' : chat.status.value.reason === 'monthly' ? 'monthly' : 'unavailable'
    } else if (chat.state.value === 'off' || chat.state.value === 'unavailable' || chat.state.value === 'monthly') {
      chat.state.value = 'ready'
    }
  } catch {
    chat.status.value = { enabled: false, available: false, reason: 'unavailable', message: "The assistant isn't available right now." }
    chat.state.value = 'unavailable'
  }
}

async function loadSessionHistory(chat: ChatState, id: string, gen: number) {
  try {
    const stored = await api<{ messages: StoredMessage[] }>(`/ai/sessions/${id}`)
    if (gen !== chat.streamGen) return
    chat.lines.value = []
    for (const row of stored.messages) {
      const sender = row.role
      const text = typeof row.content.text === 'string' ? row.content.text : ''
      if (sender === 'user' && text) pushLine(chat, 'user', text, row.id)
      else if (sender === 'assistant' && text.trim()) pushLine(chat, 'assistant', text, row.id)
    }
  } catch {
    /* empty history is fine */
  }
}

async function ensureSession(chat: ChatState, targetPageId: string, gen: number): Promise<string | null> {
  if (chat.sessionId.value) return chat.sessionId.value
  if (chat.sessionPromise) return chat.sessionPromise
  const pending = (async () => {
    const data = await api<{ session: { id: string } }>('/ai/sessions', {
      method: 'POST',
      body: { taskType: 'page_edit', targetId: targetPageId },
    })
    if (gen !== chat.streamGen) return null
    chat.sessionId.value = data.session.id
    await loadSessionHistory(chat, data.session.id, gen)
    return gen === chat.streamGen ? chat.sessionId.value : null
  })()
  chat.sessionPromise = pending
  try {
    return await pending
  } finally {
    if (chat.sessionPromise === pending) chat.sessionPromise = null
  }
}

async function resetChatForPage(chat: ChatState, nextPageId: string | null) {
  cancelActiveServerTurn(chat)
  abortActiveStream(chat)
  const gen = chat.streamGen
  chat.sessionId.value = null
  chat.lines.value = []
  chat.needsYou.value = null
  chat.error.value = ''
  if (chat.status.value?.available) chat.state.value = 'ready'
  if (!nextPageId || !chat.status.value?.available) return
  try {
    await ensureSession(chat, nextPageId, gen)
  } catch {
    /* session will retry when sending a message */
  }
}

async function commitTurnOps(chat: ChatState, turn: SseTurnState) {
  if (turn.committed) return
  turn.committed = true
  await chat.opts.onTurnCompleted(turn.prompt, [...turn.opIds])
}

function handleTextEvent(chat: ChatState, text: string, turn: SseTurnState) {
  turn.assistant += text
  const liveId = `live_${turn.gen}`
  const last = chat.lines.value.at(-1)
  if (last?.kind === 'assistant' && last.id === liveId) last.text = turn.assistant
  else pushLine(chat, 'assistant', turn.assistant, liveId)
}

async function handleToolResultEvent(chat: ChatState, data: Record<string, unknown>, turn: SseTurnState) {
  const tool = String(data.tool ?? '')
  const ok = Boolean(data.ok)
  const pending = [...chat.lines.value].reverse().find((l) => l.kind === 'tool' && l.tool === tool && !l.done)
  if (pending) {
    pending.done = true
    pending.ok = ok
  }
  if (!ok) return
  const opIds = extractOpIds(data.result)
  if (opIds.length > 0) turn.opIds.push(...opIds)
  if (opIds.length > 0 || PAGE_MUTATING_TOOLS.has(tool)) {
    await chat.opts.onPageMutated()
  }
}

async function handleSseEvent(chat: ChatState, evName: string, data: Record<string, unknown>, turn: SseTurnState) {
  if (turn.gen !== chat.streamGen) return
  if (evName === 'text' && typeof data.text === 'string') {
    handleTextEvent(chat, data.text, turn)
    return
  }
  if (evName === 'tool_started') {
    const tool = String(data.tool ?? '')
    chat.state.value = tool === 'preview_screenshot' || tool === 'run_checks' ? 'checking' : 'working'
    pushLine(chat, 'tool', formatToolLabel(tool), undefined, { tool, done: false })
    return
  }
  if (evName === 'tool_result') {
    await handleToolResultEvent(chat, data, turn)
    return
  }
  if (evName === 'needs_you') {
    chat.state.value = 'needs_you'
    chat.needsYou.value = { tool: String(data.tool ?? ''), result: (data.result ?? {}) as Record<string, unknown> }
    return
  }
  if (evName === 'finished') {
    chat.state.value = mapFinishReason(String(data.reason ?? 'done'))
    const message = typeof data.message === 'string' ? data.message : ''
    if (message && !turn.assistant.includes(message)) pushLine(chat, 'assistant', message)
    await commitTurnOps(chat, turn)
    return
  }
  if (evName === 'error') {
    chat.state.value = 'unavailable'
    chat.error.value = typeof data.message === 'string' ? data.message : "The assistant isn't available right now."
  }
}

async function handleStreamErrorResponse(chat: ChatState, res: Response) {
  const type = res.headers.get('content-type') ?? ''
  const body = type.includes('json') ? ((await res.json()) as { error?: { message?: string; code?: string } }) : null
  if (body?.error?.code === 'ai_unavailable') {
    chat.state.value = /budget/i.test(body.error.message ?? '') ? 'monthly' : 'unavailable'
    chat.error.value = body.error.message ?? "The assistant isn't available right now."
    return
  }
  throw new Error(body?.error?.message ?? 'The assistant could not reply.')
}

async function readEventStream(chat: ChatState, id: string, targetPageId: string, trimmed: string, gen: number) {
  const controller = new AbortController()
  chat.activeController = controller
  const res = await fetch(`${apiBase()}/ai/sessions/${id}/messages`, {
    method: 'POST',
    credentials: 'include',
    signal: controller.signal,
    headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: trimmed }),
  })
  if (!res.ok) {
    await handleStreamErrorResponse(chat, res)
    return
  }
  if (!res.body) throw new Error('The assistant could not reply.')
  const reader = res.body.getReader()
  chat.activeReader = reader
  const decoder = new TextDecoder()
  const turn: SseTurnState = { gen, targetPageId, prompt: trimmed, assistant: '', opIds: [], committed: false }
  let buffer = ''
  try {
    while (gen === chat.streamGen) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const chunks = buffer.split('\n\n')
      buffer = chunks.pop() ?? ''
      for (const chunk of chunks) {
        const parsed = parseSseChunk(chunk)
        if (parsed) await handleSseEvent(chat, parsed.event, parsed.data, turn)
      }
    }
    if (gen === chat.streamGen && isStreamingState(chat.state.value)) chat.state.value = 'done'
  } finally {
    if (!turn.committed && turn.opIds.length > 0 && chat.opts.pageId.value === targetPageId) {
      await commitTurnOps(chat, turn)
    }
  }
}

async function sendPrompt(chat: ChatState, text: string) {
  const trimmed = text.trim()
  const targetId = chat.opts.pageId.value
  if (!trimmed || !targetId || !chat.status.value?.available || isStreamingState(chat.state.value)) return
  chat.error.value = ''
  chat.needsYou.value = null
  chat.draft.value = ''
  const gen = chat.streamGen
  chat.state.value = 'thinking'
  let id: string | null = null
  try {
    id = await ensureSession(chat, targetId, gen)
  } catch (err) {
    if (gen !== chat.streamGen) return
    chat.draft.value = trimmed
    chat.state.value = 'unavailable'
    chat.error.value = err instanceof ApiError ? err.message : "The assistant isn't available right now."
    return
  }
  if (!id || gen !== chat.streamGen) {
    if (gen === chat.streamGen) {
      chat.draft.value = trimmed
      chat.state.value = 'ready'
    }
    return
  }
  pushLine(chat, 'user', trimmed)
  try {
    await readEventStream(chat, id, targetId, trimmed, gen)
  } catch (err) {
    if (gen !== chat.streamGen || (err instanceof DOMException && err.name === 'AbortError')) return
    chat.state.value = 'unavailable'
    chat.error.value = err instanceof Error ? err.message : "The assistant isn't available right now."
  } finally {
    if (chat.activeController && gen === chat.streamGen) {
      chat.activeController = null
      chat.activeReader = null
    }
  }
}

async function stopTurn(chat: ChatState) {
  const id = chat.sessionId.value
  if (id) {
    try {
      await api(`/ai/sessions/${id}/cancel`, { method: 'POST', body: { endSession: false } })
    } catch {
      /* stream may already be closing */
    }
  }
  abortActiveStream(chat)
  if (isStreamingState(chat.state.value)) chat.state.value = 'stopped'
}

export function usePublisherChat(opts: PublisherChatOptions) {
  const chat: ChatState = {
    opts,
    status: ref<PublisherAssistantStatus | null>(null),
    state: ref<PublisherAssistantState>('ready'),
    sessionId: ref<string | null>(null),
    lines: ref<PublisherChatLine[]>([]),
    needsYou: ref<PublisherNeedsYou | null>(null),
    draft: ref(''),
    error: ref(''),
    lineSeq: 0,
    streamGen: 0,
    sessionPromise: null,
    activeController: null,
    activeReader: null,
  }

  const available = computed(() => chat.status.value?.available === true)
  const streaming = computed(() => isStreamingState(chat.state.value))

  watch(opts.pageId, (nextId) => {
    void resetChatForPage(chat, nextId)
  })

  onScopeDispose(() => {
    cancelActiveServerTurn(chat)
    abortActiveStream(chat)
  })

  return {
    status: chat.status,
    state: chat.state,
    available,
    streaming,
    sessionId: chat.sessionId,
    lines: chat.lines,
    needsYou: chat.needsYou,
    draft: chat.draft,
    error: chat.error,
    refreshStatus: () => fetchStatus(chat),
    resetForPage: (nextPageId: string | null) => resetChatForPage(chat, nextPageId),
    send: (text: string) => sendPrompt(chat, text),
    stop: () => stopTurn(chat),
  }
}
