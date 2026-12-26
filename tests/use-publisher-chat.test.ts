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
})
