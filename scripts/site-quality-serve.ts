// Publish the seeded demo, the default-theme site and every starter kit, then serve them.
// Writes .data/site-quality/manifest.json for Lighthouse and the published-page axe run.
// Usage: npx tsx scripts/site-quality-serve.ts
import { spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { SiteKit } from '../shared/kits/schema'
import { SITE_QUALITY_MANIFEST, siteQualityManifest, writeSiteQualityManifest, type SiteQualitySite } from './site-quality-manifest'

const SEEDED_DEMO = 'riverside'
const DEFAULT_THEME = 'lumenvale'

type ServedDir = { siteRoot: string; mediaDir: string }
type Server = { kit: string; pid: number; log: string }

function isDirectRun(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  return import.meta.url === pathToFileURL(resolve(entry)).href
}

function publishedDir(golden: string, host: string): ServedDir {
  const map = readFileSync(join(golden, 'nginx-site.map'), 'utf8')
  const row = map.split('\n').find((line) => line.startsWith(`${host} `))
  if (!row) throw new Error(`golden host map has no ${host}`)
  const rel = row.slice(host.length).trim().replace(/;$/, '')
  const root = join(golden, rel)
  return { siteRoot: join(root, 'current'), mediaDir: join(root, 'media') }
}

async function publishSites(root: string, kits: readonly SiteKit[]): Promise<Map<string, ServedDir>> {
  const { buildDemoGolden } = await import('../server/services/demo-golden')
  const { publishKitSnapshot } = await import('./publish-kit')
  console.log('building the seeded demo')
  // A local publish for Lighthouse, not the public demo. The snapshot refuses to build without hostnames.
  process.env.SITEBUILDER_SITES_ROOT_DOMAIN ??= 'example.org'
  process.env.SITEBUILDER_DEMO_RIVERSIDE_HOST ??= 'riverside.example.org'
  process.env.SITEBUILDER_DEMO_CORPORATE_HOST ??= 'demo.example.org'
  process.env.SITEBUILDER_ORIGIN ??= 'https://builder.example.org'
  const golden = await buildDemoGolden(root, { readOnly: true })
  const dirs = new Map<string, ServedDir>()
  dirs.set(SEEDED_DEMO, publishedDir(golden, process.env.SITEBUILDER_DEMO_RIVERSIDE_HOST ?? ''))
  dirs.set(DEFAULT_THEME, publishedDir(golden, process.env.SITEBUILDER_DEMO_CORPORATE_HOST ?? ''))
  for (const kit of kits) {
    if (kit.key === SEEDED_DEMO || kit.key === DEFAULT_THEME) continue
    const out = join(root, 'kits', kit.key)
    console.log(`publishing ${kit.key}`)
    const published = await publishKitSnapshot(kit, out)
    dirs.set(kit.key, { siteRoot: join(published.siteRoot, 'current'), mediaDir: published.mediaDir })
  }
  return dirs
}

function startServer(repoRoot: string, site: SiteQualitySite, dir: ServedDir, log: string): Server {
  const port = new URL(site.origin).port
  const fd = openSync(log, 'w')
  const child = spawn(process.execPath, [join(repoRoot, 'scripts/serve-published.mjs')], {
    cwd: repoRoot,
    env: { ...process.env, PORT: port, SITEBUILDER_SITE_ROOT: dir.siteRoot, SITEBUILDER_MEDIA_DIR: dir.mediaDir },
    detached: true,
    stdio: ['ignore', fd, fd],
  })
  closeSync(fd)
  child.unref()
  if (!child.pid) throw new Error(`Could not serve ${site.kit}.`)
  return { kit: site.kit, pid: child.pid, log }
}

function stop(servers: readonly Server[]) {
  for (const server of servers) {
    try {
      process.kill(-server.pid, 'SIGTERM')
    } catch {
      // Already gone.
    }
  }
}

function tail(file: string): string {
  try {
    return readFileSync(file, 'utf8').split('\n').slice(-200).join('\n')
  } catch {
    return '(no log)'
  }
}

async function waitReady(origin: string): Promise<void> {
  const url = new URL('/', origin).href
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {
      // Still starting.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 1000))
  }
  throw new Error(`${url} did not respond.`)
}

function report(sites: readonly SiteQualitySite[]) {
  for (const site of sites) {
    const lighthouse = new Set(site.lighthouse)
    console.log(`${site.kit} ${site.origin}`)
    for (const path of site.paths) console.log(`  ${path}  ${lighthouse.has(path) ? 'axe, lighthouse' : 'axe'}`)
  }
}

async function main() {
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
  process.chdir(repoRoot)
  const { SITE_KITS } = await import('../shared/kits')
  const kits = Object.values(SITE_KITS)
  for (const key of [SEEDED_DEMO, DEFAULT_THEME]) {
    if (!kits.some((kit) => kit.key === key)) throw new Error(`SITE_KITS has no ${key} kit, and the quality job serves it.`)
  }
  const sites = siteQualityManifest(kits)
  const root = join(repoRoot, '.data', 'site-quality')
  const dirs = await publishSites(root, kits)
  const servers: Server[] = []
  try {
    mkdirSync(join(root, 'logs'), { recursive: true })
    for (const site of sites) {
      const dir = dirs.get(site.kit)
      if (!dir) throw new Error(`No published files for ${site.kit}.`)
      servers.push(startServer(repoRoot, site, dir, join(root, 'logs', `${site.kit}.log`)))
    }
    await Promise.all(sites.map((site) => waitReady(site.origin)))
    writeSiteQualityManifest(join(repoRoot, SITE_QUALITY_MANIFEST), sites)
    report(sites)
  } catch (err) {
    for (const server of servers) {
      console.error(`--- ${server.kit} ---`)
      console.error(tail(server.log))
    }
    stop(servers)
    throw err
  }
}

if (isDirectRun()) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
