import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PERMISSIONS_POLICY, renderPublicSiteConf } from '../server/services/multisite/edge'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const templatePath = join(root, 'deploy/nginx.conf.template')
const shippedPath = join(root, 'deploy/nginx.conf')
const realIpPath = join(root, 'deploy/cloudflare-real-ip.conf')
const template = readFileSync(templatePath, 'utf8')
const publicSite = readFileSync(join(root, 'deploy/public-site.default.conf'), 'utf8')
// What nginx loads: the template with the pre-move public site include filled in.
const full = template.replace('include /etc/nginx/public-site.conf;\n', publicSite)
const realIp = readFileSync(realIpPath, 'utf8')

const CLOUDFLARE_V4 = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
]
const CLOUDFLARE_V6 = ['2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32']

function edgeCacheMapBody(): string {
  const match = full.match(/map \$status \$edge_cache_control \{([\s\S]*?)\n\}/)
  expect(match, 'edge cache map').toBeTruthy()
  return match![1]!
}

describe('nginx config', () => {
  it('keeps deploy/nginx.conf identical to the template', () => {
    expect(readFileSync(shippedPath, 'utf8')).toBe(template)
  })

  it('loads the multisite edge file by glob so nginx starts before it exists', () => {
    expect(template).toContain('include /etc/nginx/sites-edge/sites*.conf;')
    expect(template).not.toContain('include /etc/nginx/sites-edge/*.conf;')
    expect(template.indexOf('include /etc/nginx/sites-edge/sites*.conf;')).toBeLessThan(template.indexOf('include /etc/nginx/public-site.conf;'))
    expect(template).toContain('map_hash_bucket_size 128;')
  })

  it('mentions Varnish nowhere under deploy/ (ADR 0041)', () => {
    const files = readdirSync(join(root, 'deploy'), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    expect(files.length).toBeGreaterThan(0)
    for (const entry of files) {
      const path = join(entry.parentPath, entry.name)
      expect(readFileSync(path, 'utf8').toLowerCase(), path).not.toContain('varnish')
    }
  })

  it('trusts Cloudflare real IP on the builder only, then overwrites X-Forwarded-For', () => {
    const publicBlock = template.slice(0, template.indexOf('# Builder'))
    const builderBlock = template.slice(template.indexOf('# Builder'), template.indexOf('# Preview links'))
    expect(publicBlock).not.toContain('cloudflare-real-ip')
    expect(publicBlock).not.toContain('X-Forwarded-For')
    expect(builderBlock).toContain('include /etc/nginx/cloudflare-real-ip.conf;')
    expect(builderBlock.match(/include \/etc\/nginx\/cloudflare-real-ip\.conf;/g)).toHaveLength(1)
    expect(builderBlock).not.toContain('$proxy_add_x_forwarded_for')
    expect(builderBlock.match(/proxy_set_header X-Forwarded-For \$remote_addr;/g)).toHaveLength(4)
    expect(builderBlock.match(/proxy_set_header CF-Connecting-IP "";/g)).toHaveLength(4)
    expect(realIp).toContain('22 Nov 2026')
    expect(realIp).toContain('ips-v4')
    expect(realIp).toContain('ips-v6')
    expect(realIp).toContain('real_ip_header CF-Connecting-IP;')
    for (const range of [...CLOUDFLARE_V4, ...CLOUDFLARE_V6]) expect(realIp).toContain(`set_real_ip_from ${range};`)
    const compose = readFileSync(join(root, 'deploy/docker-compose.yml'), 'utf8')
    expect(compose).toContain('${SITEBUILDER_REAL_IP_CONF:-./cloudflare-real-ip.conf}:/etc/nginx/cloudflare-real-ip.conf:ro')
    // Compose interpolates profiled services too, so a required variable on Caddy would break installs without it.
    expect(compose).not.toContain(':?')
    // Behind Caddy the proxy's X-Forwarded-For is trusted only from private networks.
    const proxyRealIp = readFileSync(join(root, 'deploy/proxy-real-ip.conf'), 'utf8')
    expect(proxyRealIp).toContain('real_ip_header X-Forwarded-For;')
    expect(proxyRealIp).not.toMatch(/set_real_ip_from 0\.0\.0\.0\/0/)
  })

  it('gives embed.js, header.js, hero.js and thermometer.js a short shell cache and no page CSP', () => {
    const generated = renderPublicSiteConf({ current: '/var/lib/sitebuilder/site/current', media: '/var/lib/sitebuilder/media' })
    const block = (source: string, path: string) => {
      const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const matches = [...source.matchAll(new RegExp(`location = ${escaped} \\{([^}]*)\\}`, 'g'))]
      expect(matches, `location = ${path}`).toHaveLength(1)
      return matches[0]![1]!
    }
    const shell = ['/embed.js', '/header.js', '/hero.js', '/thermometer.js', '/glass.js', '/glass-engine.js', '/glass.css', '/search.js', '/search/index.json']
    for (const source of [full, publicSite, generated]) {
      for (const path of shell) {
        const body = block(source, path)
        expect(body).toContain('add_header Cache-Tag $cache_tags always;')
        expect(body).toContain('add_header Cache-Control "public, max-age=300, s-maxage=3600" always;')
        expect(body).not.toContain('immutable')
        expect(body).not.toContain('Content-Security-Policy')
        expect(body).not.toContain('$edge_cache_control')
      }
      expect(block(source, '/search/index.json')).toContain('default_type application/json;')
      const analytics = block(source, '/analytics.js')
      expect(analytics).toContain('add_header Cache-Tag $cache_tags always;')
      expect(analytics).toContain('add_header Cache-Control "public, max-age=0, s-maxage=3600" always;')
      expect(analytics).not.toContain('Content-Security-Policy')
    }
  })

  it('takes every Cache-Tag from the release map, so the tags carry the site prefix the purge uses', () => {
    expect(full).not.toMatch(/add_header Cache-Tag "(shell|media)"/)
    expect(full.match(/add_header Cache-Tag \$cache_tags always;/g)!.length).toBeGreaterThanOrEqual(8)
  })

  it('sends nosniff and a referrer policy on the public site, including locations that replace headers', () => {
    const nosniff = 'add_header X-Content-Type-Options "nosniff" always;'
    const referrer = 'add_header Referrer-Policy "strict-origin-when-cross-origin" always;'
    const pageCsp = 'add_header Content-Security-Policy $content_csp always;'
    const frameOptions = 'add_header X-Frame-Options "DENY" always;'
    const hsts = 'add_header Strict-Transport-Security $strict_transport_security always;'
    const permissions = `add_header Permissions-Policy "${PERMISSIONS_POLICY}" always;`
    const publicBlock = full.slice(0, full.indexOf('# Builder'))
    const builderBlock = template.slice(template.indexOf('# Builder'), template.indexOf('# Preview links'))
    const serverHeaders = publicBlock.slice(0, publicBlock.indexOf('\n  location '))
    expect(serverHeaders).toContain(pageCsp)
    expect(serverHeaders).toContain(frameOptions)
    expect(serverHeaders).toContain(nosniff)
    expect(serverHeaders).toContain(referrer)
    expect(serverHeaders).toContain(hsts)
    expect(serverHeaders).toContain(permissions)
    expect(full.match(/add_header Content-Security-Policy \$content_csp always;/g)).toHaveLength(1)
    expect(full.match(/add_header X-Frame-Options "DENY" always;/g)).toHaveLength(1)

    const locationBody = (marker: string) => {
      const start = publicBlock.indexOf(marker)
      expect(start, marker).toBeGreaterThanOrEqual(0)
      expect(publicBlock.indexOf(marker, start + marker.length), marker).toBe(-1)
      const open = publicBlock.indexOf('{', start)
      let depth = 0
      for (let i = open; i < publicBlock.length; i++) {
        if (publicBlock[i] === '{') depth += 1
        else if (publicBlock[i] === '}') {
          depth -= 1
          if (depth === 0) return publicBlock.slice(open + 1, i)
        }
      }
      throw new Error(`unclosed ${marker}`)
    }
    const scripts = ['location = /embed.js {', 'location = /header.js {', 'location = /search.js {', 'location = /search/index.json {', 'location = /hero.js {', 'location = /thermometer.js {', 'location = /glass.js {', 'location = /glass-engine.js {', 'location = /glass.css {', 'location = /analytics.js {']
    const media = ['location ~* ^/media/(.+\\.svg)$ {', 'location ~* ^/media/(.+\\.(?:pdf|docx|xlsx|pptx|odt|csv|txt))$ {', 'location /media/ {']
    for (const marker of [...scripts, ...media]) {
      const body = locationBody(marker)
      expect(body, marker).toContain(nosniff)
      expect(body, marker).toContain(referrer)
      expect(body.split(nosniff).length - 1, marker).toBe(1)
      expect(body.split(referrer).length - 1, marker).toBe(1)
      expect(body.split(hsts).length - 1, marker).toBe(1)
      expect(body.split(permissions).length - 1, marker).toBe(1)
    }
    for (const marker of scripts) expect(locationBody(marker), marker).not.toContain('Content-Security-Policy')
    expect(locationBody('location /media/ {')).not.toContain('Content-Security-Policy')
    const documents = locationBody('location ~* ^/media/(.+\\.(?:pdf|docx|xlsx|pptx|odt|csv|txt))$ {')
    expect(documents).toContain('add_header Content-Disposition "attachment" always;')
    expect(documents).toContain('application/pdf pdf;')
    expect(full).toContain('client_max_body_size 500m;')
    expect(full).not.toContain('client_max_body_size 30m;')
    expect(locationBody('location ~* ^/media/(.+\\.svg)$ {')).toContain(
      'add_header Content-Security-Policy "default-src \'none\'; style-src \'unsafe-inline\'; sandbox" always;',
    )
    expect(locationBody('location / {')).not.toContain('add_header')
    expect(builderBlock).not.toContain('X-Content-Type-Options')
    expect(builderBlock).not.toContain('Referrer-Policy')
  })

  it('sends HSTS (max-age only) only when the request came over TLS, and a deny-by-default Permissions-Policy', () => {
    expect(full).toMatch(/map \$http_x_forwarded_proto \$forwarded_proto \{\n {2}"" \$scheme;\n {2}default \$http_x_forwarded_proto;\n\}/)
    expect(full).toMatch(/map \$forwarded_proto \$strict_transport_security \{\n {2}https "max-age=31536000";\n {2}default "";\n\}/)
    const denied = ['camera', 'microphone', 'geolocation', 'payment', 'usb', 'serial', 'hid', 'midi', 'accelerometer', 'gyroscope', 'magnetometer', 'display-capture', 'idle-detection', 'xr-spatial-tracking']
    for (const feature of denied) expect(PERMISSIONS_POLICY).toContain(`${feature}=()`)
    expect(PERMISSIONS_POLICY).not.toContain('bluetooth')
    expect(publicSite).not.toContain('bluetooth')
    expect(publicSite).toContain(`add_header Permissions-Policy "${PERMISSIONS_POLICY}" always;`)
    // Features the shipped embeds delegate (the Vimeo embed asks for fullscreen and picture-in-picture) stay at the browser default.
    expect(PERMISSIONS_POLICY).not.toMatch(/fullscreen|picture-in-picture|autoplay/)
    expect(full.match(/add_header Strict-Transport-Security/g)!.length).toBe(full.match(/add_header Permissions-Policy/g)!.length)
  })

  it('passes only /s/ to the builder on the preview host, without credentials, and keeps the secret out of the log', () => {
    const builderBlock = template.slice(template.indexOf('# Builder'), template.indexOf('# Preview links'))
    const preview = template.slice(template.indexOf('# Preview links'))
    expect(builderBlock).toContain('location ~ "^/s/[A-Za-z0-9_-]{43}(?:/|$)" {')
    expect(builderBlock).toContain('proxy_set_header Cookie "";')
    expect(builderBlock).toContain('proxy_set_header Authorization "";')
    expect(builderBlock).toContain('proxy_set_header X-Skewstone-Surface preview;')
    expect(builderBlock).toContain('proxy_hide_header Set-Cookie;')
    expect(builderBlock).toContain('builder pages for other sites are under /s/<slug>/')
    expect(builderBlock).not.toContain('location ^~ /s/')
    expect(builderBlock).toContain('proxy_set_header X-Skewstone-Surface "";')
    expect(preview).toContain('server_name ${PREVIEW_HOST};')
    expect(preview.match(/proxy_pass /g)).toHaveLength(1)
    expect(preview).toContain('if ($request_method !~ ^(GET|HEAD)$) {\n      return 405;\n    }')
    expect(preview).not.toContain('limit_except')
    // The log format comes before anything that uses it.
    expect(full.indexOf('log_format preview_redacted')).toBeLessThan(full.indexOf('preview_redacted;'))
    for (const line of ['proxy_set_header Cookie "";', 'proxy_set_header Authorization "";', 'proxy_set_header Cf-Access-Jwt-Assertion "";', 'proxy_set_header X-Skewstone-Surface preview;', 'proxy_hide_header Set-Cookie;', 'proxy_set_header X-Forwarded-For $remote_addr;']) {
      expect(preview, line).toContain(line)
    }
    expect(preview).toContain('location / {\n    return 404;\n  }')
    expect(preview).toContain('Disallow: /')
    expect(preview).toContain('access_log /dev/stdout preview_redacted;')
    expect(full).toContain('"/s/<link>$preview_rest"')
    const entry = readFileSync(join(root, 'deploy/nginx-entrypoint.sh'), 'utf8')
    expect(entry).toContain("envsubst '${PUBLIC_HOST} ${BUILDER_HOST} ${PREVIEW_HOST}'")
  })

  it('does not give 404 or 410 an edge cache', () => {
    const body = edgeCacheMapBody()
    const line = (status: string) => body.split('\n').find((row) => new RegExp(`^\\s*${status}\\s`).test(row))
    const missing = line('404')
    const gone = line('410')
    const fallback = line('default')
    expect(missing).toContain('no-store')
    expect(missing).not.toContain('s-maxage')
    expect(gone).toContain('no-store')
    expect(gone).not.toContain('s-maxage')
    expect(fallback).toContain('s-maxage=86400')
    expect(full).toContain('add_header Cache-Control $edge_cache_control always;')
  })

  it.skipIf(!existsSync('/usr/sbin/nginx'))('nginx -t accepts the rendered template', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-nginx-h2-'))
    const logPath = join(dir, 'error.log')
    for (const name of ['body', 'proxy', 'fastcgi', 'uwsgi', 'scgi']) mkdirSync(join(dir, name))
    // nginx -t binds the listen ports. Keep that off port 80. The shipped file is unchanged.
    let rendered = full
      .replaceAll('${PUBLIC_HOST}', 'public.example')
      .replaceAll('${BUILDER_HOST}', 'builder.example')
      .replaceAll('${PREVIEW_HOST}', 'preview.example')
      .replaceAll('listen 80;', 'listen 127.0.0.1:18080;')
      // The compose service name only resolves inside Docker.
      .replaceAll('http://builder:3000', 'http://127.0.0.1:3000')
      // CI runners have no writable /dev/stdout for nginx -t.
      .replaceAll('access_log /dev/stdout', `access_log ${join(dir, 'access.log')}`)
    for (const name of ['redirects.map', 'redirect-status.map', 'cache-tags.map', 'csp.map']) {
      const path = join(dir, name)
      writeFileSync(path, '')
      rendered = rendered.replaceAll(`/var/lib/sitebuilder/site/current/${name}`, path)
    }
    const realIpCopy = join(dir, 'cloudflare-real-ip.conf')
    writeFileSync(realIpCopy, realIp)
    rendered = rendered.replaceAll('/etc/nginx/cloudflare-real-ip.conf', realIpCopy)
    const edgeDir = join(dir, 'sites-edge')
    mkdirSync(edgeDir)
    rendered = rendered.replaceAll('/etc/nginx/sites-edge/', `${edgeDir}/`)
    const confPath = join(dir, 'nginx.conf')
    writeFileSync(
      confPath,
      `pid ${join(dir, 'nginx.pid')};
error_log ${logPath};
events {}
http {
  access_log off;
  client_body_temp_path ${join(dir, 'body')};
  proxy_temp_path ${join(dir, 'proxy')};
  fastcgi_temp_path ${join(dir, 'fastcgi')};
  uwsgi_temp_path ${join(dir, 'uwsgi')};
  scgi_temp_path ${join(dir, 'scgi')};
${rendered}
}
`,
    )
    execFileSync('/usr/sbin/nginx', ['-t', '-c', confPath, '-e', logPath], { stdio: 'pipe' })
  })
})
