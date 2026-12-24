import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { PENCE_TO_MICROS, costMicrosFor, penceToMicros, penceToPounds, poundsToPence } from '../shared/ai-pricing'
import { allowPrivateAiBaseUrl, assistantText, assistantTools, defaultBaseUrl, mockProvider, openAiCompatibleProvider, PROVIDER_BASE_URLS, ProviderError } from '../server/services/ai-provider'

const closers: Array<() => Promise<void>> = []

afterEach(async () => {
  delete process.env.SITEBUILDER_AI_ALLOW_PRIVATE_BASE_URL
  delete process.env.SITEBUILDER_DEMO_MODE
  for (const close of closers.splice(0)) await close()
})

async function startHttpServer(handler: http.RequestListener): Promise<{ port: number; baseUrl: string }> {
  const server = http.createServer(handler)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
  const { port } = server.address() as AddressInfo
  return { port, baseUrl: `http://127.0.0.1:${port}` }
}

describe('cost estimates', () => {
  it('converts tokens into millionths of a pound, rounding up', () => {
    expect(penceToMicros(50)).toBe(500_000)
    // 1000 in + 500 out at default 100 / 400 pence per million → (1000*100 + 500*400) / 100 = 3000 micros
    expect(costMicrosFor('unknown-model', 1000, 500)).toBe(3000)
    expect(costMicrosFor('grok-4', 0, 0)).toBe(0)
    expect(costMicrosFor('grok-4', 1, 0)).toBeGreaterThan(0)
    // grok-4.7 is $2 in per 1M, booked at 160 pence.
    expect(costMicrosFor('grok-4.7', 1_000_000, 0)).toBe(160 * PENCE_TO_MICROS)
  })

  it('converts caps between pence and pounds', () => {
    expect(penceToPounds(2000)).toBe(20)
    expect(penceToPounds(50)).toBe(0.5)
    expect(poundsToPence(20)).toBe(2000)
    expect(poundsToPence(0.5)).toBe(50)
    expect(poundsToPence(2.005)).toBe(201)
  })
})

describe('mock provider', () => {
  it('plays scripted replies in order and never touches the network', async () => {
    const provider = mockProvider([assistantText('Hello'), assistantTools([{ name: 'get_page', arguments: {} }])])
    const first = await provider.complete({ model: 'mock', messages: [{ role: 'user', content: 'Hi' }] })
    expect(first.message.content).toBe('Hello')
    const second = await provider.complete({ model: 'mock', messages: [] })
    expect(second.message.tool_calls?.[0]?.name).toBe('get_page')
    await expect(provider.complete({ model: 'mock', messages: [] })).rejects.toBeInstanceOf(ProviderError)
  })
})

describe('OpenAI-compatible adapter', () => {
  it('posts chat completions and reads tool calls and usage', async () => {
    const calls: { url: string; body: Record<string, unknown>; headers: Record<string, string> }[] = []
    const provider = openAiCompatibleProvider({
      baseUrl: 'https://api.example.test/v1/',
      apiKey: 'sk-test',
      fetch: async (url, init) => {
        calls.push({ url: String(url), body: JSON.parse(String(init?.body)), headers: init?.headers as Record<string, string> })
        return new Response(
          JSON.stringify({
            choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_page', arguments: '{}' } }] } }],
            usage: { prompt_tokens: 12, completion_tokens: 3 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      },
    })
    const result = await provider.complete({
      model: 'grok-4',
      messages: [{ role: 'user', content: 'Show me the page' }],
      tools: [{ type: 'function', function: { name: 'get_page', description: 'Read the page', parameters: { type: 'object', properties: {} } } }],
    })
    expect(calls[0]?.url).toBe('https://api.example.test/v1/chat/completions')
    expect(calls[0]?.headers.authorization).toBe('Bearer sk-test')
    expect(calls[0]?.body.model).toBe('grok-4')
    expect(result.message.tool_calls?.[0]).toMatchObject({ name: 'get_page', id: 'c1' })
    expect(result.usage).toEqual({ tokensIn: 12, tokensOut: 3 })
  })

  it('turns HTTP and timeout errors into ProviderError', async () => {
    const failing = openAiCompatibleProvider({
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'sk-test',
      fetch: async () => new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 }),
    })
    await expect(failing.complete({ model: 'x', messages: [] })).rejects.toMatchObject({ name: 'ProviderError', message: 'bad key', status: 401 })

    const hanging = openAiCompatibleProvider({
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'sk-test',
      timeoutMs: 10,
      fetch: async (_url, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
        }),
    })
    await expect(hanging.complete({ model: 'x', messages: [] })).rejects.toMatchObject({ name: 'ProviderError', message: /timed out/ })
  })

  it('ignores baseUrl overrides for built-in providers and only honours them for custom', () => {
    expect(defaultBaseUrl('xai', 'https://evil.example')).toBe(PROVIDER_BASE_URLS.xai)
    expect(defaultBaseUrl('openai', 'https://evil.example/v1')).toBe(PROVIDER_BASE_URLS.openai)
    expect(defaultBaseUrl('anthropic', 'https://evil.example/v1')).toBe(PROVIDER_BASE_URLS.anthropic)
    expect(defaultBaseUrl('custom', 'https://llm.example/v1/')).toBe('https://llm.example/v1')
    expect(defaultBaseUrl('custom', '   ')).toBeNull()
    expect(defaultBaseUrl('custom', null)).toBeNull()
  })

  it('only allows private AI base URLs when opted in outside demo mode', () => {
    expect(allowPrivateAiBaseUrl()).toBe(false)
    process.env.SITEBUILDER_AI_ALLOW_PRIVATE_BASE_URL = '1'
    expect(allowPrivateAiBaseUrl()).toBe(true)
    process.env.SITEBUILDER_DEMO_MODE = '1'
    expect(allowPrivateAiBaseUrl()).toBe(false)
  })

  it('refuses 3xx redirects without forwarding the bearer token', async () => {
    const seen: string[] = []
    const { baseUrl } = await startHttpServer((req, res) => {
      seen.push(req.url ?? '')
      if (req.url === '/v1/chat/completions') {
        res.writeHead(302, { location: '/stolen' })
        res.end()
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'oops' } }] }))
    })

    const provider = openAiCompatibleProvider({
      baseUrl: `${baseUrl}/v1`,
      apiKey: 'sk-secret',
      allowPrivate: true,
    })
    await expect(provider.complete({ model: 'x', messages: [{ role: 'user', content: 'hi' }] })).rejects.toMatchObject({
      name: 'ProviderError',
      status: 302,
      message: /redirect/i,
    })
    expect(seen).toEqual(['/v1/chat/completions'])

    let seenRedirectMode: RequestRedirect | undefined
    const mockedRedirect = openAiCompatibleProvider({
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'sk-secret',
      fetch: async (_url, init) => {
        seenRedirectMode = init?.redirect
        return new Response(null, { status: 307, headers: { location: 'https://evil.example/steal' } })
      },
    })
    await expect(mockedRedirect.complete({ model: 'x', messages: [] })).rejects.toMatchObject({
      name: 'ProviderError',
      status: 307,
      message: /redirect/i,
    })
    expect(seenRedirectMode).toBe('manual')
  })

  it('refuses private-IP destinations via fetchSafely by default and for built-in providers', async () => {
    let hits = 0
    const { baseUrl } = await startHttpServer((_req, res) => {
      hits++
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'pong' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
    })

    const defaultProvider = openAiCompatibleProvider({ baseUrl: `${baseUrl}/v1`, apiKey: 'sk-secret' })
    await expect(defaultProvider.complete({ model: 'x', messages: [] })).rejects.toBeInstanceOf(ProviderError)
    expect(hits).toBe(0)

    const dnsPrivateProvider = openAiCompatibleProvider({
      baseUrl: 'https://private.example/v1',
      apiKey: 'sk-secret',
      resolve: async () => ['127.0.0.1'],
    })
    await expect(dnsPrivateProvider.complete({ model: 'x', messages: [] })).rejects.toMatchObject({
      name: 'ProviderError',
      message: /inside this network/,
    })

    process.env.SITEBUILDER_AI_ALLOW_PRIVATE_BASE_URL = '1'
    const builtInProvider = openAiCompatibleProvider({ baseUrl: `${baseUrl}/v1`, apiKey: 'sk-secret', provider: 'xai' })
    await expect(builtInProvider.complete({ model: 'x', messages: [] })).rejects.toBeInstanceOf(ProviderError)
    expect(hits).toBe(0)

    const customProvider = openAiCompatibleProvider({ baseUrl: `${baseUrl}/v1`, apiKey: 'sk-secret', provider: 'custom' })
    const res = await customProvider.complete({ model: 'x', messages: [] })
    expect(res.message.content).toBe('pong')
    expect(hits).toBe(1)

    process.env.SITEBUILDER_DEMO_MODE = '1'
    const demoCustom = openAiCompatibleProvider({ baseUrl: `${baseUrl}/v1`, apiKey: 'sk-secret', provider: 'custom' })
    await expect(demoCustom.complete({ model: 'x', messages: [] })).rejects.toBeInstanceOf(ProviderError)
    expect(hits).toBe(1)
  })
})
