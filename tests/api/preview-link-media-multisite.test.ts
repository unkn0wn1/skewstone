// Preview links on a multisite install: the preview host finds the link's site through the install.db index, so a
// second site's link opens and serves that site's photos. Links issued before the index are copied in on the first preview-host request.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from './client'
import { startMultisite, type Multisite } from './multisite-fixture'

let m: Multisite

async function upload(site: string, colour: string) {
  const png = await sharp({ create: { width: 800, height: 500, channels: 3, background: colour } }).png().toBuffer()
  const form = new FormData()
  form.append('file', new Blob([png], { type: 'image/png' }), 'photo.png')
  form.append('reason', 'Uploaded a photo for the preview link test')
  form.append('alt', 'A plain colour')
  const up = await m.op.req('POST', `${site}/media`, undefined, { form })
  if (up.status !== 200) throw new Error('upload: ' + up.status + ' ' + JSON.stringify(up.body))
  const id = up.body.results[0].media.media_id as string
  const end = Date.now() + 20_000
  let item = await m.op.get(`${site}/media/${id}`)
  while (item.body.media.status === 'processing' && Date.now() <= end) {
    await new Promise((r) => setTimeout(r, 150))
    item = await m.op.get(`${site}/media/${id}`)
  }
  return { id, renditions: item.body.renditions as string[] }
}

async function linkWithPhoto(site: string, media: string) {
  const made0 = await m.op.post(`${site}/pages`, { title: `Photo draft ${Math.random().toString(36).slice(2, 8)}`, template: 'standard' })
  const page = made0.body.page
  const para = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Photo.' }] }] }
  const ops = await m.op.post(`${site}/gui/pages/ops`, { page_id: page.id, base_revision: 0, reason: 'Autosaved in the page editor', ops: [{ op: 'add_block', block: { type: 'TextAndImage', props: { heading: 'Photo', content: para, image: { media, alt: 'A colour' } } } }] })
  if (ops.status !== 200) throw new Error('ops: ' + ops.status + ' ' + JSON.stringify(ops.body))
  const made = await m.op.post(`${site}/preview-links`, { subject_type: 'page', subject_id: page.id, days: 7 })
  if (made.status !== 200 || !made.body.link) throw new Error('link: ' + made.status + ' ' + JSON.stringify(made.body))
  return { path: new URL(made.body.url as string).pathname, id: made.body.link.id as string }
}

const asPreviewHost = (path: string, base = m.server.baseUrl) => fetch(`${base}${path}`, { headers: { 'x-skewstone-surface': 'preview' } })

/** Open the link and fetch the photo it shows, compared with the same rendition from that site's library. */
async function openLink(site: string, path: string, photo: { id: string }, base?: string) {
  const page = await asPreviewHost(path, base)
  const html = await page.text()
  const name = [...html.matchAll(/\/m\/(med_[0-9A-Za-z]{26}(?:-[0-9A-Za-z]+)*\.webp)/g)].map((x) => x[1]!).find((n) => n.endsWith('-640.webp'))
  if (page.status !== 200 || !name) return { pageStatus: page.status, mediaStatus: null, sameBytes: null }
  const media = await asPreviewHost(`${path}/m/${name}`, base)
  const bytes = Buffer.from(await media.arrayBuffer())
  const library = await m.op.get(`${site}/media/${photo.id}/files/${name}`)
  return { pageStatus: page.status, mediaStatus: media.status, sameBytes: bytes.equals(Buffer.from(library.body as ArrayBuffer)) }
}

function harbourDb(): string {
  const install = new Database(join(m.server.dir, 'install.db'), { readonly: true })
  const row = install.prepare("SELECT id FROM sites WHERE slug = 'harbour'").get() as { id: string }
  install.close()
  return join(m.server.dir, 'sites', row.id, 'site.db')
}

beforeAll(async () => {
  m = await startMultisite({ SITEBUILDER_PREVIEW_ORIGIN: 'https://preview.example.org' })
  for (const site of ['', '/s/harbour']) expect((await m.op.patch(`${site}/settings`, { previewLinks: { enabled: true } })).status).toBe(200)
}, 90_000)
afterAll(async () => {
  await m?.server.stop()
})

describe('preview links on a second site', () => {
  it('site #1: the link opens and serves its photo', async () => {
    const photo = await upload('', '#36c')
    const link = await linkWithPhoto('', photo.id)
    expect(await openLink('', link.path, photo)).toEqual({ pageStatus: 200, mediaStatus: 200, sameBytes: true })
  })

  it('second site: the link opens and serves its own photo', async () => {
    const photo = await upload('/s/harbour', '#c33')
    const link = await linkWithPhoto('/s/harbour', photo.id)
    expect(await openLink('/s/harbour', link.path, photo)).toEqual({ pageStatus: 200, mediaStatus: 200, sameBytes: true })
  })

  it('second site: a revoked link and an expired link get the ended page', async () => {
    const photo = await upload('/s/harbour', '#3c3')
    const revoked = await linkWithPhoto('/s/harbour', photo.id)
    expect((await m.op.del(`/s/harbour/preview-links/${revoked.id}`)).status).toBe(200)
    expect((await asPreviewHost(revoked.path)).status).toBe(404)
    expect((await asPreviewHost(`${revoked.path}/m/${photo.id}-640.webp`)).status).toBe(404)

    const expired = await linkWithPhoto('/s/harbour', photo.id)
    const db = new Database(harbourDb())
    db.prepare("UPDATE preview_links SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(expired.id)
    db.close()
    expect((await asPreviewHost(expired.path)).status).toBe(404)
  })

  it('an unknown secret gets the same ended page', async () => {
    const unknown = await asPreviewHost('/s/' + 'A'.repeat(43))
    expect(unknown.status).toBe(404)
  })

  it('backfill: a link made before the index existed works after a restart', async () => {
    const photo = await upload('/s/harbour', '#c3c')
    const link = await linkWithPhoto('/s/harbour', photo.id)
    await m.server.stop()
    const install = new Database(join(m.server.dir, 'install.db'))
    install.prepare('DELETE FROM preview_link_sites WHERE link_id = ?').run(link.id)
    install.close()

    const port = await new Promise<number>((resolve) => {
      const s = createServer()
      s.listen(0, '127.0.0.1', () => {
        const p = (s.address() as { port: number }).port
        s.close(() => resolve(p))
      })
    })
    const base = `http://127.0.0.1:${port}`
    const dir = m.server.dir
    const child: ChildProcess = spawn(process.execPath, ['.output/server/index.mjs'], {
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        HOST: '127.0.0.1',
        SITEBUILDER_DB_PATH: join(dir, 'sitebuilder.db'),
        SITEBUILDER_MEDIA_DIR: join(dir, 'media'),
        SITEBUILDER_SITE_ROOT: dir,
        SITEBUILDER_MAIL_OUTBOX: join(dir, 'outbox'),
        SITEBUILDER_ORIGIN: base,
        SITEBUILDER_INSECURE_COOKIES: '1',
        SITEBUILDER_MULTISITE: '1',
        SITEBUILDER_PREVIEW_ORIGIN: 'https://preview.example.org',
      },
      stdio: 'ignore',
    })
    try {
      for (let i = 0; i < 100 && !(await fetch(`${base}/api/health`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100))
      expect(existsSync(join(dir, 'install.db'))).toBe(true)
      const page = await asPreviewHost(link.path, base)
      expect(page.status).toBe(200)
      const html = await page.text()
      const name = [...html.matchAll(/\/m\/(med_[0-9A-Za-z]{26}(?:-[0-9A-Za-z]+)*\.webp)/g)].map((x) => x[1]!).find((n) => n.endsWith('-640.webp'))!
      expect((await asPreviewHost(`${link.path}/m/${name}`, base)).status).toBe(200)
      const check = new Database(join(dir, 'install.db'), { readonly: true })
      expect(check.prepare('SELECT COUNT(*) AS n FROM preview_link_sites WHERE link_id = ?').get(link.id)).toEqual({ n: 1 })
      check.close()
    } finally {
      child.kill('SIGTERM')
    }
  })
})
