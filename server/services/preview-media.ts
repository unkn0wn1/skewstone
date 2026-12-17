// The file a builder preview may serve for one site. The preview media route and the screenshot camera
// both use this, so a photograph cannot read a different folder or a path that climbs out of renditions.
import { existsSync, realpathSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { servedFileType } from '../../shared/media-files'
import { mediaPaths } from './media'

/** A rendition, an svg, a video or an uploaded font, as the publisher names it under /media/. */
export const PREVIEW_MEDIA_NAME = /^med_[0-9A-Za-z]{26}(?:-[0-9A-Za-z]+)*\.[a-z0-9]+$/

const MEDIA_PREFIX = /^\/api\/v1\/(?:s\/[a-z0-9-]{1,48}\/)?preview\/media\/$/

export interface PreviewMediaFile {
  path: string
  mime: string
  attachment: boolean
}

/** The file name when `pathname` is this site's preview media prefix. Anything else, including another site, is null. */
export function mediaNameForPreview(pathname: string, mediaPrefix: string): string | null {
  if (!MEDIA_PREFIX.test(mediaPrefix) || !pathname.startsWith(mediaPrefix)) return null
  const name = pathname.slice(mediaPrefix.length)
  return PREVIEW_MEDIA_NAME.test(name) ? name : null
}

/**
 * The rendition file for `name` inside this site's media folder. Null when the name is not one we serve,
 * the file is missing, or the real path leaves the renditions directory (a `..` segment or a symlink).
 */
export function resolvePreviewMediaFile(mediaDir: string, name: string): PreviewMediaFile | null {
  if (!PREVIEW_MEDIA_NAME.test(name)) return null
  const served = servedFileType(name)
  if (!served) return null
  const root = renditionRoot(mediaDir)
  if (!root) return null
  const candidate = join(root, name)
  if (!existsSync(candidate)) return null
  let real: string
  try {
    real = realpathSync(candidate)
  } catch {
    return null
  }
  if (real !== root && !real.startsWith(root + sep)) return null
  return { path: real, mime: served.mime, attachment: served.attachment }
}

/** Bytes of a resolved preview file. The camera fulfills the request with these; the HTTP route streams the path. */
export function readPreviewMediaFile(file: PreviewMediaFile): Buffer {
  return readFileSync(file.path)
}

function renditionRoot(mediaDir: string): string | null {
  if (!mediaDir) return null
  try {
    return realpathSync(mediaPaths(mediaDir).renditions)
  } catch {
    return null
  }
}
