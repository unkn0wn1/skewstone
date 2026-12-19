// Multisite stage 5 (ADR 0025, ADR 0021 "Edge"): generate the nginx config for the sites in install.db.
//
// One server block per active site with live domains: server_name is the site's primary host, root and media point at
// that site's own directories, and its redirect, cache-tag and CSP maps come from its own release (http-level maps with
// a variable per site, so keys stay path-only and cannot collide). Redirect domains get a 301 to the primary, keeping
// path and query. An unknown or odd Host gets an empty 404 from a default server and never another site's files.
//
// Legacy sites (site #1) are left out by default: they keep the existing PUBLIC_HOST server block in
// deploy/nginx.conf.template. After the move, site #1 is v2 and would otherwise get a second server_name for
// PUBLIC_HOST; skipHosts drops PUBLIC_HOST, BUILDER_HOST and PREVIEW_HOST so those names stay on the template.
// Pure: the caller writes the text (writeEdgeConfig does it atomically).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type Database from 'better-sqlite3'
import { renderPublicSiteConf, type PublicSiteConf } from './public-site-conf'
import { isSafeSiteId } from './site-paths'

export interface EdgeOptions {
  /** Where v2 sites live inside the nginx container, read only. */
  sitesRoot: string
  /** Include legacy sites too (their paths are the legacy mounts). Off by default; see the header comment. */
  includeLegacy?: boolean
  legacy?: { siteRoot: string; mediaDir: string }
  /** Listen directive, for tests that run nginx -t off port 80. */
  listen?: string
  /** Hostnames already served by the template (PUBLIC_HOST, BUILDER_HOST, PREVIEW_HOST). */
  skipHosts?: readonly string[]
}

interface SiteRow { id: string; slug: string; storage_ref: 'legacy' | 'v2' }
interface DomainRow { hostname: string; role: 'primary' | 'redirect' }

const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/

/** Included as sites-edge/00-*.conf. Hash sizes live in the template so this file can stay a comment. */
export const MAP_HASH_CONF = `# Multisite edge map-hash include. Hash sizes are in deploy/nginx.conf.template.
`

function skipHostSet(hosts: readonly string[] | undefined): Set<string> {
  const skip = new Set<string>()
  for (const raw of hosts ?? []) {
    const host = raw.trim().toLowerCase()
    if (HOST.test(host)) skip.add(host)
  }
  return skip
}

function writeIfChanged(path: string, text: string): boolean {
  if (existsSync(path) && readFileSync(path, 'utf8') === text) return false
  const tmp = `${path}.tmp-${process.pid}`
  writeFileSync(tmp, text)
  renameSync(tmp, path)
  return true
}

// HSTS (the map is in deploy/nginx.conf.template) and a deny-by-default Permissions-Policy. Locations that set their own
// add_header drop the server-level ones, so these go in every location as well.
export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), display-capture=(), idle-detection=(), xr-spatial-tracking=()'
const SECURITY_HEADERS = [
  'add_header Strict-Transport-Security $strict_transport_security always;',
  `add_header Permissions-Policy "${PERMISSIONS_POLICY}" always;`,
]

function varName(siteId: string): string {
  return siteId.toLowerCase().replace(/[^a-z0-9]/g, '_')
}

function siteBlock(site: SiteRow, primary: string, redirects: string[], paths: { root: string; media: string }, listen: string): string {
  const v = varName(site.id)
  const current = `${paths.root}/current`
  const maps = [
    `map $uri $redirect_to_${v} {\n  include ${current}/redirects.map;\n}`,
    `map $uri $redirect_status_${v} {\n  include ${current}/redirect-status.map;\n  default 0;\n}`,
    `map $uri $cache_tags_${v} {\n  include ${current}/cache-tags.map;\n  default "${site.id}:shell";\n}`,
    `map $uri $content_csp_${v} {\n  include ${current}/csp.map;\n  default "default-src 'self'; frame-ancestors 'none';";\n}`,
  ].join('\n\n')
  const headers = [
    `add_header Cache-Tag $cache_tags_${v} always;`,
    `add_header Content-Security-Policy $content_csp_${v} always;`,
    'add_header X-Frame-Options "DENY" always;',
    'add_header Cache-Control $edge_cache_control always;',
    'add_header X-Content-Type-Options "nosniff" always;',
    'add_header Referrer-Policy "strict-origin-when-cross-origin" always;',
    ...SECURITY_HEADERS,
  ]
  const indent = (lines: string[], n: number) => lines.map((l) => ' '.repeat(n) + l).join('\n')
  const server = `server {
  listen ${listen};
  server_name ${primary};
  root ${current};
  gzip on;
  gzip_types text/css application/javascript application/json image/svg+xml;
  charset utf-8;
  absolute_redirect off;

  if ($redirect_status_${v} = 302) {
    return 302 $redirect_to_${v};
  }
  if ($redirect_status_${v} = 301) {
    return 301 $redirect_to_${v};
  }

${indent(headers, 2)}

  location / {
    # A page publishes as /about/index.html and links as /about. Rewrite a slash-less page path to its directory form
    # internally (no 301), so the index module hands the header maps above <dir>/index.html. Never put "$uri/index.html"
    # in try_files: for "/" and "/about/" it builds "//index.html", the maps miss, and the page gets the default CSP.
    rewrite ^(/[^.]*[^/])$ $1/ last;
    try_files $uri $uri/ $uri/index.html =404;
  }

  location ~* ^/media/(.+\\.svg)$ {
    alias ${paths.media}/renditions/$1;
    default_type image/svg+xml;
    types { }
    add_header Cache-Tag $cache_tags_${v} always;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    add_header X-Content-Type-Options "nosniff" always;
    ${SECURITY_HEADERS.join('\n    ')}
    add_header Content-Security-Policy "default-src 'none'; style-src 'unsafe-inline'; sandbox" always;
  }

  location ~* ^/media/(.+\\.(?:pdf|docx|xlsx|pptx|odt|csv|txt))$ {
    alias ${paths.media}/renditions/$1;
    default_type application/octet-stream;
    types {
      application/pdf pdf;
      application/vnd.openxmlformats-officedocument.wordprocessingml.document docx;
      application/vnd.openxmlformats-officedocument.spreadsheetml.sheet xlsx;
      application/vnd.openxmlformats-officedocument.presentationml.presentation pptx;
      application/vnd.oasis.opendocument.text odt;
      text/csv csv;
      text/plain txt;
    }
    add_header Cache-Tag $cache_tags_${v} always;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    add_header X-Content-Type-Options "nosniff" always;
    ${SECURITY_HEADERS.join('\n    ')}
    add_header Content-Disposition "attachment" always;
  }

  location /media/ {
    alias ${paths.media}/renditions/;
    add_header Cache-Tag $cache_tags_${v} always;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    add_header X-Content-Type-Options "nosniff" always;
    ${SECURITY_HEADERS.join('\n    ')}
  }
}`
  const redirect = redirects.length
    ? `\n\n# Other domains of ${site.slug}: 301 to the primary, keeping path and query.
server {
  listen ${listen};
  server_name ${redirects.join(' ')};
  return 301 https://${primary}$request_uri;
}`
    : ''
  return `# Site ${site.slug} (${site.id})\n${maps}\n\n${server}${redirect}`
}

/** The generated sites.conf text. Deterministic: same install.db rows, same text. */
export function renderSitesConf(install: Database.Database, opts: EdgeOptions): string {
  const listen = opts.listen ?? '80'
  const skip = skipHostSet(opts.skipHosts)
  const sites = install
    .prepare(`SELECT id, slug, storage_ref FROM sites WHERE status = 'active' ORDER BY id`)
    .all() as SiteRow[]
  const blocks: string[] = []
  for (const site of sites) {
    if (site.storage_ref === 'legacy' && !opts.includeLegacy) continue
    if (site.storage_ref === 'v2' && !isSafeSiteId(site.id)) continue
    const domains = install
      .prepare(`SELECT hostname, role FROM domains WHERE site_id = ? AND status = 'active' ORDER BY role, hostname`)
      .all(site.id) as DomainRow[]
    const valid = domains.filter((d) => HOST.test(d.hostname))
    const primary = valid.find((d) => d.role === 'primary')?.hostname
    if (!primary) continue
    const redirects = valid.filter((d) => d.role === 'redirect' && !skip.has(d.hostname)).map((d) => d.hostname)
    const paths = site.storage_ref === 'legacy'
      ? { root: opts.legacy?.siteRoot ?? '/var/lib/sitebuilder/site', media: opts.legacy?.mediaDir ?? '/var/lib/sitebuilder/media' }
      : { root: join(opts.sitesRoot, site.id), media: join(opts.sitesRoot, site.id, 'media') }
    // PUBLIC_HOST already has the public-site server. Keep redirect hosts that are not reserved.
    if (skip.has(primary)) {
      if (redirects.length) {
        blocks.push(`# Site ${site.slug} (${site.id}): primary ${primary} is served by the public-site block.
server {
  listen ${listen};
  server_name ${redirects.join(' ')};
  return 301 https://${primary}$request_uri;
}`)
      }
      continue
    }
    blocks.push(siteBlock(site, primary, redirects, paths, listen))
  }
  const fallback = `# Unknown or unverified host: an empty 404, never another site's files.
server {
  listen ${listen === '80' ? '80 default_server' : `${listen} default_server`};
  server_name _;
  return 404;
}`
  return `# Generated from install.db by server/services/multisite/edge.ts. Do not edit; it is rewritten.\n\n${[...blocks, fallback].join('\n\n')}\n`
}

/** Write sites.conf and 00-map-hash.conf into `dir` if either changed (temp file then rename). Returns true when it wrote. */
export function writeEdgeConfig(install: Database.Database, dir: string, opts: EdgeOptions): boolean {
  mkdirSync(dir, { recursive: true })
  const sitesWrote = writeIfChanged(join(dir, 'sites.conf'), renderSitesConf(install, opts))
  const hashWrote = writeIfChanged(join(dir, '00-map-hash.conf'), MAP_HASH_CONF)
  return sitesWrote || hashWrote
}

export { renderPublicSiteConf, type PublicSiteConf }

/**
 * Stage `public-site.conf` as a temp file. The caller renames it into place only after `storage_ref` flips,
 * so a crash between the two leaves the previous include and the next start finishes the rename.
 * Unchanged text is left where it is.
 */
export function stagePublicSiteInclude(dir: string, opts: PublicSiteConf): { tmp: string; final: string; unchanged: boolean } {
  mkdirSync(dir, { recursive: true })
  const text = renderPublicSiteConf(opts)
  const final = join(dir, 'public-site.conf')
  if (existsSync(final) && readFileSync(final, 'utf8') === text) return { tmp: final, final, unchanged: true }
  const tmp = join(dir, `public-site.conf.tmp-${process.pid}`)
  writeFileSync(tmp, text)
  return { tmp, final, unchanged: false }
}
