// Which site `scripts/republish.ts` re-renders. Pure: no database and no files.
import { dirname, join } from 'node:path'

export interface SiteChoice {
  id: string
  slug: string
  status: string
}

/** `SITEBUILDER_DB_PATH` is the data-root hint and the pre-move file, not the live database. */
export function installPathsFromEnv(env: NodeJS.ProcessEnv = process.env): { legacyDb: string; dataRoot: string; installPath: string } {
  const hinted = env.SITEBUILDER_DB_PATH ?? '.data/sitebuilder.db'
  const hintedFile = hinted === ':memory:' ? '.data/sitebuilder.db' : hinted
  const dataRoot = env.SITEBUILDER_SITES_DATA_ROOT ?? (hinted === ':memory:' ? '.data' : dirname(hinted))
  const installPath = env.SITEBUILDER_INSTALL_DB ?? join(dirname(hintedFile), 'install.db')
  return { legacyDb: hintedFile, dataRoot, installPath }
}

export interface RepublishArgs {
  help: boolean
  all: boolean
  site: string | null
}

/** argv after the script name. `--` is ignored, the way npm forwards arguments. */
export function parseRepublishArgs(argv: string[]): RepublishArgs {
  const args = argv.filter((a) => a !== '--')
  if (args.includes('--help') || args.includes('-h')) return { help: true, all: false, site: null }
  const all = args.includes('--all')
  const flags = args.filter((a) => a.startsWith('--') && a !== '--all')
  if (flags.length) throw new Error(`Unknown option ${flags[0]}.`)
  const rest = args.filter((a) => !a.startsWith('--'))
  if (all && rest.length) throw new Error('Pass a site slug or id, or --all, not both.')
  if (!all && rest.length === 0) throw new Error('Pass a site slug or id, or --all.')
  if (rest.length > 1) throw new Error('Pass one site slug or id.')
  return { help: false, all, site: rest[0] ?? null }
}

/**
 * Active sites for `--all`, or the one site named by slug or id.
 * A slug match ignores case. An inactive match is refused rather than skipped.
 */
export function selectRepublishSites<T extends SiteChoice>(sites: readonly T[], choice: { all: boolean; site: string | null }): T[] {
  const active = sites.filter((s) => s.status === 'active')
  if (choice.all) {
    if (!active.length) throw new Error('No active site.')
    return [...active]
  }
  const key = (choice.site ?? '').trim()
  const matches = sites.filter((s) => s.id === key || s.slug.toLowerCase() === key.toLowerCase())
  if (!matches.length) {
    const known = active.map((s) => `${s.slug} (${s.id})`).join(', ')
    throw new Error(known ? `No site "${key}". Active sites: ${known}.` : `No site "${key}".`)
  }
  const live = matches.filter((s) => s.status === 'active')
  if (!live.length) throw new Error(`Site "${key}" is not active.`)
  if (live.length > 1) throw new Error(`"${key}" matches more than one active site.`)
  return live
}

/**
 * One site for a command with an optional slug or id.
 * One active site needs no argument. Several sites do.
 */
export function selectOneSite<T extends SiteChoice>(sites: readonly T[], site: string | null): T {
  if (site) return selectRepublishSites(sites, { all: false, site })[0]!
  const active = sites.filter((s) => s.status === 'active')
  if (active.length === 1) return active[0]!
  if (!active.length) throw new Error('No active site.')
  throw new Error(`This install has more than one site (${active.map((s) => s.slug).join(', ')}). Pass --site <slug-or-id>.`)
}

export const REPUBLISH_USAGE = `Usage: npx tsx scripts/republish.ts <slug-or-id>
       npx tsx scripts/republish.ts --all

Re-renders every live page of that site into a new release. Drafts stay drafts.
Run it with the builder stopped.

SITEBUILDER_DB_PATH finds the data directory (default .data/sitebuilder.db). It is
the pre-move path, not the live database. Each site is sites/<id>/site.db under
that directory, or under SITEBUILDER_SITES_DATA_ROOT when that is set. install.db
sits next to the pre-move path unless SITEBUILDER_INSTALL_DB is set.`
