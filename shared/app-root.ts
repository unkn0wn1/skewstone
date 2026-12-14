// The directory that holds scripts/demo-media, plugins/official and package.json.
//
// In the Nitro bundle, import.meta.url is file:///_entry.js, so a climb from that URL starts at /
// and never sees /app/scripts/demo-media. The working directory is / in the image, so it misses
// those files too. SITEBUILDER_APP_ROOT is the root the image sets (/app).
//
// Tests and tsx scripts load this file for real, so with the variable unset the root is the
// nearest ancestor of this module that contains scripts/demo-media. A built server with the
// variable unset uses /app when that directory contains the photos. A built server started
// from a checkout (the API tests, and `node .output/server/index.mjs`) uses that checkout
// when neither the module nor /app has the photos. A working directory of `/` does not qualify.
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const MARKER = 'scripts/demo-media'
const MAX_CLIMB = 12
/** Where the production image copies the checkout. Nitro's bundle URL does not point here. */
export const IMAGE_APP_ROOT = '/app'

let walked: string | undefined

function hasMarker(dir: string): boolean {
  return existsSync(join(dir, MARKER))
}

/** Nearest ancestor of `start` that contains `scripts/demo-media`. */
export function appRootFrom(start: string): string {
  let dir = start
  for (let i = 0; i < MAX_CLIMB; i++) {
    if (hasMarker(dir)) return dir
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  throw new Error(`Could not find ${MARKER} above ${start}. Set SITEBUILDER_APP_ROOT to the directory that contains it.`)
}

/**
 * `moduleDir` is the directory of this module. In the Nitro bundle that is `/`
 * (`file:///_entry.js`). `imageRoot` is the image layout, used when the walk cannot see the photos.
 * `cwd` is the last candidate, and only when it contains the photos: the built server started from
 * a checkout. It loses to `imageRoot`, so a container working directory of `/` is not the root.
 */
export function resolveAppRoot(moduleDir: string, envValue: string | undefined, imageRoot = IMAGE_APP_ROOT, cwd = process.cwd()): string {
  const configured = envValue?.trim()
  if (configured) {
    if (!hasMarker(configured)) throw new Error(`SITEBUILDER_APP_ROOT (${configured}) has no ${MARKER}.`)
    return configured
  }
  try {
    return appRootFrom(moduleDir)
  } catch (error) {
    if (hasMarker(imageRoot)) return imageRoot
    if (hasMarker(cwd)) return cwd
    throw error
  }
}

/** The install root. The working directory is the last candidate, and only when it holds the photos. */
export function appRoot(): string {
  const configured = process.env.SITEBUILDER_APP_ROOT?.trim()
  if (configured) return resolveAppRoot(dirname(fileURLToPath(import.meta.url)), configured)
  walked ??= resolveAppRoot(dirname(fileURLToPath(import.meta.url)), undefined)
  return walked
}
