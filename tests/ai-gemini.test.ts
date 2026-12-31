import { randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sites } from '../server/db/schema'
import {
  geminiProvider,
  geminiThinkingConfig,
  sanitizeGeminiSchema,
  validateGeminiBaseUrl,
  validateGeminiModelId,
} from '../server/services/ai-gemini'
import { collectAiTurn, resolveAi, resolveProvider, testAiConnection } from '../server/services/ai-loop'
import { clearAiModelCache, listAiModels, listGeminiModels } from '../server/services/ai-models'
import { ProviderError, defaultBaseUrl, PROVIDER_BASE_URLS } from '../server/services/ai-provider'
import { startAiSession } from '../server/services/ai'
import { createPage } from '../server/services/pages'
import { secretKeyFromEnv, setSecret } from '../server/services/auth'
import { CURATED_GEMINI_MODELS, DEFAULT_GEMINI_MODEL, isGeminiChatModelId, resolveAiModel, selectGeminiModels } from '../shared/ai-models'
import { costMicrosFor, PENCE_TO_MICROS } from '../shared/ai-pricing'
import { readSettings } from '../shared/settings'
import { GEMINI_CUSTOM_SENTINEL, useAiSettings } from '../app/composables/useAiSettings'
import { api } from '../app/utils/api'
import { setup } from './helpers'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)
const KEY = randomBytes(32).toString('base64')

beforeEach(() => {
  clearAiModelCache()
})

afterEach(() => {
  clearAiModelCache()
  apiMock.mockReset()
})

describe('Gemini shared models and pricing', () => {
  it('resolves Gemini defaults, filters non-chat models without appending unlisted custom IDs, and estimates pricing', () => {
    expect(resolveAiModel('gemini', '')).toBe(DEFAULT_GEMINI_MODEL)
    expect(resolveAiModel('gemini', 'gemini-4-neon')).toBe('gemini-4-neon')
    expect(defaultBaseUrl('gemini', 'https://evil.example')).toBe(PROVIDER_BASE_URLS.gemini)

    expect(isGeminiChatModelId('models/gemini-helium')).toBe(true)
    expect(isGeminiChatModelId('models/gemini-embedding-001')).toBe(false)
    expect(isGeminiChatModelId('models/gemini-2.5-flash-tts')).toBe(false)
    expect(isGeminiChatModelId('models/gemini-2.5-flash-image')).toBe(false)
    expect(isGeminiChatModelId('models/gemini-2.5-flash-live')).toBe(false)
    expect(isGeminiChatModelId('models/imagen-4.0')).toBe(false)
    expect(isGeminiChatModelId('models/aqa')).toBe(false)

    const merged = selectGeminiModels(['models/gemini-4-carbon', 'models/gemini-helium', 'models/gemini-9-preview', 'models/gemini-embedding-001'])
    expect(merged).toEqual(['gemini-helium', 'gemini-4-carbon', 'gemini-9-preview'])

    expect(costMicrosFor('gemini-helium', 1_000_000, 0)).toBe(160 * PENCE_TO_MICROS)
    expect(costMicrosFor('gemini-2.5-flash-lite', 1_000_000, 0)).toBe(8 * PENCE_TO_MICROS)
  })
})

describe('geminiProvider', () => {
  it('validates model IDs and picks the right thinkingConfig per model family', () => {
    expect(validateGeminiModelId('gemini-helium')).toBe('gemini-helium')
    for (const bad of ['', '../secret', 'models/gemini-helium', 'gemini?key=x', 'gemini bad', 'gemini\n']) {
      expect(() => validateGeminiModelId(bad)).toThrow(ProviderError)
    }
    expect(geminiThinkingConfig('gemini-helium')).toEqual({ thinkingLevel: 'low' })
    expect(geminiThinkingConfig('gemini-4-hydrogen')).toEqual({ thinkingLevel: 'low' })
    expect(geminiThinkingConfig('gemini-3.8-flash')).toEqual({ thinkingLevel: 'low' })
    expect(geminiThinkingConfig('gemini-2.5-flash')).toEqual({ thinkingLevel: 'low' })
    expect(geminiThinkingConfig('gemini-2.5-pro')).toEqual({ thinkingLevel: 'low' })
    expect(geminiThinkingConfig('gemini-2.5-flash-lite')).toEqual({ thinkingBudget: 1024 })
    expect(geminiThinkingConfig('gemini-2.5-flash-lite-preview')).toEqual({ thinkingBudget: 1024 })
  })

  it('pins Gemini baseUrl strictly to https://generativelanguage.googleapis.com/(v1|v1beta) with 0 fetch calls on SSRF/bad URLs', async () => {
    expect(validateGeminiBaseUrl(undefined)).toBe('https://generativelanguage.googleapis.com/v1beta')
    expect(validateGeminiBaseUrl('https://generativelanguage.googleapis.com/v1/')).toBe('https://generativelanguage.googleapis.com/v1')

    const badUrls = [
      'http://169.254.169.254/latest/meta-data',
      'http://127.0.0.1:8080/v1beta',
      'https://evil.example/v1beta',
      'https://user:pass@generativelanguage.googleapis.com/v1beta',
      'https://generativelanguage.googleapis.com:8443/v1beta',
      'https://generativelanguage.googleapis.com/v2',
      'http://generativelanguage.googleapis.com/v1beta',
    ]
    let fetchCalls = 0
    for (const badUrl of badUrls) {
      expect(() => validateGeminiBaseUrl(badUrl)).toThrow(ProviderError)
      const provider = geminiProvider({
        apiKey: 'AIza-never-send',
        baseUrl: badUrl,
        fetch: async () => {
          fetchCalls += 1
          return new Response('{}', { status: 200 })
        },
      })
      await expect(provider.complete({ model: 'gemini-helium', messages: [{ role: 'user', content: 'hi' }] })).rejects.toThrow(ProviderError)
    }
    expect(fetchCalls).toBe(0)
  })

  it('sanitizes nullable JSON schemas and strips additionalProperties', () => {
    const cleaned = sanitizeGeminiSchema({
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: ['string', 'null'], description: 'Page title' },
        subtitle: { anyOf: [{ type: 'string' }, { type: 'null' }], description: 'Optional subtitle' },
        tags: { type: 'array', items: { type: 'string', additionalProperties: false } },
      },
    })
    expect(cleaned).toEqual({
      type: 'object',
      properties: {
        title: { type: 'string', nullable: true, description: 'Page title' },
        subtitle: { type: 'string', nullable: true, description: 'Optional subtitle' },
        tags: { type: 'array', items: { type: 'string' } },
      },
    })
  })

  it('sends x-goog-api-key header only (never ?key=), uses redirect error, omits empty tool parameters, handles vision, filters thoughts and preserves functionCall.id + thoughtSignature', async () => {
    const seen: { url: string; init?: RequestInit; body: Record<string, any> }[] = []
    const provider = geminiProvider({
      apiKey: 'AIza-test-secret-123',
      fetch: async (url, init) => {
        seen.push({ url: String(url), init, body: JSON.parse(String(init?.body)) })
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  role: 'model',
                  parts: [
                    { text: 'internal secret thought', thought: true },
                    { text: 'Checking the page.' },
                    { functionCall: { id: 'fc_abc123', name: 'get_page', args: {} }, thoughtSignature: 'sig-xyz-999' },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, thoughtsTokenCount: 45 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      },
    })

    const result = await provider.complete({
      model: 'gemini-helium',
      messages: [
        { role: 'system', content: 'Be helpful.' },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Describe this photo.' },
            { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } },
          ],
        },
      ],
      tools: [
        { type: 'function', function: { name: 'get_page', description: 'Read page', parameters: { type: 'object', properties: {}, additionalProperties: false } } },
        { type: 'function', function: { name: 'rename', description: 'Rename', parameters: { type: 'object', properties: { title: { type: ['string', 'null'] } }, additionalProperties: false } } },
      ],
    })

    expect(seen[0]?.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:generateContent')
    expect(seen[0]?.url).not.toContain('key=')
    expect(seen[0]?.init?.redirect).toBe('error')
    expect((seen[0]?.init?.headers as Record<string, string>)['x-goog-api-key']).toBe('AIza-test-secret-123')
    expect(seen[0]?.body.generationConfig).toEqual({
      temperature: 0.3,
      maxOutputTokens: 32_768,
      thinkingConfig: { thinkingLevel: 'low' },
    })
    expect(seen[0]?.body.systemInstruction).toEqual({ parts: [{ text: 'Be helpful.' }] })
    expect(seen[0]?.body.contents[0].parts).toEqual([
      { text: 'Describe this photo.' },
      { inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } },
    ])
    const decls = seen[0]?.body.tools[0].functionDeclarations
    expect(decls[0]).toEqual({ name: 'get_page', description: 'Read page' })
    expect(decls[1]).toEqual({
      name: 'rename',
      description: 'Rename',
      parameters: { type: 'object', properties: { title: { type: 'string', nullable: true } } },
    })

    expect(result.message.content).toBe('Checking the page.')
    expect(result.message.content).not.toContain('internal secret thought')
    expect(result.message.tool_calls).toEqual([
      { id: 'fc_abc123', providerCallId: 'fc_abc123', name: 'get_page', arguments: '{}', thoughtSignature: 'sig-xyz-999' },
    ])
    expect(result.usage).toEqual({ tokensIn: 120, tokensOut: 75 })
  })

  it('round-trips functionCall.id on BOTH functionCall and functionResponse for Gemini 3/4/Helium, and omits id when Gemini 2.5 omits it', async () => {
    const sentBodiesWithId: Record<string, any>[] = []
    let turn1 = 0
    const providerWithId = geminiProvider({
      apiKey: 'AIza-do-not-leak',
      fetch: async (_url, init) => {
        sentBodiesWithId.push(JSON.parse(String(init?.body)))
        turn1 += 1
        if (turn1 === 1) {
          return new Response(
            JSON.stringify({
              candidates: [{
                finishReason: 'STOP',
                content: {
                  role: 'model',
                  parts: [{ functionCall: { id: 'fc_abc123', name: 'get_page', args: {} }, thoughtSignature: 'sig-roundtrip-1' }],
                },
              }],
              usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
            }),
            { status: 200 },
          )
        }
        return new Response(
          JSON.stringify({
            candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text: 'All done.' }] } }],
            usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 4 },
          }),
          { status: 200 },
        )
      },
    })

    const s = setup()
    try {
      const row = s.ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, s.ctx.siteId)).get()!
      const next = readSettings(row.settings)
      s.ctx.db.update(sites).set({ settings: { ...next, ai: { ...next.ai, enabled: true, provider: 'gemini', model: 'gemini-helium' } } }).where(eq(sites.id, s.ctx.siteId)).run()
      const page = createPage(s.ctx, s.admin, { title: 'Test page', slug: 'test-page', template: 'standard' })
      const session = startAiSession(s.ctx, s.admin, { taskType: 'page_edit', targetId: page.page.id })
      const events = await collectAiTurn(s.ctx, s.admin, session.id, 'Read this page', { provider: providerWithId })
      expect(events.some((e) => e.type === 'finished' && e.reason === 'done')).toBe(true)

      const secondContents = sentBodiesWithId[1]?.contents as Array<{ role: string; parts: Array<Record<string, any>> }>
      const modelTurn = secondContents.find((c) => c.role === 'model')
      const responseTurn = secondContents.find((c) => c.role === 'user' && c.parts.some((p) => p.functionResponse))
      expect(modelTurn?.parts[0]).toMatchObject({
        functionCall: { id: 'fc_abc123', name: 'get_page', args: {} },
        thoughtSignature: 'sig-roundtrip-1',
      })
      expect(responseTurn?.parts[0]?.functionResponse).toMatchObject({
        id: 'fc_abc123',
        name: 'get_page',
      })

      // Gemini 2.5 style: provider omits functionCall.id -> replayed functionCall and functionResponse must omit id
      const sentBodiesNoId: Record<string, any>[] = []
      let turn2 = 0
      const providerNoId = geminiProvider({
        apiKey: 'AIza-do-not-leak',
        fetch: async (_url, init) => {
          sentBodiesNoId.push(JSON.parse(String(init?.body)))
          turn2 += 1
          if (turn2 === 1) {
            return new Response(
              JSON.stringify({
                candidates: [{
                  finishReason: 'STOP',
                  content: { role: 'model', parts: [{ functionCall: { name: 'get_page', args: 'not-valid-json' } }] },
                }],
                usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
              }),
              { status: 200 },
            )
          }
          return new Response(
            JSON.stringify({
              candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text: 'Done 2.5.' }] } }],
              usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 3 },
            }),
            { status: 200 },
          )
        },
      })
      const page2 = createPage(s.ctx, s.admin, { title: 'Test page 2', slug: 'test-page-2', template: 'standard' })
      const session2 = startAiSession(s.ctx, s.admin, { taskType: 'page_edit', targetId: page2.page.id })
      const events2 = await collectAiTurn(s.ctx, s.admin, session2.id, 'Read again', { provider: providerNoId })
      expect(events2.some((e) => e.type === 'finished' && e.reason === 'done')).toBe(true)
      const secondNoId = sentBodiesNoId[1]?.contents as Array<{ role: string; parts: Array<Record<string, any>> }>
      const modelTurn2 = secondNoId.find((c) => c.role === 'model')
      const responseTurn2 = secondNoId.find((c) => c.role === 'user' && c.parts.some((p) => p.functionResponse))
      expect('id' in (modelTurn2?.parts[0]?.functionCall ?? {})).toBe(false)
      expect('id' in (responseTurn2?.parts[0]?.functionResponse ?? {})).toBe(false)
    } finally {
      s.sqlite.close()
    }
  })

  it('handles safety blocks, thought-only replies, MAX_TOKENS empty replies, and scrubs API keys from errors', async () => {
    const blocked = geminiProvider({
      apiKey: 'AIza-do-not-leak',
      fetch: async () => new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }), { status: 200 }),
    })
    await expect(blocked.complete({ model: 'gemini-helium', messages: [{ role: 'user', content: 'hi' }] })).rejects.toMatchObject({
      name: 'ProviderError',
      message: /SAFETY/,
    })

    const thoughtOnly = geminiProvider({
      apiKey: 'AIza-do-not-leak',
      fetch: async () => new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'hmm', thought: true }] } }] }), { status: 200 }),
    })
    await expect(thoughtOnly.complete({ model: 'gemini-helium', messages: [{ role: 'user', content: 'hi' }] })).rejects.toMatchObject({
      name: 'ProviderError',
      message: /internal thinking/i,
    })

    const maxTokensEmpty = geminiProvider({
      apiKey: 'AIza-do-not-leak',
      fetch: async () => new Response(JSON.stringify({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [] } }] }), { status: 200 }),
    })
    await expect(maxTokensEmpty.complete({ model: 'gemini-helium', messages: [{ role: 'user', content: 'hi' }] })).rejects.toMatchObject({
      name: 'ProviderError',
      message: /output token limit/i,
    })

    const leakingError = geminiProvider({
      apiKey: 'AIza-do-not-leak',
      fetch: async () => new Response(JSON.stringify({ error: { message: 'Key AIza-do-not-leak is invalid' } }), { status: 403 }),
    })
    await expect(leakingError.complete({ model: 'gemini-helium', messages: [{ role: 'user', content: 'hi' }] })).rejects.toSatisfy(
      (err: unknown) => err instanceof ProviderError && !err.message.includes('AIza-do-not-leak'),
    )
  })
})

describe('listGeminiModels, pagination, SSRF guard, cache isolation, resolveProvider and testAiConnection', () => {
  function configureGemini(s: ReturnType<typeof setup>, keyValue: string | null = 'AIza-live-key', savedModel = 'gemini-helium') {
    const prev = process.env.SITEBUILDER_SECRET_KEY
    process.env.SITEBUILDER_SECRET_KEY = KEY
    const row = s.ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, s.ctx.siteId)).get()!
    const settings = readSettings(row.settings)
    s.ctx.db.update(sites).set({ settings: { ...settings, ai: { ...settings.ai, enabled: true, provider: 'gemini', model: savedModel } } }).where(eq(sites.id, s.ctx.siteId)).run()
    if (keyValue) setSecret(s.ctx, secretKeyFromEnv(KEY), 'ai_api_key', keyValue, s.admin.id)
    return () => {
      if (prev === undefined) delete process.env.SITEBUILDER_SECRET_KEY
      else process.env.SITEBUILDER_SECRET_KEY = prev
    }
  }

  it('rejects bad/SSRF baseUrls in listGeminiModels with 0 fetch calls and does not append unlisted saved custom models', async () => {
    const s = setup()
    const restore = configureGemini(s, 'AIza-live-key', 'gemini-my-unlisted-custom')
    try {
      let calls = 0
      for (const bad of ['http://169.254.169.254', 'http://127.0.0.1:8080', 'https://evil.example/v1beta', 'https://user:pass@generativelanguage.googleapis.com/v1beta']) {
        await expect(listGeminiModels(s.ctx, {
          baseUrl: bad,
          fetch: async () => {
            calls += 1
            return new Response('{}', { status: 200 })
          },
        })).rejects.toThrow(ProviderError)
      }
      expect(calls).toBe(0)

      // Live response omits gemini-my-unlisted-custom -> must NOT be appended into dropdown list!
      const live = await listGeminiModels(s.ctx, {
        fetch: async () =>
          new Response(JSON.stringify({ models: [{ name: 'models/gemini-helium', supportedGenerationMethods: ['generateContent'] }] }), { status: 200 }),
      })
      expect(live.models.map((m) => m.id)).not.toContain('gemini-my-unlisted-custom')
    } finally {
      restore()
      s.sqlite.close()
    }
  })

  it('paginates nextPageToken up to 5 pages, isolates cache by API key hash, and wires resolveProvider + testAiConnection', async () => {
    const s = setup()
    const restore = configureGemini(s, null)
    try {
      const noKey = await listGeminiModels(s.ctx)
      expect(noKey).toEqual({ source: 'curated', models: CURATED_GEMINI_MODELS.map((id) => ({ id })) })
    } finally {
      restore()
      s.sqlite.close()
    }

    const s2 = setup()
    const restore2 = configureGemini(s2, 'AIza-key-one')
    try {
      const seenUrls: string[] = []
      const live = await listAiModels(s2.ctx, {
        provider: 'gemini',
        now: 1_700_000_000_000,
        fetch: async (url, init) => {
          seenUrls.push(url)
          expect(init?.redirect).toBe('error')
          expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('AIza-key-one')
          if (!url.includes('pageToken=')) {
            return new Response(
              JSON.stringify({
                models: [
                  { name: 'models/gemini-helium', supportedGenerationMethods: ['generateContent'] },
                  { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
                  { name: 'models/gemini-2.5-flash-tts', supportedGenerationMethods: ['generateContent'] },
                  { name: 'models/gemini-no-gen', supportedGenerationMethods: ['countTokens'] },
                ],
                nextPageToken: 'tok_page_2',
              }),
              { status: 200 },
            )
          }
          return new Response(
            JSON.stringify({
              models: [{ name: 'models/gemini-4.5-experimental', supportedGenerationMethods: ['generateContent'] }],
            }),
            { status: 200 },
          )
        },
      })
      expect(seenUrls).toEqual([
        'https://generativelanguage.googleapis.com/v1beta/models',
        'https://generativelanguage.googleapis.com/v1beta/models?pageToken=tok_page_2',
      ])
      expect(live.source).toBe('live')
      expect(live.models.map((m) => m.id)).toContain('gemini-helium')
      expect(live.models.map((m) => m.id)).toContain('gemini-4.5-experimental')
      expect(live.models.map((m) => m.id)).not.toContain('gemini-embedding-001')
      expect(live.models.map((m) => m.id)).not.toContain('gemini-2.5-flash-tts')
      expect(live.models.map((m) => m.id)).not.toContain('gemini-no-gen')

      // Rotate API key within 60s window -> must NOT reuse key-one cache!
      setSecret(s2.ctx, secretKeyFromEnv(KEY), 'ai_api_key', 'AIza-key-two', s2.admin.id)
      let keyTwoCalls = 0
      const liveTwo = await listGeminiModels(s2.ctx, {
        now: 1_700_000_010_000,
        fetch: async (_url, init) => {
          keyTwoCalls += 1
          expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('AIza-key-two')
          return new Response(
            JSON.stringify({
              models: [{ name: 'models/gemini-key-two-special', supportedGenerationMethods: ['generateContent'] }],
            }),
            { status: 200 },
          )
        },
      })
      expect(keyTwoCalls).toBe(1)
      expect(liveTwo.models.map((m) => m.id)).toContain('gemini-key-two-special')
      expect(liveTwo.models.map((m) => m.id)).not.toContain('gemini-4.5-experimental')

      // Cap pagination at 5 pages max even if server keeps sending nextPageToken
      clearAiModelCache()
      let pagesFetched = 0
      await listGeminiModels(s2.ctx, {
        fetch: async () => {
          pagesFetched += 1
          return new Response(
            JSON.stringify({
              models: [{ name: `models/gemini-page-${pagesFetched}`, supportedGenerationMethods: ['generateContent'] }],
              nextPageToken: `tok_${pagesFetched + 1}`,
            }),
            { status: 200 },
          )
        },
      })
      expect(pagesFetched).toBe(5)

      // resolveProvider wires gemini to native geminiProvider and testAiConnection succeeds
      const resolved = resolveAi(s2.ctx)
      expect(resolved.settings.provider).toBe('gemini')
      expect(resolveProvider(s2.ctx, resolved)).toBeTruthy()
      const ping = await testAiConnection(s2.ctx, {
        provider: geminiProvider({
          apiKey: 'AIza-key-two',
          fetch: async () =>
            new Response(
              JSON.stringify({
                candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'pong' }] } }],
                usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1 },
              }),
              { status: 200 },
            ),
        }),
      })
      expect(ping).toEqual({ ok: true, model: 'gemini-helium', reply: 'pong', tokensIn: 5, tokensOut: 1 })
    } finally {
      restore2()
      s2.sqlite.close()
    }
  })
})

describe('useAiSettings Gemini support', () => {
  it('keeps custom mode open when selecting Custom model, validates empty/invalid custom IDs, and swaps cleanly when leaving Gemini', async () => {
    apiMock
      .mockResolvedValueOnce({
        settings: {
          ai: {
            enabled: true,
            provider: 'gemini',
            baseUrl: null,
            model: 'gemini-custom-preview',
            smallModel: null,
            monthlyCapPence: 2000,
            sessionCapPence: 200,
            requestCapPence: 50,
          },
        },
        secretsSet: { ai_api_key: true },
        xaiOauth: { enabled: false, connected: false, account: null },
      })
      .mockResolvedValueOnce({
        source: 'live',
        models: [{ id: 'gemini-helium' }, { id: 'gemini-4.5-experimental' }],
      })
      .mockResolvedValueOnce({ available: true, caps: { monthUsedPence: 0 } })

    const screen = useAiSettings()
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/ai/models?provider=gemini')
    expect(screen.provider.value).toBe('gemini')
    expect(screen.geminiCustomMode.value).toBe(true)
    expect(screen.showGeminiCustomInput.value).toBe(true)
    expect(screen.geminiSelectValue.value).toBe(GEMINI_CUSTOM_SENTINEL)
    expect(screen.geminiExtraLiveModels.value).toEqual(['gemini-4.5-experimental'])

    // Selecting a preset clears custom mode
    screen.onGeminiModelSelect('gemini-helium')
    expect(screen.geminiCustomMode.value).toBe(false)
    expect(screen.showGeminiCustomInput.value).toBe(false)
    expect(screen.model.value).toBe('gemini-helium')

    // Selecting Custom model keeps custom input visible even while empty and blocks empty/invalid Save
    screen.onGeminiModelSelect(GEMINI_CUSTOM_SENTINEL)
    expect(screen.geminiCustomMode.value).toBe(true)
    expect(screen.showGeminiCustomInput.value).toBe(true)
    expect(screen.geminiSelectValue.value).toBe(GEMINI_CUSTOM_SENTINEL)
    expect(screen.model.value).toBe('')
    expect(screen.geminiModelInvalid.value).toBe(true)

    await screen.save()
    expect(screen.error.value).toBe('Enter a custom Gemini model id.')
    expect(apiMock).toHaveBeenCalledTimes(3)

    screen.model.value = 'gemini bad/id'
    expect(screen.geminiModelInvalid.value).toBe(true)
    await screen.save()
    expect(screen.error.value).toMatch(/valid Gemini model id/i)
    expect(apiMock).toHaveBeenCalledTimes(3)

    // Switching away from a custom Gemini model swaps cleanly to OpenAI default
    screen.model.value = 'gemini-custom-preview'
    screen.onProviderChange('openai')
    expect(screen.provider.value).toBe('openai')
    expect(screen.model.value).toBe('gpt-4o')
    expect(screen.geminiCustomMode.value).toBe(false)

    // Switching away from a live Gemini extra (gemini-4.5-experimental) swaps cleanly to Anthropic default
    apiMock.mockResolvedValueOnce({
      source: 'live',
      models: [{ id: 'gemini-helium' }, { id: 'gemini-4.5-experimental' }],
    })
    screen.onProviderChange('gemini')
    await vi.waitUntil(() => screen.geminiExtraLiveModels.value.includes('gemini-4.5-experimental'))
    screen.onGeminiModelSelect('gemini-4.5-experimental')
    expect(screen.model.value).toBe('gemini-4.5-experimental')
    screen.onProviderChange('anthropic')
    expect(screen.provider.value).toBe('anthropic')
    expect(screen.model.value).toBe('claude-sonnet-4-5')

    // Switching away from a custom non-gemini-prefixed model entered in Gemini custom mode swaps cleanly to xAI default
    apiMock.mockResolvedValueOnce({ source: 'curated', models: [{ id: 'gemini-helium' }] })
    screen.onProviderChange('gemini')
    screen.onGeminiModelSelect(GEMINI_CUSTOM_SENTINEL)
    screen.model.value = 'tuned-model-v1'
    apiMock.mockResolvedValueOnce({ source: 'curated', models: [{ id: 'grok-4.7' }] })
    screen.onProviderChange('xai')
    expect(screen.provider.value).toBe('xai')
    expect(screen.model.value).toBe('grok-4.7')
  })
})
