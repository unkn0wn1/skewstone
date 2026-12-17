import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PERMISSIONS_POLICY } from '../server/services/multisite/edge'

/** 32 hex chars, the only shape `map $cookie_sb_demo` accepts. */
const DEMO_COOKIE = '0123456789abcdef0123456789abcdef'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

const HAS_DOCKER = !spawnSync('docker', ['version'], { encoding: 'utf8' }).error

function docker(args: string[]): string {
  const result = spawnSync('docker', args, { encoding: 'utf8' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`docker ${args.join(' ')} exited ${result.status}\n${result.stderr}`)
  return result.stdout
}

function containerLogs(name: string): string {
  const result = spawnSync('docker', ['logs', name], { encoding: 'utf8' })
  return `${result.stdout ?? ''}${result.stderr ?? ''}`
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const nginx = readFileSync(join(root, 'deploy/skewstone/nginx.conf'), 'utf8')
const compose = readFileSync(join(root, 'deploy/skewstone/docker-compose.yml'), 'utf8')
const timer = readFileSync(join(root, 'deploy/skewstone/skewstone-demo-sweep.timer'), 'utf8')
const service = readFileSync(join(root, 'deploy/skewstone/skewstone-demo-sweep.service'), 'utf8')
const ingress = readFileSync(join(root, 'deploy/skewstone/cloudflared-ingress.example.yml'), 'utf8')

function section(name: string): string {
  const start = nginx.indexOf(`# --- ${name} ---`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  const rest = nginx.slice(start + `# --- ${name} ---`.length)
  const next = rest.search(/\n# --- /)
  return next === -1 ? rest : rest.slice(0, next)
}

describe('skewstone nginx', () => {
  it('quotes every regex that contains braces, which nginx otherwise reads as a block', () => {
    const bad = nginx.split('\n').filter((line) => /^\s*~\S*\{/.test(line))
    expect(bad).toEqual([])
  })

  it('names the demo hosts on 8084/8085 and no longer serves marketing, docs or plugins here', () => {
    expect(nginx).not.toContain('varnish')
    expect(nginx).not.toContain('listen 8081')
    expect(nginx).not.toContain('listen 8082')
    expect(nginx).not.toContain('listen 8083')
    expect(nginx).not.toContain('lumenvale.skewstone.com')
    expect(section('demo-site')).toContain('listen 8084 default_server;')
    expect(section('demo-site')).toContain('server_name demo.skewstone.com riverside.skewstone.com;')
    expect(section('demo-admin')).toContain('listen 8085 default_server;')
    expect(section('demo-admin')).toContain('server_name demo-admin.skewstone.com;')
  })

  it('sets the cache lifetimes used by the demo site and builder', () => {
    expect(section('demo-site')).toContain('$skew_www_cache')
    expect(nginx).toContain('default "public, max-age=0, s-maxage=86400";')
    expect(nginx).toContain('default "public, max-age=31536000, immutable";')
    expect(nginx).toContain('404 "no-store";')
    expect(nginx).toContain('410 "no-store";')
    expect(section('demo-admin')).toContain('private, no-store')
    expect(section('demo-admin')).toContain('public, max-age=31536000, immutable')
  })

  it('downloads documents as attachments and allows a 500 MB builder body', () => {
    expect(section('demo-site')).toContain('Content-Disposition "attachment"')
    expect(section('demo-site')).toContain('application/pdf pdf;')
    expect(section('demo-admin')).toContain('client_max_body_size 500m;')
    expect(section('demo agent door (private)')).toContain('client_max_body_size 500m;')
    expect(nginx).not.toContain('client_max_body_size 30m;')
  })

  it('serves each demo host from its own site directory, in the sandbox first, then the golden', () => {
    expect(nginx).toContain('include /etc/nginx/skewstone-demo-site.map;')
    expect(nginx).toContain('include /etc/nginx/skewstone-demo-media.map;')
    expect(section('demo-site')).toContain('/sandboxes/$skew_demo_id/$skew_demo_site/current$uri')
    expect(section('demo-site')).toContain('/golden/$skew_demo_site/current$uri')
    expect(section('demo-site')).toContain('/sandboxes/$skew_demo_id/$skew_demo_media/renditions/$media_file /golden/$skew_demo_media/renditions/$media_file')
  })

  it('deploys the demo only from an annotated release tag, with backups and a rollback', () => {
    const deploy = readFileSync(join(root, 'deploy/skewstone/deploy-demo.sh'), 'utf8')
    expect(deploy).toContain('^v[0-9]+\\.[0-9]+\\.[0-9]+$')
    expect(deploy).toContain('is not an annotated release tag')
    expect(deploy).toContain('--rollback')
    expect(deploy).toContain('sitebuilder:rollback-$STAMP')
    expect(deploy).toContain('nginx -t')
    expect(deploy).not.toMatch(/push\s+--force|--force-with-lease/)
    expect(deploy).toContain('PLUGIN_REPO=${DEMO_PLUGIN_REPO:-/srv/skewstone/plugins}')
  })

  it('sends the robots header only on the demo site and the demo builder', () => {
    expect(section('demo-site')).toContain('X-Robots-Tag "noindex, nofollow"')
    expect(section('demo-admin')).toContain('X-Robots-Tag "noindex, nofollow"')
    expect(section('demo-site')).toContain('return 200 "User-agent: *\\nDisallow: /\\n";')
    expect(section('demo-site')).not.toMatch(/^\s*alias\s/m)
  })

  it('trusts real-ip on the demo builder only, then overwrites the forwarding headers', () => {
    expect(section('demo-site')).not.toContain('cloudflare-real-ip')
    const admin = section('demo-admin')
    expect(admin).toContain('include /etc/nginx/cloudflare-real-ip.conf;')
    expect(admin.match(/proxy_set_header X-Forwarded-For \$remote_addr;/g)).toHaveLength(2)
    expect(admin.match(/proxy_set_header CF-Connecting-IP "";/g)).toHaveLength(2)
    expect(admin).toContain('proxy_set_header X-Forwarded-Proto $skew_forwarded_proto;')
    expect(admin).not.toContain('proxy_set_header X-Forwarded-Proto $scheme;')
    expect(nginx).toContain('map $http_x_forwarded_proto $skew_forwarded_proto')
  })

  it('keeps the demo compose, the sweep timer, and the tunnel example free of secrets', () => {
    expect(compose).toContain('SITEBUILDER_DEMO_MODE: "1"')
    expect(compose).toContain('SITEBUILDER_AGENT_GATEWAY: "1"')
    expect(compose).toContain('SITEBUILDER_DEMO_AGENT_HOST: demo-agent.internal')
    expect(compose).toContain('127.0.0.1:3000:3000')
    expect(compose).toContain('/var/lib/skewstone/demo:/var/lib/skewstone/demo')
    expect(compose).not.toContain('SITEBUILDER_CLOUDFLARE_TOKEN')
    expect(compose).not.toContain('CLOUDFLARE_ACCESS')
    expect(service).toContain('WorkingDirectory=/srv/skewstone')
    expect(service).toContain('docker compose exec -T builder npm run demo:sweep')
    expect(timer).toContain('OnUnitActiveSec=1h')
    // OnUnitActiveSec alone never fires until the service has run once
    expect(timer).toMatch(/^On(Boot|Active)Sec=/m)
    expect(ingress).toContain('retired')
    expect(ingress).toContain('203.0.113.10')
    expect(ingress).toContain('203.0.113.20')
    expect(ingress).not.toContain('tunnel:')
    expect(ingress).not.toContain('credentials')
  })

  it('sends frame-ancestors and X-Frame-Options on published demo pages, which do not use csp.map', () => {
    const site = section('demo-site')
    const serverHeaders = site.slice(0, site.indexOf('\n  location '))
    expect(serverHeaders).toContain("add_header Content-Security-Policy \"frame-ancestors 'none'\" always;")
    expect(serverHeaders).toContain('add_header X-Frame-Options "DENY" always;')
  })

  it('sends HSTS over TLS only and the Permissions-Policy on every demo-site response', () => {
    expect(nginx).toMatch(/map \$skew_forwarded_proto \$skew_hsts \{\n {2}https "max-age=31536000";\n {2}default "";\n\}/)
    const site = section('demo-site')
    const hsts = 'add_header Strict-Transport-Security $skew_hsts always;'
    const permissions = `add_header Permissions-Policy "${PERMISSIONS_POLICY}" always;`
    // The server block plus its three locations (robots.txt, documents, other media): each sets add_header, so each repeats these.
    expect(site.split(hsts).length - 1).toBe(4)
    expect(site.split(permissions).length - 1).toBe(4)
  })

  it('keeps the demo agent door private: loopback only, not in the tunnel, and 404 on the public builder', () => {
    const door = section('demo agent door (private)')
    expect(door).toContain('listen 127.0.0.1:8086;')
    expect(door).not.toMatch(/listen\s+(?!127\.0\.0\.1)/)
    expect(door).toContain('proxy_set_header Host demo-agent.internal;')
    expect(door).toContain('proxy_set_header Cookie "";')
    expect(door).toMatch(/location \/ \{[^}]*return 404;/)
    expect(ingress).not.toContain('8086')
    const admin = section('demo-admin')
    expect(admin).toMatch(/location \/agent\/ \{[^}]*return 404;/)
    expect(admin).toMatch(/location = \/agent \{[^}]*return 404;/)
    for (const name of ['demo-site', 'demo-admin']) expect(section(name)).not.toContain('demo-agent.internal')
  })

  // The sb_demo map is a regex. nginx stores that match in $1, so a positional
  // capture in the same try_files is empty and this request 404s. A cookie-less
  // request still returns the golden file, which is why curl and CI never saw it.
  it.skipIf(!HAS_DOCKER)('serves a media rendition when the request has a valid sb_demo cookie', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-demo-nginx-'))
    const name = `sb-demo-nginx-${randomBytes(4).toString('hex')}`
    const golden = join(dir, 'demo', 'golden', 'media', 'renditions')
    const sandbox = join(dir, 'demo', 'sandboxes', DEMO_COOKIE, 'media', 'renditions')
    mkdirSync(golden, { recursive: true })
    mkdirSync(sandbox, { recursive: true })
    writeFileSync(join(golden, 'pixel.png'), PNG)
    writeFileSync(join(golden, 'note.pdf'), '%PDF-1.1\n')
    writeFileSync(join(sandbox, 'mine.png'), PNG)
    writeFileSync(join(dir, 'empty.map'), '')
    writeFileSync(join(dir, 'nginx.conf'), `worker_processes 1;
error_log /var/log/nginx/error.log warn;
pid /tmp/nginx.pid;
events { worker_connections 32; }
http {
  include /etc/nginx/mime.types;
  default_type application/octet-stream;
  access_log off;
  include /etc/nginx/skewstone.conf;
}
`)
    try {
      docker([
        'run', '-d', '--name', name,
        '-v', `${join(root, 'deploy/skewstone/nginx.conf')}:/etc/nginx/skewstone.conf:ro`,
        '-v', `${join(dir, 'nginx.conf')}:/etc/nginx/nginx.conf:ro`,
        '-v', `${join(root, 'deploy/cloudflare-real-ip.conf')}:/etc/nginx/cloudflare-real-ip.conf:ro`,
        '-v', `${join(dir, 'empty.map')}:/etc/nginx/skewstone-demo-site.map:ro`,
        '-v', `${join(dir, 'empty.map')}:/etc/nginx/skewstone-demo-media.map:ro`,
        '-v', `${join(dir, 'demo')}:/var/lib/skewstone/demo:ro`,
        '-p', '127.0.0.1::8084',
        'nginx:1.27-alpine',
      ])
      const mapped = docker(['port', name, '8084'])
      const port = mapped.split('\n').map((line) => line.trim()).find((line) => line.startsWith('127.0.0.1:'))?.split(':').at(-1)
      if (!port) throw new Error(`no published port from nginx: ${mapped}`)
      await waitForDemoNginx(port, name)
      docker(['exec', name, 'nginx', '-t'])

      const pixel = await media(port, '/media/pixel.png', DEMO_COOKIE)
      expect(pixel.status).toBe(200)
      expect(pixel.type).toBe('image/png')
      expect(pixel.body.equals(PNG)).toBe(true)

      const pdf = await media(port, '/media/note.pdf', DEMO_COOKIE)
      expect(pdf.status).toBe(200)
      expect(pdf.type).toBe('application/pdf')

      const mine = await media(port, '/media/mine.png', DEMO_COOKIE)
      expect(mine.status).toBe(200)
      expect(mine.type).toBe('image/png')
      expect(mine.body.equals(PNG)).toBe(true)

      const anon = await media(port, '/media/pixel.png')
      expect(anon.status).toBe(200)
      expect(anon.type).toBe('image/png')
    } finally {
      spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' })
      rmSync(dir, { recursive: true, force: true })
    }
  }, 180_000)
})

async function waitForDemoNginx(port: string, name: string): Promise<void> {
  const deadline = Date.now() + 20_000
  let last = 'no response'
  while (Date.now() < deadline) {
    const state = docker(['inspect', '-f', '{{.State.Status}}', name]).trim()
    if (state !== 'running') throw new Error(`nginx container is ${state}\n${containerLogs(name)}`)
    try {
      const res = await fetch(`http://127.0.0.1:${port}/media/pixel.png`)
      if (res.status === 200) return
      last = `HTTP ${res.status}`
    } catch (err) {
      last = err instanceof Error ? err.message : String(err)
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`demo nginx did not serve /media/pixel.png (${last})\n${containerLogs(name)}`)
}

async function media(port: string, path: string, cookie?: string): Promise<{ status: number; type: string; body: Buffer }> {
  const headers: Record<string, string> = {}
  if (cookie) headers.cookie = `sb_demo=${cookie}`
  const res = await fetch(`http://127.0.0.1:${port}${path}`, { headers })
  return { status: res.status, type: res.headers.get('content-type') ?? '', body: Buffer.from(await res.arrayBuffer()) }
}

