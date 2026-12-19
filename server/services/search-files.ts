// Search files in a release. The caller loads page rows; this module does not touch the database.
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { cacheTags } from '../../shared/cache-tags'
import type { PageDoc } from '../../shared/page'
import { buildSearchIndex } from '../../shared/search-index'
import { SEARCH_JS } from '../theme/search-js'
import { cspWithFrameAncestors, htmlPathFor, type SiteRenderContext } from './render'

interface ReleasePages {
  pages: Record<string, { path: string }>
}

export function searchCacheLines(site: SiteRenderContext, siteId: string): string {
  if (!site.search?.enabled) return ''
  const tags = cacheTags(siteId, ['search', 'shell']).join(' ')
  return `"/search/index.json" "${tags}";\n"/search.js" "${tags}";\n`
}

function unescapeHtml(value: string): string {
  return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
}

export function scriptFlags(dest: string, manifest: ReleasePages) {
  const cspEntries: { uri: string; value: string }[] = []
  let needsHeaderJs = false
  let needsSearchJs = false
  let needsHeroJs = false
  let needsThermometerJs = false
  let needsGlassJs = false
  for (const entry of Object.values(manifest.pages)) {
    const file = join(dest, htmlPathFor(entry.path))
    if (!existsSync(file)) continue
    const html = readFileSync(file, 'utf8')
    if (html.includes('src="/header.js"')) needsHeaderJs = true
    if (html.includes('src="/search.js"')) needsSearchJs = true
    if (html.includes('src="/hero.js"')) needsHeroJs = true
    if (html.includes('src="/thermometer.js"')) needsThermometerJs = true
    if (html.includes('src="/glass.js"')) needsGlassJs = true
    const match = html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)
    if (match?.[1]) cspEntries.push({ uri: entry.path, value: cspWithFrameAncestors(unescapeHtml(match[1])) })
  }
  return { cspEntries, needsHeaderJs, needsSearchJs, needsHeroJs, needsThermometerJs, needsGlassJs }
}

export function saveSearchFiles(input: {
  dest: string
  site: SiteRenderContext
  manifest: ReleasePages
  docs: Record<string, PageDoc>
  meta: Map<string, { locale: string; isSystem: boolean }>
  needsSearchJs: boolean
  writeNew: (path: string, body: string) => void
}) {
  const indexPath = join(input.dest, 'search', 'index.json')
  const searchScript = join(input.dest, 'search.js')
  if (!input.site.search?.enabled) {
    if (existsSync(indexPath)) unlinkSync(indexPath)
    if (existsSync(searchScript)) unlinkSync(searchScript)
    return
  }
  const media: Record<string, { alt: string | null; decorative: boolean }> = {}
  for (const [id, entry] of Object.entries(input.site.media)) media[id] = { alt: entry.alt, decorative: entry.decorative }
  const sources = []
  for (const [id, entry] of Object.entries(input.manifest.pages)) {
    const doc = input.docs[id]
    if (!doc) continue
    const page = input.meta.get(id)
    sources.push({
      path: entry.path,
      locale: page?.locale ?? 'en',
      title: doc.title,
      description: doc.seo.description?.trim() ?? '',
      seoTitle: doc.seo.title,
      blocks: doc.blocks,
      noindex: doc.seo.noindex === true,
      hideFromSearch: doc.seo.hideFromSearch === true,
      isSystem: page?.isSystem === true,
    })
  }
  input.writeNew(indexPath, JSON.stringify(buildSearchIndex(sources, media)))
  if (input.needsSearchJs) input.writeNew(searchScript, SEARCH_JS)
  else if (existsSync(searchScript)) unlinkSync(searchScript)
}
