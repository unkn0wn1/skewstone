import { randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sites } from '../server/db/schema'
import { geminiProvider, geminiThinkingConfig, sanitizeGeminiSchema, validateGeminiModelId } from '../server/services/ai-gemini'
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
  it('resolves Gemini defaults, filters non-chat Gemini models, and estimates pricing', () => {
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

    const merged = selectGeminiModels(['models/gemini-4-carbon', 'models/gemini-helium', 'models/gemini-9-preview', 'models/gemini-embedding-001'], 'my-custom-gemini')
    expect(merged).toEqual(['gemini-helium', 'gemini-4-carbon', 'gemini-9-preview', 'my-custom-gemini'])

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

  it('sends x-goog-api-key header only (never ?key=), uses redirect error, omits empty tool parameters, handles vision, filters thoughts and preserves thoughtSignature', async () => {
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
                    { functionCall: { name: 'get_page', args: {} }, thoughtSignature: 'sig-xyz-999' },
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
      { id: 'call_1', name: 'get_page', arguments: '{}', thoughtSignature: 'sig-xyz-999' },
    ])
    expect(result.usage).toEqual({ tokensIn: 120, tokensOut: 75 })
  })

  it('round-trips thoughtSignature on multi-step tool turns and handles safety/thought-only errors without leaking the API key', async () => {
    const sentBodies: Record<string, any>[] = []
    let turn = 0
    const provider = geminiProvider({
      apiKey: 'AIza-do-not-leak',
      fetch: async (_url, init) => {
        sentBodies.push(JSON.parse(String(init?.body)))
        turn += 1
        if (turn === 1) {
          return new Response(
            JSON.stringify({
              candidates: [{
                finishReason: 'STOP',
                content: {
                  role: 'model',
                  parts: [{ functionCall: { name: 'get_page', args: {} }, thoughtSignature: 'sig-roundtrip-1' }],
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
      const events = await collectAiTurn(s.ctx, s.admin, session.id, 'Read this page', { provider })
      expect(events.some((e) => e.type === 'finished' && e.reason === 'done')).toBe(true)
      const secondTurnContents = sentBodies[1]?.contents as Array<{ role: string; parts: Array<Record<string, unknown>> }>
      const modelTurn = secondTurnContents.find((c) => c.role === 'model')
      expect(modelTurn?.parts[0]).toMatchObject({
        functionCall: { name: 'get_page', args: {} },
        thoughtSignature: 'sig-roundtrip-1',
      })
    } finally {
      s.sqlite.close()
    }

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

    const leakingError = geminiProvider({
      apiKey: 'AIza-do-not-leak',
      fetch: async () => new Response(JSON.stringify({ error: { message: 'Key AIza-do-not-leak is invalid' } }), { status: 403 }),
    })
    await expect(leakingError.complete({ model: 'gemini-helium', messages: [{ role: 'user', content: 'hi' }] })).rejects.toSatisfy(
      (err: unknown) => err instanceof ProviderError && !err.message.includes('AIza-do-not-leak'),
    )
  })
})

describe('listGeminiModels, resolveProvider and testAiConnection', () => {
  function configureGemini(s: ReturnType<typeof setup>, withKey = true) {
    const prev = process.env.SITEBUILDER_SECRET_KEY
    process.env.SITEBUILDER_SECRET_KEY = KEY
    const row = s.ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, s.ctx.siteId)).get()!
    const settings = readSettings(row.settings)
    s.ctx.db.update(sites).set({ settings: { ...settings, ai: { ...settings.ai, enabled: true, provider: 'gemini', model: 'gemini-helium' } } }).where(eq(sites.id, s.ctx.siteId)).run()
    if (withKey) setSecret(s.ctx, secretKeyFromEnv(KEY), 'ai_api_key', 'AIza-live-key', s.admin.id)
    return () => {
      if (prev === undefined) delete process.env.SITEBUILDER_SECRET_KEY
      else process.env.SITEBUILDER_SECRET_KEY = prev
    }
  }

  it('lists and filters Gemini models using x-goog-api-key and falls back to curated when key is missing', async () => {
    const s = setup()
    const restore = configureGemini(s, false)
    try {
      const noKey = await listGeminiModels(s.ctx)
      expect(noKey).toEqual({ source: 'curated', models: CURATED_GEMINI_MODELS.map((id) => ({ id })) })
    } finally {
      restore()
      s.sqlite.close()
    }

    const s2 = setup()
    const restore2 = configureGemini(s2, true)
    try {
      const live = await listAiModels(s2.ctx, {
        provider: 'gemini',
        fetch: async (url, init) => {
          expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models')
          expect(init?.redirect).toBe('error')
          expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('AIza-live-key')
          return new Response(
            JSON.stringify({
              models: [
                { name: 'models/gemini-helium', supportedGenerationMethods: ['generateContent'] },
                { name: 'models/gemini-4.5-experimental', supportedGenerationMethods: ['generateContent'] },
                { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
                { name: 'models/gemini-2.5-flash-tts', supportedGenerationMethods: ['generateContent'] },
                { name: 'models/imagen-4.0', supportedGenerationMethods: ['generateContent'] },
                { name: 'models/gemini-no-gen', supportedGenerationMethods: ['countTokens'] },
              ],
            }),
            { status: 200 },
          )
        },
      })
      expect(live.source).toBe('live')
      expect(live.models.map((m) => m.id)).toContain('gemini-helium')
      expect(live.models.map((m) => m.id)).toContain('gemini-4.5-experimental')
      expect(live.models.map((m) => m.id)).not.toContain('gemini-embedding-001')
      expect(live.models.map((m) => m.id)).not.toContain('gemini-2.5-flash-tts')
      expect(live.models.map((m) => m.id)).not.toContain('gemini-no-gen')

      // resolveProvider wires gemini to native geminiProvider and testAiConnection succeeds
      const resolved = resolveAi(s2.ctx)
      expect(resolved.settings.provider).toBe('gemini')
      expect(resolveProvider(s2.ctx, resolved)).toBeTruthy()
      const ping = await testAiConnection(s2.ctx, {
        provider: geminiProvider({
          apiKey: 'AIza-live-key',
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
  it('switches to Gemini, loads live models, and auto-selects custom mode for unknown saved models', async () => {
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
        models: [{ id: 'gemini-helium' }, { id: 'gemini-4.5-preview' }],
      })
      .mockResolvedValueOnce({ available: true, caps: { monthUsedPence: 0 } })

    const screen = useAiSettings()
    await screen.load()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/ai/models?provider=gemini')
    expect(screen.provider.value).toBe('gemini')
    expect(screen.geminiCustomMode.value).toBe(true)
    expect(screen.geminiSelectValue.value).toBe(GEMINI_CUSTOM_SENTINEL)
    expect(screen.geminiExtraLiveModels.value).toEqual(['gemini-4.5-preview'])

    screen.onGeminiModelSelect('gemini-helium')
    expect(screen.geminiCustomMode.value).toBe(false)
    expect(screen.model.value).toBe('gemini-helium')

    screen.onGeminiModelSelect(GEMINI_CUSTOM_SENTINEL)
    expect(screen.geminiCustomMode.value).toBe(true)
    expect(screen.model.value).toBe('')

    screen.model.value = 'gemini-helium'
    screen.onProviderChange('openai')
    expect(screen.provider.value).toBe('openai')
    expect(screen.model.value).toBe('gpt-4o')
  })
})
