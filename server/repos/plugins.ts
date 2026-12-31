// Installed-plugin rows and usage scans. No business rules: the service decides what rows mean.
import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { StoredBlock } from '../../shared/blocks/registry'
import { eachBlock } from '../../shared/blocks/walk'
import type { Db } from '../db/client'
import { pages, pluginFiles, pluginSettings, plugins, siteParts, versions } from '../db/schema'

export type PluginRecord = typeof plugins.$inferSelect

export interface PluginBlockUsage {
  type: string
  label: string
  count: number
}

export interface PluginPageUsage {
  pageId: string
  title: string
  slug: string
  inDraft: boolean
  live: boolean
  href: string
  blocks: PluginBlockUsage[]
}

export interface PluginSitePartUsage {
  sitePartId: string
  kind: 'header' | 'footer'
  label: string
  inDraft: boolean
  live: boolean
  href: string
}

export interface PluginUsage {
  pageCount: number
  sitePartCount: number
  pages: PluginPageUsage[]
  siteParts: PluginSitePartUsage[]
}

export function findPluginByPluginId(db: Db, siteId: string, pluginId: string): PluginRecord | undefined {
  return db.select().from(plugins).where(and(eq(plugins.siteId, siteId), eq(plugins.pluginId, pluginId))).get()
}

/** Enabled packages on one site, in plugin id order. */
export function listEnabledPlugins(db: Db, siteId: string): PluginRecord[] {
  const rows = db.select().from(plugins).where(and(eq(plugins.siteId, siteId), eq(plugins.status, 'enabled'))).all()
  rows.sort((a, b) => (a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0))
  return rows
}

/** Stored byte sizes of every file shipped by installed plugins on one site. */
export function listPluginScriptSizes(db: Db, siteId: string): Map<string, Map<string, number>> {
  const rows = db
    .select({ pluginId: pluginFiles.pluginId, path: pluginFiles.path, size: pluginFiles.size })
    .from(pluginFiles)
    .where(eq(pluginFiles.siteId, siteId))
    .all()
  const out = new Map<string, Map<string, number>>()
  for (const row of rows) {
    let files = out.get(row.pluginId)
    if (!files) {
      files = new Map()
      out.set(row.pluginId, files)
    }
    files.set(row.path, row.size)
  }
  return out
}

/** Saved settings JSON documents per pluginId on one site. */
export function listPluginSettingsDocs(db: Db, siteId: string): Map<string, Record<string, unknown>> {
  const rows = db
    .select({ pluginId: pluginSettings.pluginId, doc: pluginSettings.doc })
    .from(pluginSettings)
    .where(eq(pluginSettings.siteId, siteId))
    .all()
  const out = new Map<string, Record<string, unknown>>()
  for (const row of rows) {
    if (row.doc && typeof row.doc === 'object' && !Array.isArray(row.doc)) {
      out.set(row.pluginId, row.doc)
    }
  }
  return out
}

function loadVersionDocs(db: Db, ids: Iterable<string>): Map<string, Record<string, unknown>> {
  const list = [...new Set(ids)]
  if (!list.length) return new Map()
  const rows = db.select({ id: versions.id, doc: versions.doc }).from(versions).where(inArray(versions.id, list)).all()
  const map = new Map<string, Record<string, unknown>>()
  for (const row of rows) {
    if (row.doc && typeof row.doc === 'object' && !Array.isArray(row.doc)) map.set(row.id, row.doc)
  }
  return map
}

function countBlocksByPlugin(doc: Record<string, unknown> | undefined, wanted: Set<string>): Map<string, Map<string, number>> {
  const byPlugin = new Map<string, Map<string, number>>()
  if (!doc || !Array.isArray(doc.blocks)) return byPlugin
  for (const { block } of eachBlock(doc.blocks as StoredBlock[])) {
    const slash = block.type.indexOf('/')
    if (slash <= 0) continue
    const pluginId = block.type.slice(0, slash)
    if (!wanted.has(pluginId)) continue
    let counts = byPlugin.get(pluginId)
    if (!counts) {
      counts = new Map()
      byPlugin.set(pluginId, counts)
    }
    counts.set(block.type, (counts.get(block.type) ?? 0) + 1)
  }
  return byPlugin
}

function mergeBlockCounts(
  draft: Map<string, number> | undefined,
  live: Map<string, number> | undefined,
  blockLabels: ReadonlyMap<string, string>,
): PluginBlockUsage[] {
  const source = draft ?? live
  if (!source) return []
  const types = new Set<string>([...source.keys(), ...(live?.keys() ?? [])])
  return [...types]
    .map((type) => ({
      type,
      label: blockLabels.get(type) ?? type.slice(type.indexOf('/') + 1),
      count: draft?.get(type) ?? live?.get(type) ?? 0,
    }))
    .sort((a, b) => a.label.localeCompare(b.label))
}

function collectPageUsage(
  db: Db,
  siteId: string,
  wanted: Set<string>,
  blockLabels: ReadonlyMap<string, string>,
  usageMap: Map<string, PluginUsage>,
) {
  const pageRows = db
    .select({
      id: pages.id,
      title: pages.title,
      slug: pages.slug,
      draft: pages.draftVersionId,
      live: pages.publishedVersionId,
    })
    .from(pages)
    .where(and(eq(pages.siteId, siteId), isNull(pages.deletedAt)))
    .all()
  const versionIds: string[] = []
  for (const page of pageRows) {
    if (page.draft) versionIds.push(page.draft)
    if (page.live) versionIds.push(page.live)
  }
  const docs = loadVersionDocs(db, versionIds)
  for (const page of pageRows) {
    const draftMap = countBlocksByPlugin(page.draft ? docs.get(page.draft) : undefined, wanted)
    const liveMap = page.live === page.draft ? draftMap : countBlocksByPlugin(page.live ? docs.get(page.live) : undefined, wanted)
    const matched = new Set<string>([...draftMap.keys(), ...liveMap.keys()])
    for (const pluginId of matched) {
      const entry = usageMap.get(pluginId)
      if (!entry) continue
      entry.pages.push({
        pageId: page.id,
        title: page.title,
        slug: page.slug,
        inDraft: draftMap.has(pluginId),
        live: liveMap.has(pluginId),
        href: `/pages/${page.id}`,
        blocks: mergeBlockCounts(draftMap.get(pluginId), liveMap.get(pluginId), blockLabels),
      })
    }
  }
}

function collectSitePartUsage(db: Db, siteId: string, wanted: Set<string>, usageMap: Map<string, PluginUsage>) {
  const partRows = db
    .select({
      id: siteParts.id,
      kind: siteParts.kind,
      label: siteParts.label,
      draft: siteParts.draftVersionId,
      live: siteParts.publishedVersionId,
    })
    .from(siteParts)
    .where(and(eq(siteParts.siteId, siteId), inArray(siteParts.kind, ['header', 'footer'])))
    .all()
  const versionIds: string[] = []
  for (const part of partRows) {
    if (part.draft) versionIds.push(part.draft)
    if (part.live) versionIds.push(part.live)
  }
  const docs = loadVersionDocs(db, versionIds)
  for (const part of partRows) {
    if (part.kind !== 'header' && part.kind !== 'footer') continue
    const draftId = part.draft ? docs.get(part.draft)?.pluginId : undefined
    const liveId = part.live === part.draft ? draftId : (part.live ? docs.get(part.live)?.pluginId : undefined)
    const matched = new Set<string>()
    if (typeof draftId === 'string' && wanted.has(draftId)) matched.add(draftId)
    if (typeof liveId === 'string' && wanted.has(liveId)) matched.add(liveId)
    for (const pluginId of matched) {
      const entry = usageMap.get(pluginId)
      if (!entry) continue
      entry.siteParts.push({
        sitePartId: part.id,
        kind: part.kind,
        label: part.label,
        inDraft: draftId === pluginId,
        live: liveId === pluginId,
        href: `/site-parts/${part.id}`,
      })
    }
  }
}

/** Where each installed plugin is placed across non-deleted pages and header/footer site parts. */
export function listPluginUsage(
  db: Db,
  siteId: string,
  pluginIds: readonly string[],
  blockLabels: ReadonlyMap<string, string> = new Map(),
): Map<string, PluginUsage> {
  const wanted = new Set(pluginIds)
  const usageMap = new Map<string, PluginUsage>()
  for (const pluginId of wanted) {
    usageMap.set(pluginId, { pageCount: 0, sitePartCount: 0, pages: [], siteParts: [] })
  }
  if (!wanted.size) return usageMap
  collectPageUsage(db, siteId, wanted, blockLabels, usageMap)
  collectSitePartUsage(db, siteId, wanted, usageMap)
  for (const usage of usageMap.values()) {
    usage.pages.sort((a, b) => a.title.localeCompare(b.title) || a.slug.localeCompare(b.slug))
    usage.siteParts.sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label))
    usage.pageCount = usage.pages.length
    usage.sitePartCount = usage.siteParts.length
  }
  return usageMap
}
