import { effectScope, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

const apiMock = vi.fn()

vi.mock('../app/utils/api', () => ({
  api: (...args: unknown[]) => apiMock(...args),
  ApiError: class ApiError extends Error {
    status: number
    code: string
    details: Record<string, unknown>
    constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
      super(message)
      this.status = status
      this.code = code
      this.details = details
    }
  },
}))

import { usePublisherChat } from '../app/composables/usePublisherChat'

function sseResponse(events: { event: string; data: Record<string, unknown> }[]) {
  const payload = events.map((e) => `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`).join('')
  const encoded = new TextEncoder().encode(payload)
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(encoded)
        controller.close()
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  )
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('usePublisherChat session initialization race safety', () => {
  afterEach(() => {
    apiMock.mockReset()
    vi.unstubAllGlobals()
  })

  it('preserves user prompt line when sending while sessionId is null and deduplicates concurrent resetForPage', async () => {
    const sessionGate = deferred<{ session: { id: string } }>()
    const historyGate = deferred<{ messages: { id: string; role: 'user' | 'assistant'; content: Record<string, unknown> }[] }>()

    apiMock.mockImplementation((path: string) => {
      if (path === '/ai/status') return Promise.resolve({ enabled: true, available: true, reason: 'ready', message: null })
      if (path === '/ai/sessions') return sessionGate.promise
      if (path === '/ai/sessions/ses_1') return historyGate.promise
      return Promise.resolve({})
    })

    const fetchMock = vi.fn().mockResolvedValue(
      sseResponse([
        { event: 'text', data: { text: 'Updated the hero heading.' } },
        { event: 'finished', data: { reason: 'done', message: 'Updated the hero heading.' } },
      ]),
    )
    vi.stubGlobal('fetch', fetchMock)

    const scope = effectScope()
    const onPageMutated = vi.fn().mockResolvedValue(undefined)
    const onTurnCompleted = vi.fn().mockResolvedValue(undefined)
    const pageId = ref<string | null>('pg_1')

    const chat = scope.run(() => usePublisherChat({ pageId, onPageMutated, onTurnCompleted }))!
    await chat.refreshStatus()

    // Start resetForPage (in-flight session + history load) and immediately submit a prompt concurrently.
    const resetPromise = chat.resetForPage('pg_1')
    const sendPromise = chat.send('Tighten the hero headline')

    sessionGate.resolve({ session: { id: 'ses_1' } })
    historyGate.resolve({
      messages: [{ id: 'm_prev', role: 'assistant', content: { text: 'Earlier reply.' } }],
    })

    await Promise.all([resetPromise, sendPromise])

    // /ai/sessions must be called only once despite concurrent resetForPage + send.
    const sessionCalls = apiMock.mock.calls.filter(([path]) => path === '/ai/sessions')
    expect(sessionCalls).toHaveLength(1)
    expect(chat.lines.value.map((l) => [l.kind, l.text])).toEqual([
      ['assistant', 'Earlier reply.'],
      ['user', 'Tighten the hero headline'],
      ['assistant', 'Updated the hero heading.'],
    ])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    scope.stop()
  })

  it('restores draft cleanly when ensureSession fails during send', async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === '/ai/status') return Promise.resolve({ enabled: true, available: true, reason: 'ready', message: null })
      if (path === '/ai/sessions') return Promise.reject(new Error('Network down'))
      return Promise.resolve({})
    })

    const scope = effectScope()
    const pageId = ref<string | null>('pg_1')
    const chat = scope.run(() =>
      usePublisherChat({
        pageId,
        onPageMutated: async () => {},
        onTurnCompleted: async () => {},
      }),
    )!
    await chat.refreshStatus()

    chat.draft.value = 'Keep this prompt'
    await chat.send('Keep this prompt')

    expect(chat.draft.value).toBe('Keep this prompt')
    expect(chat.lines.value).toEqual([])
    expect(chat.state.value).toBe('unavailable')
    expect(chat.error.value).toBe("The assistant isn't available right now.")
    scope.stop()
  })

  it('skips onPageMutated for read-only tools and triggers it for op-returning or page-mutating tools', async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === '/ai/status') return Promise.resolve({ enabled: true, available: true, reason: 'ready', message: null })
      if (path === '/ai/sessions') return Promise.resolve({ session: { id: 'ses_ro' } })
      if (path === '/ai/sessions/ses_ro') return Promise.resolve({ messages: [] })
      return Promise.resolve({})
    })

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        sseResponse([
          { event: 'tool_started', data: { tool: 'get_page' } },
          { event: 'tool_result', data: { tool: 'get_page', ok: true, result: { title: 'Home' } } },
          { event: 'tool_started', data: { tool: 'run_checks' } },
          { event: 'tool_result', data: { tool: 'run_checks', ok: true, result: { issues: [] } } },
          { event: 'tool_started', data: { tool: 'update_props' } },
          { event: 'tool_result', data: { tool: 'update_props', ok: true, result: { opIds: ['op_a'] } } },
          { event: 'tool_started', data: { tool: 'set_seo' } },
          { event: 'tool_result', data: { tool: 'set_seo', ok: true, result: {} } },
          { event: 'finished', data: { reason: 'done', message: 'Done.' } },
        ]),
      ),
    )

    const scope = effectScope()
    const onPageMutated = vi.fn().mockResolvedValue(undefined)
    const onTurnCompleted = vi.fn().mockResolvedValue(undefined)
    const pageId = ref<string | null>('pg_1')

    const chat = scope.run(() => usePublisherChat({ pageId, onPageMutated, onTurnCompleted }))!
    await chat.refreshStatus()
    await chat.send('Check and update SEO')

    expect(onPageMutated).toHaveBeenCalledTimes(2)
    expect(onTurnCompleted).toHaveBeenCalledWith('Check and update SEO', ['op_a'])
    scope.stop()
  })

  it('commits collected opIds on mid-stream network error so applied edits remain undoable', async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === '/ai/status') return Promise.resolve({ enabled: true, available: true, reason: 'ready', message: null })
      if (path === '/ai/sessions') return Promise.resolve({ session: { id: 'ses_err' } })
      if (path === '/ai/sessions/ses_err') return Promise.resolve({ messages: [] })
      return Promise.resolve({})
    })

    const chunk1 = new TextEncoder().encode(
      `event: tool_result\ndata: ${JSON.stringify({ tool: 'update_props', ok: true, result: { opIds: ['op_1', 'op_2'] } })}\n\n`,
    )
    let step = 0
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          new ReadableStream({
            pull(controller) {
              if (step === 0) {
                step += 1
                controller.enqueue(chunk1)
                return
              }
              controller.error(new Error('Stream disconnected'))
            },
          }),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        ),
      ),
    )

    const scope = effectScope()
    const onPageMutated = vi.fn().mockResolvedValue(undefined)
    const onTurnCompleted = vi.fn().mockResolvedValue(undefined)
    const pageId = ref<string | null>('pg_1')

    const chat = scope.run(() => usePublisherChat({ pageId, onPageMutated, onTurnCompleted }))!
    await chat.refreshStatus()
    await chat.send('Edit and fail midway')

    expect(onTurnCompleted).toHaveBeenCalledTimes(1)
    expect(onTurnCompleted).toHaveBeenCalledWith('Edit and fail midway', ['op_1', 'op_2'])
    expect(chat.error.value).toBe('Stream disconnected')
    scope.stop()
  })

  it('sends keepalive cancel to server when resetForPage or scope.stop runs while streaming', async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === '/ai/status') return Promise.resolve({ enabled: true, available: true, reason: 'ready', message: null })
      if (path === '/ai/sessions') return Promise.resolve({ session: { id: 'ses_stream' } })
      if (path === '/ai/sessions/ses_stream') return Promise.resolve({ messages: [] })
      return Promise.resolve({})
    })

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (String(url).endsWith('/cancel')) return Promise.resolve(new Response('{}', { status: 200 }))
      return Promise.resolve(
        new Response(
          new ReadableStream({
            start() {
              /* stays open to simulate an active streaming turn */
            },
          }),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        ),
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const scope = effectScope()
    const pageId = ref<string | null>('pg_1')
    const chat = scope.run(() =>
      usePublisherChat({
        pageId,
        onPageMutated: async () => {},
        onTurnCompleted: async () => {},
      }),
    )!
    await chat.refreshStatus()

    const sendPromise = chat.send('Stream forever')
    // Wait a tick for ensureSession and fetch('/messages') to start streaming.
    for (let i = 0; i < 10 && !chat.sessionId.value; i++) await Promise.resolve()

    await chat.resetForPage('pg_2')
    await sendPromise

    const cancelCalls = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/ai/sessions/ses_stream/cancel'))
    expect(cancelCalls).toHaveLength(1)
    expect(cancelCalls[0]![1]).toMatchObject({ method: 'POST', keepalive: true })

    // Also test scope.stop() while streaming.
    const sendPromise2 = chat.send('Stream on pg_2')
    for (let i = 0; i < 10 && !chat.sessionId.value; i++) await Promise.resolve()
    scope.stop()
    await sendPromise2

    const cancelCallsAfterStop = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/ai/sessions/ses_stream/cancel'))
    expect(cancelCallsAfterStop).toHaveLength(2)
  })
})
