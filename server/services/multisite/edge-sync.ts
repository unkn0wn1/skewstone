// Multisite: keep edge/sites.conf in step with install.db, so a new site, an archived one or a domain change reaches
// nginx without anyone running scripts/edge-config.ts by hand. The builder writes the file (only when its text
// changes); the nginx container's entrypoint sees the change, runs nginx -t, and reloads only if that passes.
// On when multisite is on and <data>/edge exists (the go-live doc creates it). Off with SITEBUILDER_EDGE_SYNC=0.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { writeEdgeConfig } from './edge'
import type { Multisite } from './state'

type EdgeEnv = { SITEBUILDER_EDGE_SYNC?: string; SITEBUILDER_EDGE_DIR?: string; SITEBUILDER_EDGE_SITES_ROOT?: string; PUBLIC_HOST?: string; BUILDER_HOST?: string; PREVIEW_HOST?: string; [k: string]: string | undefined }

/** Hostnames the nginx template already serves, so sites.conf does not declare them again. */
export function edgeSkipHosts(env: EdgeEnv = process.env): string[] {
  return [env.PUBLIC_HOST, env.BUILDER_HOST, env.PREVIEW_HOST].filter((h): h is string => !!h && h !== '_')
}

/** Where to write, or null when edge sync is off for this install. */
export function edgeTarget(ms: Pick<Multisite, 'dataRoot'>, env: EdgeEnv = process.env): { dir: string; sitesRoot: string } | null {
  if (env.SITEBUILDER_EDGE_SYNC === '0') return null
  const dir = env.SITEBUILDER_EDGE_DIR ?? join(ms.dataRoot, 'edge')
  if (!existsSync(dir)) return null
  // The path nginx sees for <data>/sites (the compose file mounts it there, read only).
  return { dir, sitesRoot: env.SITEBUILDER_EDGE_SITES_ROOT ?? '/var/lib/sitebuilder/sites' }
}

/** Rewrite sites.conf if install.db changed it. Never throws: a failure is logged and the old file stays. */
export function syncEdgeConfig(ms: Pick<Multisite, 'install' | 'dataRoot'>, env: EdgeEnv = process.env): boolean {
  const target = edgeTarget(ms, env)
  if (!target) return false
  try {
    const wrote = writeEdgeConfig(ms.install, target.dir, { sitesRoot: target.sitesRoot, skipHosts: edgeSkipHosts(env) })
    if (wrote) console.log(JSON.stringify({ level: 'info', msg: 'edge config rewritten', path: join(target.dir, 'sites.conf') }))
    return wrote
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', msg: 'edge config sync failed', error: err instanceof Error ? err.message : String(err) }))
    return false
  }
}
