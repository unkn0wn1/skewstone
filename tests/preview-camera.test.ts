// The screenshot camera fulfills this site's media and the builder's scripts, and refuses everything else.
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AppError } from '../server/services/errors'
import { HERO_JS } from '../server/theme/default'
import { answerPreviewRequest, CAPTURE_IMAGE_WAIT_MS, photographDraft, prepareCaptureHtml, PREVIEW_CAMERA_ORIGIN, type PreviewCameraScope } from '../server/services/preview-camera'
import { renderDraftPreview } from '../server/services/draft-preview'
import { emptyPageDoc } from '../shared/page'
import { setup } from './helpers'

const ID = 'med_00000000000000000000000001'
const OTHER = 'med_00000000000000000000000002'
const PREFIX = '/api/v1/preview/media/'
const HARBOUR = '/api/v1/s/harbour/preview/media/'
const OTHER_SITE = '/api/v1/s/other/preview/media/'

function siteDir(name: string): string {
  const root = join(tmpdir(), `sb-camera-${name}-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  mkdirSync(join(root, 'renditions'), { recursive: true })
  return root
}

function put(dir: string, name: string, bytes: string): string {
  const path = join(dir, 'renditions', name)
  writeFileSync(path, bytes)
  return path
}

function scope(mediaDir: string, mediaPrefix = PREFIX): PreviewCameraScope {
  return { mediaDir, mediaPrefix }
}

function answer(urlPath: string, assets: PreviewCameraScope) {
  return answerPreviewRequest(`${PREVIEW_CAMERA_ORIGIN}${urlPath}`, assets)
}

describe('preview camera requests', () => {
  it('serves this site’s images, in the sizes and formats the renderer emits, and an uploaded font', () => {
    const dir = siteDir('own')
    const names = [`${ID}-320.webp`, `${ID}-640.avif`, `${ID}-16x9-960.webp`, `${ID}.svg`, `${ID}.woff2`, `${ID}.mp4`, `${ID}.webm`]
    for (const name of names) put(dir, name, `bytes:${name}`)
    const assets = scope(dir)
    for (const name of names) {
      const got = answer(`${PREFIX}${name}`, assets)
      expect(got.kind, name).toBe('body')
      if (got.kind !== 'body') continue
      expect(got.body.toString()).toBe(`bytes:${name}`)
    }
    const svg = answer(`${PREFIX}${ID}.svg`, assets)
    expect(svg.kind).toBe('body')
    if (svg.kind === 'body') expect(svg.headers?.['content-security-policy']).toContain("default-src 'none'")
    const font = answer(`${PREFIX}${ID}.woff2`, assets)
    expect(font.kind).toBe('body')
    if (font.kind === 'body') expect(font.contentType).toBe('font/woff2')
  })

  it('serves the builder’s preview scripts and a hosted font, and the page itself', () => {
    const assets = scope(siteDir('scripts'))
    const hero = answer('/api/v1/preview/assets/hero.js', assets)
    expect(hero.kind).toBe('body')
    if (hero.kind === 'body') expect(hero.body).toBe(HERO_JS)
    const hosted = answer('/fonts/inter-latin-400-normal.woff2', assets)
    expect(hosted.kind).toBe('body')
    if (hosted.kind === 'body') expect(hosted.contentType).toBe('font/woff2')
    expect(answer('/', assets).kind).toBe('document')
    expect(answer('/api/v1/preview/assets/nope.js', assets).kind).toBe('abort')
    expect(answer('/fonts/not-a-real-font.woff2', assets).kind).toBe('abort')
  })

  it('refuses other paths, another site, a climb out of renditions, and anything off this origin', () => {
    const own = siteDir('a')
    const other = siteDir('b')
    put(own, `${ID}-320.webp`, 'own-photo')
    put(other, `${OTHER}-320.webp`, 'other-photo')
    const link = `${ID}-960.webp`
    symlinkSync(join(other, 'renditions', `${OTHER}-320.webp`), join(own, 'renditions', link))
    const assets = scope(own, HARBOUR)

    expect(answer(`${HARBOUR}${ID}-320.webp`, assets).kind).toBe('body')
    expect(answer(`${OTHER_SITE}${ID}-320.webp`, assets).kind).toBe('abort')
    expect(answer(`${PREFIX}${ID}-320.webp`, assets).kind).toBe('abort')
    expect(answer(`${HARBOUR}${OTHER}-320.webp`, assets).kind).toBe('abort')
    expect(answer(`${HARBOUR}${link}`, assets).kind).toBe('abort')
    expect(answer('/api/v1/preview/media/../../etc/passwd', assets).kind).toBe('abort')
    expect(answer(`/api/v1/preview/media/${ID}-320.webp/../../secret`, assets).kind).toBe('abort')
    expect(answerPreviewRequest(`https://example.test${HARBOUR}${ID}-320.webp`, assets).kind).toBe('abort')
    expect(answer('/analytics.js', assets).kind).toBe('abort')
    expect(answer('/media/' + `${ID}.woff2`, assets).kind).toBe('abort')
  })

  it('serves every photo address a draft page render emits, and not another site’s copy of the same name', async () => {
    const s = setup()
    const dir = siteDir('rendered')
    const doc = emptyPageDoc('Photos')
    doc.blocks = [{ id: 'b_ti000001', type: 'TextAndImage', v: 1, props: { heading: 'Real', content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }, image: { media: ID, alt: 'A dog' } } }]
    const { html } = await renderDraftPreview(s.ctx, doc)
    const urls = [...html.matchAll(/\/api\/v1\/preview\/media\/[^"'\s),]+/g)].map((match) => match[0]!)
    expect(urls.length).toBeGreaterThan(0)
    for (const url of urls) {
      const name = url.slice(PREFIX.length)
      put(dir, name, `rendered:${name}`)
    }
    const assets = scope(dir)
    for (const url of urls) {
      const got = answer(url, assets)
      expect(got.kind, url).toBe('body')
      if (got.kind === 'body') expect(got.body.toString()).toBe(`rendered:${url.slice(PREFIX.length)}`)
      expect(answer(url.replace(PREFIX, OTHER_SITE), assets).kind).toBe('abort')
    }
  })

  it('forces lazy images to load before the picture is taken', () => {
    const html = '<picture><source type="image/webp" srcset="/a.webp"><img src="/a.webp" alt="A dog" width="1280" height="720" loading="lazy" decoding="async"></picture><img src="/b.webp" alt="Already" loading="eager"><img src="/c.webp" alt="Quoted" loading=\'lazy\'>'
    const ready = prepareCaptureHtml(html)
    expect(ready).not.toContain('loading="lazy"')
    expect(ready).not.toContain("loading='lazy'")
    expect(ready.match(/loading="eager"/g)).toHaveLength(3)
    expect(ready).toContain('alt="A dog"')
    expect(ready).toContain('srcset="/a.webp"')
    expect(ready).toContain('decoding="async"')
    expect(prepareCaptureHtml('<p>No photo</p>')).toBe('<p>No photo</p>')
  })

  it('serves the prepared page and waits a bounded time for photos', async () => {
    let fulfilled = ''
    const evaluated: string[] = []
    let viewport: { width: number; height: number } | undefined
    const html = '<html><body><img src="/a.webp" alt="A dog" loading="lazy"></body></html>'
    await photographDraft(html, 800, scope(siteDir('eager')), async () => ({
      async newPage() {
        return {
          async route(_pattern: string, handler: (route: { request(): { url(): string }; abort(): Promise<void>; fulfill(opts: { body: string | Buffer }): Promise<void> }) => Promise<void>) {
            await handler({
              request: () => ({ url: () => `${PREVIEW_CAMERA_ORIGIN}/` }),
              abort: async () => undefined,
              fulfill: async (opts) => {
                fulfilled = String(opts.body)
              },
            })
          },
          async goto() {},
          async evaluate(fn: unknown) {
            evaluated.push(String(fn))
            return String(fn).includes('scrollHeight') ? 2400 : undefined
          },
          async setViewportSize(size: { width: number; height: number }) {
            viewport = size
          },
          async screenshot() {
            return new Uint8Array([137, 80, 78, 71])
          },
        }
      },
      async close() {},
    }))
    expect(fulfilled).toContain('loading="eager"')
    expect(fulfilled).not.toContain('loading="lazy"')
    expect(viewport).toEqual({ width: 800, height: 2400 })
    const wait = evaluated.find((fn) => fn.includes(String(CAPTURE_IMAGE_WAIT_MS)))
    expect(wait).toBeTruthy()
    expect(wait).toContain("img.loading = 'eager'")
    expect(wait).toContain('img.decode()')
    expect(wait).toContain('naturalWidth')
    expect(wait).toContain('document.fonts.ready')
  })

  it('maps a browser that will not launch to invalid_state', async () => {
    const assets = scope(siteDir('launch'))
    await expect(photographDraft('<html></html>', 800, assets, async () => {
      throw new Error('browserType.launch: Executable doesn\'t exist\nChromium was not installed.')
    })).rejects.toMatchObject({
      code: 'invalid_state',
      message: 'The draft could not be photographed. browserType.launch: Executable doesn\'t exist',
    })
    await expect(photographDraft('<html></html>', 800, assets, async () => {
      throw new AppError('not_found', 'That file wasn\'t found.')
    })).rejects.toMatchObject({ code: 'not_found', message: 'That file wasn\'t found.' })
  })
})
