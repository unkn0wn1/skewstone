// Where `scripts/site.ts import` finds a copied install. A current copy is install.db
// plus sites/<id>/site.db. A pre-move copy still has sitebuilder.db.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'

export interface ImportCopy {
  db: string
  media: string
  site: string
  install?: string
}

interface SourceSite {
  id: string
  slug: string
  status: string
}

const SITE_ID = /^site_[A-Za-z0-9]{6,64}$/

function dataRoots(from: string): string[] {
  const nested = join(from, 'data')
  return nested === from ? [from] : [from, nested]
}

function siteDir(root: string, id: string): string {
  if (!SITE_ID.test(id)) throw new Error(`"${id}" is not a valid site id for a directory.`)
  return join(root, 'sites', id)
}

function v2Sites(root: string): SourceSite[] {
  const installPath = join(root, 'install.db')
  if (!existsSync(installPath) || !existsSync(join(root, 'sites'))) return []
  const install = new Database(installPath, { readonly: true, fileMustExist: true })
  try {
    const rows = install.prepare(`SELECT id, slug, status FROM sites WHERE status <> 'deleted'`).all() as SourceSite[]
    return rows.filter((row) => SITE_ID.test(row.id) && existsSync(join(siteDir(root, row.id), 'site.db')))
  } finally {
    install.close()
  }
}

function pickSite(sites: SourceSite[], site: string | null): SourceSite {
  const active = sites.filter((row) => row.status === 'active')
  if (site) {
    const key = site.trim()
    const matches = sites.filter((row) => row.id === key || row.slug.toLowerCase() === key.toLowerCase())
    if (!matches.length) {
      const known = active.map((row) => `${row.slug} (${row.id})`).join(', ')
      throw new Error(known ? `No site "${key}". Active sites: ${known}.` : `No site "${key}".`)
    }
    const live = matches.filter((row) => row.status === 'active')
    if (!live.length) throw new Error(`Site "${key}" is not active.`)
    if (live.length > 1) throw new Error(`"${key}" matches more than one active site.`)
    return live[0]!
  }
  if (active.length === 1) return active[0]!
  if (!active.length) throw new Error('The copy has no active site.')
  throw new Error(`This copy has more than one site (${active.map((row) => row.slug).join(', ')}). Pass --site <slug-or-id>.`)
}

/** A copy of a live install, or of a pre-move standalone file. Never a live directory. */
export function findImportCopy(from: string, site: string | null = null): ImportCopy {
  for (const root of dataRoots(from)) {
    const sites = v2Sites(root)
    if (!sites.length) continue
    const chosen = pickSite(sites, site)
    const dir = siteDir(root, chosen.id)
    return { db: join(dir, 'site.db'), media: join(dir, 'media'), site: dir, install: join(root, 'install.db') }
  }
  const classic = [join(from, 'data', 'sitebuilder.db'), join(from, 'sitebuilder.db')].find((path) => existsSync(path))
  if (!classic) {
    throw new Error(`No site database under ${from}. Looked for sites/<id>/site.db next to install.db, and for a pre-move sitebuilder.db.`)
  }
  return { db: classic, media: join(from, 'media'), site: join(from, 'site') }
}
