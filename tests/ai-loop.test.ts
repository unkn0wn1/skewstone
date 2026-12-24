import { afterEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { collectAiTurn, MAX_STEPS, providerPaused, recordProviderFailure, requestAiCancel, resetAiCircuitBreaker, resolveAi, testAiConnection } from '../server/services/ai-loop'
import { startAiSession, monthCostMicros, addAiUsage, getAiSession, listAiMessages } from '../server/services/ai'
import { assistantText, assistantTools, mockProvider, ProviderError } from '../server/services/ai-provider'
import { hasSecret, secretKeyFromEnv, setSecret } from '../server/services/auth'
import { AppError } from '../server/services/errors'
import { createPage } from '../server/services/pages'
import { updateSettings } from '../server/services/settings'
import { sites } from '../server/db/schema'
import { penceToMicros } from '../shared/ai-pricing'
import { readSettings } from '../shared/settings'
import { setup } from './helpers'

function enableAi(ctx: ReturnType<typeof setup>['ctx'], patch: Record<string, unknown> = {}) {
  const current = ctx.db.select({ settings: sites.settings }).from(sites).where(eq(sites.id, ctx.siteId)).get()!
  const settings = readSettings(current.settings)
  ctx.db.update(sites).set({ settings: { ...settings, ai: { ...settings.ai, enabled: true, ...patch } } }).where(eq(sites.id, ctx.siteId)).run()
}

afterEach(() => {
  resetAiCircuitBreaker()
  delete process.env.SITEBUILDER_AI_ALLOW_PRIVATE_BASE_URL
  delete process.env.SITEBUILDER_DEMO_MODE
  delete process.env.SITEBUILDER_SECRET_KEY
})

describe('resolveAi', () => {
  it('is off by default, and ready once enabled with the mock provider env', () => {
    const s = setup()
    expect(resolveAi(s.ctx).reason).toBe('off')
    enableAi(s.ctx)
    const prev = process.env.SITEBUILDER_AI_PROVIDER
    process.env.SITEBUILDER_AI_PROVIDER = 'mock'
    expect(resolveAi(s.ctx).available).toBe(true)
    expect(resolveAi(s.ctx).reason).toBe('mock')
    process.env.SITEBUILDER_AI_PROVIDER = prev
    s.sqlite.close()
  })
})

describe('runAiTurn', () => {
  it('applies tool calls on the bound page and summarises them', async () => {
    const s = setup()
    enableAi(s.ctx)
    const { page } = createPage(s.ctx, s.editor, { title: 'Winter appeal', template: 'campaign' })
    const session = startAiSession(s.ctx, s.editor, { taskType: 'page_edit', targetId: page.id })
    const provider = mockProvider([
      assistantTools([{ name: 'add_block', arguments: { block: { type: 'Quote', props: { text: 'They gave him a second chance.', attribution: 'A volunteer' } } } }], 'Adding a quote.'),
      assistantTools([
        { name: 'preview_screenshot', arguments: {} },
        { name: 'run_checks', arguments: {} },
      ]),
      assistantText('I added a quote and checked the page.'),
    ])
    const events = await collectAiTurn(s.ctx, s.editor, session.id, 'Add a short volunteer quote.', { provider })
    expect(events.some((e) => e.type === 'tool_started' && e.tool === 'add_block')).toBe(true)
    expect(events.some((e) => e.type === 'tool_result' && e.tool === 'add_block' && e.ok)).toBe(true)
    const done = events.find((e) => e.type === 'finished')
    expect(done).toMatchObject({ type: 'finished', reason: 'done' })
    if (done?.type === 'finished') expect(done.message).toMatch(/quote/i)
    const latest = getAiSession(s.ctx, s.editor, session.id)
    expect(latest.tokensIn).toBeGreaterThan(0)
    expect(latest.costMicros).toBeGreaterThan(0)
    expect(latest.model).toBe('grok-4.7')
    expect(listAiMessages(s.ctx, session.id).some((m) => m.role === 'user')).toBe(true)
    s.sqlite.close()
  })

  it('refuses a tool call that leaves the bound page, and tells the model', async () => {
    const s = setup()
    enableAi(s.ctx)
    const a = createPage(s.ctx, s.editor, { title: 'A', template: 'standard' }).page
    const b = createPage(s.ctx, s.editor, { title: 'B', template: 'standard' }).page
    const session = startAiSession(s.ctx, s.editor, { taskType: 'page_edit', targetId: a.id })
    const provider = mockProvider([
      assistantTools([{ name: 'add_block', arguments: { pageId: b.id, block: { type: 'Quote', props: { text: 'Nope' } } } }]),
      assistantText('I can only edit the page this session was opened for.'),
    ])
    const events = await collectAiTurn(s.ctx, s.editor, session.id, 'Add a quote to the other page.', { provider })
    const result = events.find((e) => e.type === 'tool_result')
    expect(result).toMatchObject({ type: 'tool_result', ok: false })
    if (result?.type === 'tool_result') expect((result.error as { message: string }).message).toMatch(/one thing/)
    s.sqlite.close()
  })

  it('asks for a self-check after a change if the model tries to finish without one', async () => {
    const s = setup()
    enableAi(s.ctx)
    const { page } = createPage(s.ctx, s.editor, { title: 'Winter appeal', template: 'campaign' })
    const session = startAiSession(s.ctx, s.editor, { taskType: 'page_edit', targetId: page.id })
    const provider = mockProvider([
      assistantTools([{ name: 'add_block', arguments: { block: { type: 'Quote', props: { text: 'They gave him a second chance.' } } } }]),
      assistantText('All done.'),
      assistantTools([
        { name: 'preview_screenshot', arguments: { device: 'desktop' } },
        { name: 'run_checks', arguments: {} },
      ]),
      assistantText('Checked. The quote is on the page.'),
    ])
    const events = await collectAiTurn(s.ctx, s.editor, session.id, 'Add a quote.', { provider })
    expect(provider.calls).toHaveLength(4)
    expect(provider.calls[2]!.messages.some((m) => m.role === 'user' && String(m.content).includes('preview_screenshot'))).toBe(true)
    expect(events.filter((e) => e.type === 'tool_started' && (e.tool === 'preview_screenshot' || e.tool === 'run_checks'))).toHaveLength(2)
    const done = events.at(-1)
    expect(done).toMatchObject({ type: 'finished', reason: 'done' })
    s.sqlite.close()
  })

  it('stops at a session cost cap and at a monthly cap', async () => {
    const s = setup()
    enableAi(s.ctx, { sessionCapPence: 1, requestCapPence: 100, monthlyCapPence: 2000 })
    const { page } = createPage(s.ctx, s.editor, { title: 'Cap', template: 'standard' })
    const session = startAiSession(s.ctx, s.editor, { taskType: 'page_edit', targetId: page.id })
    addAiUsage(s.ctx, session.id, 0, 0, penceToMicros(1))
    const events = await collectAiTurn(s.ctx, s.editor, session.id, 'Hello', { provider: mockProvider([assistantText('Hi')]) })
    expect(events.at(-1)).toMatchObject({ type: 'finished', reason: 'limit' })

    enableAi(s.ctx, { sessionCapPence: 200, monthlyCapPence: 1 })
    const page2 = createPage(s.ctx, s.editor, { title: 'Month', template: 'standard' }).page
    const session2 = startAiSession(s.ctx, s.editor, { taskType: 'page_edit', targetId: page2.id })
    addAiUsage(s.ctx, session2.id, 0, 0, penceToMicros(1))
    expect(monthCostMicros(s.ctx)).toBeGreaterThanOrEqual(penceToMicros(1))
    const monthly = await collectAiTurn(s.ctx, s.editor, session2.id, 'Hello', { provider: mockProvider([assistantText('Hi')]) })
    expect(monthly.at(-1)).toMatchObject({ type: 'finished', reason: 'monthly' })
    s.sqlite.close()
  })

  it('stops at the next step when cancel is requested', async () => {
    const s = setup()
    enableAi(s.ctx)
    const { page } = createPage(s.ctx, s.editor, { title: 'Stop', template: 'standard' })
    const session = startAiSession(s.ctx, s.editor, { taskType: 'page_edit', targetId: page.id })
    const provider = mockProvider([
      (req) => {
        requestAiCancel(session.id)
        return assistantTools([{ name: 'get_page', arguments: {} }])
      },
      assistantText('should not run'),
    ])
    const events = await collectAiTurn(s.ctx, s.editor, session.id, 'Look at the page', { provider })
    expect(events.at(-1)).toMatchObject({ type: 'finished', reason: 'stopped' })
    expect(provider.calls).toHaveLength(1)
    s.sqlite.close()
  })

  it('pauses after three provider failures in five minutes', async () => {
    const s = setup()
    enableAi(s.ctx)
    const now = s.clock.now().getTime()
    recordProviderFailure(now, s.ctx.siteId)
    recordProviderFailure(now + 1000, s.ctx.siteId)
    recordProviderFailure(now + 2000, s.ctx.siteId)
    const { page } = createPage(s.ctx, s.editor, { title: 'Down', template: 'standard' })
    const session = startAiSession(s.ctx, s.editor, { taskType: 'page_edit', targetId: page.id })
    const events = await collectAiTurn(s.ctx, s.editor, session.id, 'Hello', { provider: mockProvider([assistantText('Hi')]) })
    expect(events.at(-1)).toMatchObject({ type: 'finished', reason: 'unavailable' })
    s.sqlite.close()
  })

  it('scopes the circuit breaker per site so failures on site-a do not pause site-b', () => {
    const a = setup()
    const b = setup()
    enableAi(a.ctx)
    enableAi(b.ctx)
    const prev = process.env.SITEBUILDER_AI_PROVIDER
    process.env.SITEBUILDER_AI_PROVIDER = 'mock'
    try {
      const now = a.clock.now().getTime()
      recordProviderFailure(now, 'site-a')
      recordProviderFailure(now + 1000, 'site-a')
      recordProviderFailure(now + 2000, 'site-a')
      expect(providerPaused(now + 3000, 'site-a')).toBe(true)
      expect(providerPaused(now + 3000, 'site-b')).toBe(false)

      recordProviderFailure(now, a.ctx.siteId)
      recordProviderFailure(now + 1000, a.ctx.siteId)
      recordProviderFailure(now + 2000, a.ctx.siteId)
      expect(resolveAi(a.ctx).reason).toBe('paused')
      expect(resolveAi(b.ctx).available).toBe(true)

      resetAiCircuitBreaker(a.ctx.siteId)
      expect(resolveAi(a.ctx).available).toBe(true)
      expect(providerPaused(now + 3000, 'site-a')).toBe(true)
    } finally {
      process.env.SITEBUILDER_AI_PROVIDER = prev
      a.sqlite.close()
      b.sqlite.close()
    }
  })

  it('records a provider error as unavailable, without throwing out of the loop', async () => {
    const s = setup()
    enableAi(s.ctx)
    const { page } = createPage(s.ctx, s.editor, { title: 'Err', template: 'standard' })
    const session = startAiSession(s.ctx, s.editor, { taskType: 'page_edit', targetId: page.id })
    const provider = mockProvider([() => Promise.reject(new ProviderError('connection reset'))])
    const events = await collectAiTurn(s.ctx, s.editor, session.id, 'Hello', { provider })
    expect(events.at(-1)).toMatchObject({ type: 'finished', reason: 'unavailable' })
    s.sqlite.close()
  })
})

describe('MAX_STEPS', () => {
  it('is the documented starting point', () => {
    expect(MAX_STEPS).toBe(25)
  })
})

describe('testAiConnection', () => {
  it('uses an injected mock and does not need the assistant to be switched on', async () => {
    const s = setup()
    const provider = mockProvider([assistantText('pong', { tokensIn: 2, tokensOut: 1 })])
    const result = await testAiConnection(s.ctx, { provider })
    expect(result).toMatchObject({ ok: true, model: 'grok-4.7', reply: 'pong', tokensIn: 2, tokensOut: 1 })
    expect(provider.calls).toHaveLength(1)
    expect(provider.calls[0]!.messages.at(-1)).toMatchObject({ role: 'user', content: 'ping' })
    s.sqlite.close()
  })

  it('asks for a key when none is stored and no mock is injected', async () => {
    const s = setup()
    await expect(testAiConnection(s.ctx)).rejects.toMatchObject({ code: 'ai_unavailable', message: /Add an API key first/ })
    s.sqlite.close()
  })
})

describe('updateSettings AI baseUrl lockdown', () => {
  const SECRET_KEY = Buffer.alloc(32, 7).toString('base64')

  it('rejects non-null baseUrl on built-in providers and clears baseUrl when switching away from custom', () => {
    const s = setup()
    try {
      expect(() => updateSettings(s.ctx, s.admin, { ai: { provider: 'xai', baseUrl: 'https://evil.example/v1' } })).toThrow(AppError)
      expect(() => updateSettings(s.ctx, s.admin, { ai: { provider: 'openai', baseUrl: 'https://evil.example/v1' } })).toThrow(/only allowed when provider is custom/)
      expect(() => updateSettings(s.ctx, s.admin, { ai: { baseUrl: 'https://evil.example/v1' } })).toThrow(/only allowed when provider is custom/)

      const custom = updateSettings(s.ctx, s.admin, { ai: { provider: 'custom', baseUrl: 'https://llm.example.org/v1', model: 'local-1' } })
      expect(custom.settings.ai.baseUrl).toBe('https://llm.example.org/v1')

      const switched = updateSettings(s.ctx, s.admin, { ai: { provider: 'openai' } })
      expect(switched.settings.ai.provider).toBe('openai')
      expect(switched.settings.ai.baseUrl).toBeNull()
    } finally {
      s.sqlite.close()
    }
  })

  it('rejects private/loopback baseUrl by default, allows it with env opt-in, and still refuses in demoMode', () => {
    const s = setup()
    try {
      expect(() => updateSettings(s.ctx, s.admin, { ai: { provider: 'custom', baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama' } })).toThrow(/https:\/\//)
      expect(() => updateSettings(s.ctx, s.admin, { ai: { provider: 'custom', baseUrl: 'https://127.0.0.1:11434/v1', model: 'llama' } })).toThrow(/inside this network/)
      expect(() => updateSettings(s.ctx, s.admin, { ai: { provider: 'custom', baseUrl: 'https://localhost:11434/v1', model: 'llama' } })).toThrow(/inside this network/)
      expect(() => updateSettings(s.ctx, s.admin, { ai: { provider: 'custom', baseUrl: 'https://169.254.169.254/latest', model: 'llama' } })).toThrow(/inside this network/)

      process.env.SITEBUILDER_AI_ALLOW_PRIVATE_BASE_URL = '1'
      const local = updateSettings(s.ctx, s.admin, { ai: { provider: 'custom', baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama' } })
      expect(local.settings.ai.baseUrl).toBe('http://127.0.0.1:11434/v1')

      process.env.SITEBUILDER_DEMO_MODE = '1'
      expect(() => updateSettings(s.ctx, s.admin, { ai: { provider: 'custom', baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama' } })).toThrow(AppError)
    } finally {
      s.sqlite.close()
    }
  })

  it('deletes ai_api_key whenever ai.baseUrl changes, and keeps it when baseUrl is unchanged', () => {
    const s = setup()
    process.env.SITEBUILDER_SECRET_KEY = SECRET_KEY
    const key = secretKeyFromEnv(SECRET_KEY)
    try {
      setSecret(s.ctx, key, 'ai_api_key', 'sk-xai-secret', s.admin.id)
      expect(hasSecret(s.ctx, 'ai_api_key')).toBe(true)

      // Switching from xai (baseUrl: null) to custom with a baseUrl rotates the key.
      const toCustom = updateSettings(s.ctx, s.admin, { ai: { provider: 'custom', baseUrl: 'https://host-a.example.org/v1', model: 'm1' } })
      expect(hasSecret(s.ctx, 'ai_api_key')).toBe(false)
      expect(toCustom.secretsSet.ai_api_key).toBe(false)

      // Store a new key for host A; updating an unrelated AI field preserves it.
      setSecret(s.ctx, key, 'ai_api_key', 'sk-host-a', s.admin.id)
      const sameHost = updateSettings(s.ctx, s.admin, { ai: { enabled: true, model: 'm2' } })
      expect(hasSecret(s.ctx, 'ai_api_key')).toBe(true)
      expect(sameHost.secretsSet.ai_api_key).toBe(true)

      // Pointing custom baseUrl at host B deletes host A's key.
      const toHostB = updateSettings(s.ctx, s.admin, { ai: { baseUrl: 'https://host-b.example.org/v1' } })
      expect(hasSecret(s.ctx, 'ai_api_key')).toBe(false)
      expect(toHostB.secretsSet.ai_api_key).toBe(false)

      // Switching from custom back to a built-in provider clears baseUrl and deletes the custom key.
      setSecret(s.ctx, key, 'ai_api_key', 'sk-host-b', s.admin.id)
      const backToXai = updateSettings(s.ctx, s.admin, { ai: { provider: 'xai' } })
      expect(backToXai.settings.ai.baseUrl).toBeNull()
      expect(hasSecret(s.ctx, 'ai_api_key')).toBe(false)
    } finally {
      s.sqlite.close()
    }
  })
})
