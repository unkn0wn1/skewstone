// Multisite stage 1 (ADR 0025, ADR 0021 "Disk layout"): where a site's database, media and published files live.
//
// The only place that turns a site into paths. `legacy` is the pre-move install: the database file the process was
// pointed at, plus the media and site-root env overrides. After the move, that site is `v2` like every other:
// <data>/sites/<site-id>/{site.db,media,releases…}. The site id is opaque and checked here so it can never climb out
// of the data root. Pure: no file is touched.
import { dirname, join } from 'node:path'
import type { ServiceCtx } from '../context'
import { demoMode } from '../demo-mode'
import { currentSandbox } from '../demo-sandbox'
import { AppError } from '../errors'

export type StorageRef = 'legacy' | 'v2'

export interface SitePaths {
  /** The site's SQLite file. */
  db: string
  /** Uploaded originals and renditions. */
  media: string
  /** `releases/` and the `current` symlink live here. */
  root: string
}

type PathEnv = { SITEBUILDER_MEDIA_DIR?: string; SITEBUILDER_SITE_ROOT?: string; [key: string]: string | undefined }

/** Today's paths for the one site on this install, given the database file it was opened from. */
export function legacySitePaths(dbFile: string, env: PathEnv = process.env): SitePaths {
  const dataRoot = dbFile === ':memory:' ? '.data' : dirname(dbFile)
  return {
    db: dbFile,
    media: env.SITEBUILDER_MEDIA_DIR ?? join(dataRoot, 'media'),
    root: env.SITEBUILDER_SITE_ROOT ?? dataRoot,
  }
}

let openedDbFile = ':memory:'
let openedPaths: SitePaths | null = null

/** The database file the process opened (server/utils/state setDbHandle). Before that, `:memory:`. */
export function setOpenedDbFile(dbFile: string, paths?: SitePaths): void {
  openedDbFile = dbFile
  openedPaths = paths ?? null
}

/**
 * The media folder of the site a context belongs to: `paths.media`.
 * A context without paths falls back the way the process always did: the demo sandbox's folder, else in demo mode
 * an error, else the legacy folder of the database file the process opened.
 */
export function mediaDirOf(ctx?: Pick<ServiceCtx, 'paths'>): string {
  if (ctx?.paths) return ctx.paths.media
  const sandbox = currentSandbox()
  if (sandbox) return sandbox.mediaPath
  if (demoMode()) throw new AppError('not_set_up', 'Demo mode has no process-wide media directory.')
  return (openedPaths ?? legacySitePaths(openedDbFile)).media
}

const SITE_ID = /^site_[A-Za-z0-9]{6,64}$/

/** True when a site id is safe to use as a directory name (generated ids only: `site_` and letters or digits). */
export function isSafeSiteId(id: string): boolean {
  return SITE_ID.test(id)
}

/** The v2 layout: one directory per site under the install's data root. */
export function v2SitePaths(dataRoot: string, siteId: string): SitePaths {
  if (!isSafeSiteId(siteId)) throw new Error(`"${siteId}" is not a valid site id for a directory.`)
  const dir = join(dataRoot, 'sites', siteId)
  return { db: join(dir, 'site.db'), media: join(dir, 'media'), root: dir }
}

/** A site's paths from its `install.db` row. */
export function sitePaths(
  site: { id: string; storageRef: StorageRef },
  opts: { dataRoot: string; legacyDbFile: string; env?: PathEnv },
): SitePaths {
  if (site.storageRef === 'legacy') return legacySitePaths(opts.legacyDbFile, opts.env)
  if (site.storageRef === 'v2') return v2SitePaths(opts.dataRoot, site.id)
  throw new Error(`Unknown storage_ref "${String((site as { storageRef: unknown }).storageRef)}".`)
}
