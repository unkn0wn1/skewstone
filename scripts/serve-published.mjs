#!/usr/bin/env node
// Serve a published Skewstone release the way nginx does: HTML from the release's current
// directory, media from its renditions at /media/. Used by the published-site quality CI job.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'

const port = Number(process.env.PORT ?? 4173)
const siteRoot = resolve(process.env.SITEBUILDER_SITE_ROOT ?? '.data/site-quality/golden/site/current')
const mediaRoot = resolve(
  process.env.SITEBUILDER_MEDIA_DIR
    ? join(process.env.SITEBUILDER_MEDIA_DIR, 'renditions')
    : '.data/site-quality/golden/media/renditions',
)

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
}

function under(root, rel) {
  const full = resolve(root, rel)
  const prefix = root.endsWith(sep) ? root : root + sep
  if (full !== root && !full.startsWith(prefix)) return null
  return full
}

function send(res, code, type, body) {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(body)
}

function file(res, path) {
  const type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' })
  createReadStream(path).pipe(res)
}

function tryFile(root, rel) {
  const path = under(root, rel)
  if (!path || !existsSync(path) || !statSync(path).isFile()) return null
  return path
}

createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`)
  let path = decodeURIComponent(url.pathname)
  if (path.includes('\0')) return send(res, 400, 'text/plain', 'Bad request')
  path = normalize(path).replace(/\\/g, '/')
  if (!path.startsWith('/')) path = `/${path}`

  if (path === '/media' || path.startsWith('/media/')) {
    const rel = path.slice('/media/'.length)
    if (!rel || rel.includes('..')) return send(res, 404, 'text/plain', 'Not found')
    const hit = tryFile(mediaRoot, rel)
    if (!hit) return send(res, 404, 'text/plain', 'Not found')
    return file(res, hit)
  }

  const candidates = []
  if (path.endsWith('/')) candidates.push(path.slice(1) + 'index.html')
  else {
    candidates.push(path.slice(1))
    candidates.push(path.slice(1) + '/index.html')
  }
  if (path === '/') candidates.unshift('index.html')

  for (const rel of candidates) {
    if (!rel || rel.includes('..')) continue
    const hit = tryFile(siteRoot, rel)
    if (hit) return file(res, hit)
  }
  send(res, 404, 'text/plain', 'Not found')
}).listen(port, '127.0.0.1', () => {
  console.log(`serve-published: http://127.0.0.1:${port} (site=${siteRoot}, media=${mediaRoot})`)
})
