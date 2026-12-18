// Draft previews on a second site point photos at that site's own preview media route, and that route serves only
// that site's files to people who may read its pages.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { emptyPageDoc } from '../../shared/page'
import { richTextFromParagraphs } from '../../shared/richtext'
import { Client } from './client'
import { acceptInvite, inviteToHarbour, startMultisite, type Multisite } from './multisite-fixture'
import { PASSWORD } from './server'

let m: Multisite
let firstSlug = ''
let harbourEditor: Client

async function upload(c: Client, site: string, colour: string): Promise<{ id: string; name: string; bytes: Buffer }> {
  const png = await sharp({ create: { width: 800, height: 500, channels: 3, background: colour } }).png().toBuffer()
  const form = new FormData()
  form.append('file', new Blob([png], { type: 'image/png' }), `${colour.slice(1)}.png`)
  form.append('reason', 'Uploaded a photo for the preview test')
  form.append('alt', 'A plain colour')
  const up = await c.req('POST', `${site}/media`, undefined, { form })
  if (up.status !== 200) throw new Error('upload: ' + up.status + ' ' + JSON.stringify(up.body))
  const id = up.body.results[0].media.media_id as string
  const end = Date.now() + 20_000
  let item = await c.get(`${site}/media/${id}`)
  while (item.body.media.status === 'processing' && Date.now() <= end) {
    await new Promise((r) => setTimeout(r, 150))
    item = await c.get(`${site}/media/${id}`)
  }
  const name = item.body.renditions.find((n: string) => n.endsWith('-640.webp')) as string
  const file = await c.get(`${site}/media/${id}/files/${name}`)
  return { id, name, bytes: Buffer.from(file.body as ArrayBuffer) }
}

function photoDoc(media: string) {
  const doc = emptyPageDoc('Photo')
  doc.blocks = [{ id: 'b_ti000001', type: 'TextAndImage', v: 1, props: { heading: 'Photo', content: richTextFromParagraphs(['x']), image: { media, alt: 'A colour' } } }] as typeof doc.blocks
  return doc
}

async function previewImageUrls(c: Client, site: string, media: string): Promise<string[]> {
  const r = await c.post(`${site}/preview/render`, { doc: photoDoc(media) })
  expect(r.status).toBe(200)
  return [...String(r.body.html).matchAll(/["'(\s,](\/api\/v1\/(?:s\/[a-z0-9-]+\/)?preview\/media\/[^"'()\s,]+)/g)].map((x) => x[1]!)
}

let harbour: { id: string; name: string; bytes: Buffer }
let first: { id: string; name: string; bytes: Buffer }

beforeAll(async () => {
  m = await startMultisite()
  const sites = await m.op.get('/sites')
  firstSlug = sites.body.sites.map((s: { slug: string }) => s.slug).find((s: string) => s !== 'harbour')!
  harbour = await upload(m.op, '/s/harbour', '#c33')
  // Name the first site. A short address would be Harbour, the site this session just opened.
  first = await upload(m.op, `/s/${firstSlug}`, '#36c')
  const invited = await inviteToHarbour(m, 'harbour-editor@example.org', 'designer')
  expect((await acceptInvite(m, invited.token)).status).toBe(200)
  harbourEditor = new Client(m.server.baseUrl)
  await harbourEditor.login('harbour-editor@example.org', PASSWORD)
}, 90_000)

afterAll(async () => {
  await m?.server.stop()
})

describe('preview media on a second site', () => {
  it('stores the second site\'s photo under its own site folder', () => {
    const sites = readdirSync(join(m.server.dir, 'sites'))
    expect(sites.length).toBeGreaterThan(0)
    const found = sites.some((s) => {
      try { return readdirSync(join(m.server.dir, 'sites', s, 'media', 'renditions')).includes(harbour.name) } catch { return false }
    })
    expect(found).toBe(true)
  })

  it('rewrites the second site\'s preview photos to its site-scoped route, which returns the right bytes', async () => {
    const urls = await previewImageUrls(m.op, '/s/harbour', harbour.id)
    expect(urls.length).toBeGreaterThan(0)
    for (const u of urls) expect(u.startsWith(`/api/v1/s/harbour/preview/media/${harbour.id}-`)).toBe(true)
    const got = await m.op.get(`/s/harbour/preview/media/${harbour.name}`)
    expect(got.status).toBe(200)
    expect(Buffer.from(got.body as ArrayBuffer).equals(harbour.bytes)).toBe(true)
    const one = await m.op.get(urls[0]!.replace('/api/v1', ''))
    expect(one.status).toBe(200)
  })

  it('rewrites site #1\'s preview photos to its own slug too', async () => {
    const urls = await previewImageUrls(m.op, `/s/${firstSlug}`, first.id)
    expect(urls.length).toBeGreaterThan(0)
    for (const u of urls) expect(u.startsWith(`/api/v1/s/${firstSlug}/preview/media/${first.id}-`)).toBe(true)
    const got = await m.op.get(`/s/${firstSlug}/preview/media/${first.name}`)
    expect(got.status).toBe(200)
    expect(Buffer.from(got.body as ArrayBuffer).equals(first.bytes)).toBe(true)
  })

  it('does not serve one site\'s photo from another site\'s preview route', async () => {
    expect((await m.op.get(`/s/${firstSlug}/preview/media/${harbour.name}`)).status).toBe(404)
    expect((await m.op.get(`/s/harbour/preview/media/${first.name}`)).status).toBe(404)
  })

  it('hides a site\'s preview media from someone with no role there', async () => {
    expect((await harbourEditor.get(`/s/harbour/preview/media/${harbour.name}`)).status).toBe(200)
    expect((await harbourEditor.get(`/s/${firstSlug}/preview/media/${first.name}`)).status).toBe(404)
    // The short address is Harbour, the only site they can open, so the first site's file is not there.
    expect((await harbourEditor.get(`/preview/media/${first.name}`)).status).toBe(404)
  })

  it('needs a session, and keeps the filename checks', async () => {
    const anon = new Client(m.server.baseUrl)
    expect((await anon.get(`/s/harbour/preview/media/${harbour.name}`)).status).toBe(404)
    expect((await anon.get(`/preview/media/${first.name}`)).status).toBe(401)
    expect((await m.op.get('/s/harbour/preview/media/..%2F..%2Fsitebuilder.db')).status).toBe(404)
    expect((await m.op.get('/s/harbour/preview/media/not-a-file.webp')).status).toBe(404)
  })
})
