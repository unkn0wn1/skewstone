// Snapshot capture/restore for plugin and component-style manage writes (ADR 0029).
import { and, eq } from 'drizzle-orm'
import { componentSettings, pluginFiles, pluginProposals, pluginSettings, plugins } from '../../db/schema'
import { audit } from '../audit'
import { saveComponentSettings } from '../components'
import { iso, type ActingAs, type ServiceCtx } from '../context'
import { AppError } from '../errors'
import { queuePluginRebuild } from '../publish'
import { applyPluginRegistry } from '../plugins/load'
import { disablePlugin, enablePlugin, uninstallPlugin } from '../plugins/lifecycle'
import type { OperationUndo } from './undo'

type PluginStatus = 'enabled' | 'disabled' | 'pending_owner'

type PackageFile = { id: string; path: string; sha256: string; size: number; bytesB64: string }

type PackageSnap = {
  row: {
    id: string
    pluginId: string
    name: string
    version: string
    coreRange: string
    contentHash: string
    trust: 'official' | 'self'
    signingKeyId: string | null
    status: PluginStatus
    statusMessage: string | null
    manifestJson: Record<string, unknown>
    permissionsJson: string[]
    cspJson: Record<string, string[]>
    installedBy: string
    installedAt: string
    updatedAt: string
  }
  files: PackageFile[]
}

function pluginRef(input: unknown): string {
  const raw = input as { plugin_id?: string; pluginId?: string; id?: string; type?: string }
  return raw.plugin_id ?? raw.pluginId ?? raw.id ?? ''
}

function findPlugin(ctx: ServiceCtx, id: string) {
  const byRow = ctx.db.select().from(plugins).where(and(eq(plugins.siteId, ctx.siteId), eq(plugins.id, id))).get()
  if (byRow) return byRow
  return ctx.db.select().from(plugins).where(and(eq(plugins.siteId, ctx.siteId), eq(plugins.pluginId, id))).get()
}

function packageSnapshot(ctx: ServiceCtx, row: typeof plugins.$inferSelect): PackageSnap {
  const files = ctx.db
    .select()
    .from(pluginFiles)
    .where(and(eq(pluginFiles.siteId, ctx.siteId), eq(pluginFiles.pluginId, row.pluginId)))
    .all()
  return {
    row: {
      id: row.id,
      pluginId: row.pluginId,
      name: row.name,
      version: row.version,
      coreRange: row.coreRange,
      contentHash: row.contentHash,
      trust: row.trust,
      signingKeyId: row.signingKeyId,
      status: row.status,
      statusMessage: row.statusMessage,
      manifestJson: row.manifestJson as Record<string, unknown>,
      permissionsJson: row.permissionsJson,
      cspJson: row.cspJson as Record<string, string[]>,
      installedBy: row.installedBy,
      installedAt: row.installedAt,
      updatedAt: row.updatedAt,
    },
    files: files.map((f) => ({
      id: f.id,
      path: f.path,
      sha256: f.sha256,
      size: f.size,
      bytesB64: Buffer.from(f.bytes).toString('base64'),
    })),
  }
}

function restorePackage(ctx: ServiceCtx, snap: PackageSnap) {
  const existing = ctx.db.select().from(plugins).where(and(eq(plugins.siteId, ctx.siteId), eq(plugins.pluginId, snap.row.pluginId))).get()
  if (existing) {
    ctx.db.delete(pluginFiles).where(and(eq(pluginFiles.siteId, ctx.siteId), eq(pluginFiles.pluginId, snap.row.pluginId))).run()
    ctx.db.delete(plugins).where(eq(plugins.id, existing.id)).run()
  }
  ctx.db
    .insert(plugins)
    .values({
      id: snap.row.id,
      siteId: ctx.siteId,
      pluginId: snap.row.pluginId,
      name: snap.row.name,
      version: snap.row.version,
      coreRange: snap.row.coreRange,
      contentHash: snap.row.contentHash,
      trust: snap.row.trust,
      signingKeyId: snap.row.signingKeyId,
      status: snap.row.status,
      statusMessage: snap.row.statusMessage,
      manifestJson: snap.row.manifestJson,
      permissionsJson: snap.row.permissionsJson,
      cspJson: snap.row.cspJson,
      installedBy: snap.row.installedBy,
      installedAt: snap.row.installedAt,
      updatedAt: snap.row.updatedAt,
    })
    .run()
  for (const f of snap.files) {
    ctx.db
      .insert(pluginFiles)
      .values({
        id: f.id,
        siteId: ctx.siteId,
        pluginId: snap.row.pluginId,
        path: f.path,
        sha256: f.sha256,
        size: f.size,
        bytes: Buffer.from(f.bytesB64, 'base64'),
      })
      .run()
  }
}

function pluginIdFromInstallInput(input: unknown): string | null {
  const raw = input as { plugin_id?: string; files?: Record<string, string> }
  if (typeof raw.plugin_id === 'string' && raw.plugin_id.trim()) return raw.plugin_id.trim()
  const json = raw.files?.['plugin.json']
  if (typeof json !== 'string') return null
  try {
    const parsed = JSON.parse(json) as { id?: unknown }
    return typeof parsed.id === 'string' ? parsed.id : null
  } catch {
    return null
  }
}

export const savePluginSettingsUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = pluginRef(input)
    const row = findPlugin(ctx, id)
    if (!row) return { missing: true }
    const settings = ctx.db
      .select()
      .from(pluginSettings)
      .where(and(eq(pluginSettings.siteId, ctx.siteId), eq(pluginSettings.pluginId, row.pluginId)))
      .get()
    return { pluginId: row.pluginId, existed: !!settings, doc: settings ? structuredClone(settings.doc) : {} }
  },
  after: (_ctx, _input, result, before) => {
    const r = result as { status?: string }
    if (r.status === 'needs_origin_confirm') return { ...(before as object), noop: true }
    return { ...(before as object), noop: false }
  },
  restore: async (ctx, snap, actor) => {
    const s = snap as { noop?: boolean; missing?: boolean; pluginId: string; existed: boolean; doc: Record<string, unknown> }
    if (s.noop || s.missing) return
    const where = and(eq(pluginSettings.siteId, ctx.siteId), eq(pluginSettings.pluginId, s.pluginId))
    const existing = ctx.db.select().from(pluginSettings).where(where).get()
    if (!s.existed) {
      if (existing) ctx.db.delete(pluginSettings).where(where).run()
    } else if (existing) {
      ctx.db.update(pluginSettings).set({ doc: s.doc, updatedAt: iso(ctx), updatedBy: actor.id }).where(where).run()
    } else {
      ctx.db.insert(pluginSettings).values({ siteId: ctx.siteId, pluginId: s.pluginId, doc: s.doc, updatedAt: iso(ctx), updatedBy: actor.id }).run()
    }
    await applyPluginRegistry(ctx)
    queuePluginRebuild(ctx, actor)
  },
}

export const setPluginCssUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = pluginRef(input)
    const row = findPlugin(ctx, id)
    if (!row) return { missing: true }
    const settings = ctx.db
      .select()
      .from(pluginSettings)
      .where(and(eq(pluginSettings.siteId, ctx.siteId), eq(pluginSettings.pluginId, row.pluginId)))
      .get()
    return { pluginId: row.pluginId, existed: !!settings, css: settings?.css ?? null, doc: settings ? structuredClone(settings.doc) : {} }
  },
  restore: async (ctx, snap, actor) => {
    const s = snap as { missing?: boolean; pluginId: string; existed: boolean; css: string | null; doc: Record<string, unknown> }
    if (s.missing) return
    const where = and(eq(pluginSettings.siteId, ctx.siteId), eq(pluginSettings.pluginId, s.pluginId))
    const existing = ctx.db.select().from(pluginSettings).where(where).get()
    if (!s.existed) {
      if (existing) {
        const docEmpty = !existing.doc || Object.keys(existing.doc as object).length === 0
        if (docEmpty) ctx.db.delete(pluginSettings).where(where).run()
        else ctx.db.update(pluginSettings).set({ css: null, updatedAt: iso(ctx), updatedBy: actor.id }).where(where).run()
      }
    } else if (existing) {
      ctx.db.update(pluginSettings).set({ css: s.css, updatedAt: iso(ctx), updatedBy: actor.id }).where(where).run()
    } else {
      ctx.db
        .insert(pluginSettings)
        .values({ siteId: ctx.siteId, pluginId: s.pluginId, doc: s.doc, css: s.css, updatedAt: iso(ctx), updatedBy: actor.id })
        .run()
    }
    await applyPluginRegistry(ctx)
    queuePluginRebuild(ctx, actor)
  },
}

export const setPluginEnabledUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = pluginRef(input)
    const row = findPlugin(ctx, id)
    if (!row) return { missing: true }
    return { pluginId: row.pluginId, status: row.status }
  },
  restore: async (ctx, snap, actor) => {
    const s = snap as { missing?: boolean; pluginId: string; status: PluginStatus }
    if (s.missing) return
    const row = findPlugin(ctx, s.pluginId)
    if (!row || row.status === s.status) return
    if (s.status === 'enabled') await enablePlugin(ctx, actor, row.id)
    else if (s.status === 'disabled') {
      if (row.status === 'pending_owner') {
        ctx.db.update(plugins).set({ status: 'disabled', statusMessage: null, updatedAt: iso(ctx) }).where(eq(plugins.id, row.id)).run()
        await applyPluginRegistry(ctx)
        queuePluginRebuild(ctx, actor)
      } else await disablePlugin(ctx, actor, row.id)
    } else {
      ctx.db.update(plugins).set({ status: 'pending_owner', statusMessage: null, updatedAt: iso(ctx) }).where(eq(plugins.id, row.id)).run()
      await applyPluginRegistry(ctx)
      queuePluginRebuild(ctx, actor)
    }
  },
}

export const setComponentStyleUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const type = (input as { type?: string }).type ?? ''
    const row = ctx.db.select().from(componentSettings).where(and(eq(componentSettings.siteId, ctx.siteId), eq(componentSettings.type, type))).get()
    if (!row) return { type, existed: false }
    return {
      type,
      existed: true,
      css: row.css,
      defaults: structuredClone(row.defaults),
      glass: structuredClone(row.glass),
    }
  },
  restore: (ctx, snap, actor) => {
    const s = snap as {
      type: string
      existed: boolean
      css?: string | null
      defaults?: Record<string, unknown>
      glass?: unknown
    }
    const where = and(eq(componentSettings.siteId, ctx.siteId), eq(componentSettings.type, s.type))
    if (!s.existed) {
      ctx.db.delete(componentSettings).where(where).run()
      return
    }
    saveComponentSettings(ctx, actor, s.type, {
      css: s.css ?? '',
      defaults: s.defaults ?? {},
      glass: (s.glass ?? null) as never,
    })
  },
}

export const installPluginUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const pluginId = pluginIdFromInstallInput(input)
    if (!pluginId) return { prior: null }
    const row = findPlugin(ctx, pluginId)
    return { prior: row ? packageSnapshot(ctx, row) : null }
  },
  after: (_ctx, _input, result, before) => {
    const r = result as { status?: string; pluginId?: string; id?: string }
    if (r.status === 'needs_trust' || r.status === 'needs_origin_confirm') return { ...(before as object), noop: true }
    return { ...(before as object), pluginId: r.pluginId ?? null, rowId: r.id ?? null, noop: false }
  },
  restore: async (ctx, snap, actor) => {
    const s = snap as { noop?: boolean; prior: PackageSnap | null; pluginId?: string | null }
    if (s.noop) return
    if (s.prior) {
      const current = findPlugin(ctx, s.prior.row.pluginId)
      if (current) await uninstallPlugin(ctx, actor, current.id)
      restorePackage(ctx, s.prior)
      await applyPluginRegistry(ctx)
      queuePluginRebuild(ctx, actor)
      audit(ctx, actor, 'plugin.enabled', { type: 'plugin', id: s.prior.row.id }, { pluginId: s.prior.row.pluginId, via: 'undo' })
      return
    }
    if (s.pluginId) {
      const row = findPlugin(ctx, s.pluginId)
      if (row) await uninstallPlugin(ctx, actor, row.id)
    }
  },
}

export const removePluginUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = pluginRef(input)
    const row = findPlugin(ctx, id)
    if (!row) return { missing: true }
    return { missing: false, package: packageSnapshot(ctx, row) }
  },
  restore: async (ctx, snap, actor) => {
    const s = snap as { missing?: boolean; package: PackageSnap }
    if (s.missing) return
    if (findPlugin(ctx, s.package.row.pluginId)) {
      throw new AppError('conflict', 'Cannot undo this plugin remove: the plugin is installed again.', undefined, { conflicts: ['plugin'] })
    }
    restorePackage(ctx, s.package)
    await applyPluginRegistry(ctx)
    queuePluginRebuild(ctx, actor)
    audit(ctx, actor, 'plugin.enabled', { type: 'plugin', id: s.package.row.id }, { pluginId: s.package.row.pluginId, via: 'undo' })
  },
}

export const decidePluginUndo: OperationUndo = {
  kind: 'snapshot',
  capture: (ctx, input) => {
    const id = (input as { id?: string }).id ?? ''
    const decision = (input as { decision?: string }).decision
    const proposal = ctx.db.select().from(pluginProposals).where(and(eq(pluginProposals.siteId, ctx.siteId), eq(pluginProposals.id, id))).get()
    if (proposal) {
      return {
        kind: 'proposal' as const,
        proposalId: proposal.id,
        status: proposal.status,
        decidedBy: proposal.decidedBy,
        decidedAt: proposal.decidedAt,
        decision,
      }
    }
    const row = findPlugin(ctx, id)
    if (!row) return { kind: 'missing' as const }
    return { kind: 'installed' as const, pluginId: row.pluginId, status: row.status, decision }
  },
  after: (ctx, input, result, before) => {
    const r = result as { status?: string; pluginId?: string; id?: string }
    return { ...(before as object), afterStatus: r.status ?? null, afterPluginId: r.pluginId ?? r.id ?? null, inputId: (input as { id?: string }).id }
  },
  restore: async (ctx, snap, actor) => {
    const s = snap as {
      kind: 'proposal' | 'installed' | 'missing'
      proposalId?: string
      status?: string
      decidedBy?: string | null
      decidedAt?: string | null
      pluginId?: string
      decision?: string
      afterPluginId?: string | null
    }
    if (s.kind === 'missing') return
    if (s.kind === 'proposal') {
      if (s.decision === 'approve' && s.afterPluginId) {
        const row = findPlugin(ctx, s.afterPluginId)
        if (row) await uninstallPlugin(ctx, actor, row.id)
      }
      if (s.proposalId && s.status) {
        ctx.db
          .update(pluginProposals)
          .set({ status: s.status as 'pending' | 'approved' | 'rejected', decidedBy: s.decidedBy ?? null, decidedAt: s.decidedAt ?? null })
          .where(eq(pluginProposals.id, s.proposalId))
          .run()
      }
      return
    }
    // pending_owner approve → restore prior status
    if (s.pluginId && s.status) {
      const row = findPlugin(ctx, s.pluginId)
      if (!row) return
      if (row.status === s.status) return
      if (s.status === 'enabled') await enablePlugin(ctx, actor, row.id)
      else if (s.status === 'disabled') await disablePlugin(ctx, actor, row.id)
      else {
        ctx.db.update(plugins).set({ status: 'pending_owner', statusMessage: null, updatedAt: iso(ctx) }).where(eq(plugins.id, row.id)).run()
        await applyPluginRegistry(ctx)
        queuePluginRebuild(ctx, actor)
      }
    }
  },
}
