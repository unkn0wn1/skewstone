import { afterEach, describe, expect, it, vi } from 'vitest'
import { builderCsp, stampScriptNonces } from '../server/utils/builder-csp'

vi.mock('nitropack/runtime', () => ({
  defineNitroPlugin: (fn: unknown) => fn,
}))

type RenderHook = (
  response: { body?: unknown; headers?: Record<string, unknown> },
  context: { event: { path?: string; context: Record<string, unknown> } },
) => Promise<void>

async function loadRenderHook(): Promise<RenderHook> {
  let registered: RenderHook | undefined
  const plugin = (await import('../server/plugins/03.builder-csp')).default as unknown as (nitro: {
    hooks: { hook: (name: string, fn: RenderHook) => void }
  }) => void
  plugin({
    hooks: {
      hook(name, fn) {
        if (name === 'render:response') registered = fn
      },
    },
  })
  if (!registered) throw new Error('render:response hook was not registered')
  return registered
}

describe('builder CSP', () => {
  const prevNodeEnv = process.env.NODE_ENV

  afterEach(() => {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = prevNodeEnv
  })

  it('stamps a nonce onto script tags and builds the production policy', () => {
    const nonce = 'abc+/=de'
    const html = stampScriptNonces(
      '<script>var x=1</script><SCRIPT type="module" src="/_nuxt/a.js"></SCRIPT><script nonce="keep">2</script>',
      nonce,
    )
    expect(html).toBe(
      `<script nonce="${nonce}">var x=1</script><script nonce="${nonce}" type="module" src="/_nuxt/a.js"></SCRIPT><script nonce="keep">2</script>`,
    )
    const csp = builderCsp(nonce)
    expect(csp).toBe(
      `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com`,
    )
    const demo = builderCsp(nonce, { turnstile: true })
    expect(demo).toContain("script-src 'self' 'nonce-abc+/=de' https://challenges.cloudflare.com")
    expect(demo).toContain("frame-src 'self' https://challenges.cloudflare.com")
    expect(demo).toContain("connect-src 'self' https://challenges.cloudflare.com")
    expect(demo).not.toBe(csp)
    const forms = builderCsp(nonce, { previewFrames: true })
    expect(forms).toContain("frame-src 'self' https:")
    expect(forms).toContain("script-src 'self' 'nonce-abc+/=de'")
    expect(forms).not.toContain('https://player.vimeo.com')
    expect(forms).not.toBe(csp)
  })

  it('uses sitePagePath on multisite-rewritten requests so /s/<slug>/forms gets preview frame-src', async () => {
    process.env.NODE_ENV = 'production'
    const hook = await loadRenderHook()

    const renderFor = async (path: string, sitePagePath?: string) => {
      const response: { body: string; headers: Record<string, unknown> } = {
        body: '<html><head><script src="/_nuxt/app.js"></script></head></html>',
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }
      await hook(response, {
        event: { path, context: sitePagePath !== undefined ? { sitePagePath } : {} },
      })
      return String(response.headers['content-security-policy'] ?? '')
    }

    expect(await renderFor('/forms')).toContain("frame-src 'self' https:")
    expect(await renderFor('/pages')).toContain("frame-src 'self';")
    expect(await renderFor('/pages', '/forms')).toContain("frame-src 'self' https:")
    expect(await renderFor('/pages', '/forms/123')).toContain("frame-src 'self' https:")
    expect(await renderFor('/pages', '/pages')).toContain("frame-src 'self';")
    expect(await renderFor('/pages', '/')).toContain("frame-src 'self';")
  })
})
