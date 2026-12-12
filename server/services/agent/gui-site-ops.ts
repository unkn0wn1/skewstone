// GUI adapters for redirects, embeds, media bin, page manage, memory, audit, backups, jobs, system.
// Binary media upload/view, auth, preview stay HTTP. Backup key/settings + embed archive + memory accept are GUI_ONLY.
import { z } from 'zod'
import { can } from '../../../shared/roles'
import type { ServiceCtx } from '../context'
import { forbidden } from '../errors'
import { MEMORY_MAX_CHARS, acceptMemory, addMemory, deleteMemory, listMemory } from '../memory'
import { binMedia, listMediaBin, restoreMediaFromBin } from '../media'
import { binPage, listBin, listVersions, restoreFromBin, restoreVersion } from '../pages'
import { unpublishPage } from '../publish'
import { createRedirect, deleteRedirect, listRedirects } from '../redirects'
import { archiveEmbed, createEmbed, embedScreen } from '../site'
import {
  createBackupKey,
  jobStatus,
  listAudit,
  listBackups,
  startBackup,
  updateBackupSettings,
} from '../site-admin'
import { systemPaths, systemStatus } from '../system'
import { dbPath } from '../../utils/state'
import type { Principal } from './principal'

const none = z.object({}).strict()

function need(principal: Principal, action: Parameters<typeof can>[1], what: string): void {
  if (!can(principal.actor, action)) throw forbidden(`You may not ${what}.`)
}

export const GuiSiteI = {
  listRedirects: none,
  createRedirect: z
    .object({
      fromPath: z.string().max(300),
      toPath: z.string().max(500),
      statusCode: z.union([z.literal(301), z.literal(302)]).optional(),
    })
    .strict(),
  deleteRedirect: z.object({ redirect_id: z.string().trim().min(1).max(80) }).strict(),
  embedScreen: none,
  createEmbed: z
    .object({
      provider: z.string().min(1).max(40),
      name: z.string().trim().min(1).max(100),
      config: z.record(z.string().max(40), z.string().max(4000)),
    })
    .strict(),
  archiveEmbed: z.object({ embed_id: z.string().trim().min(1).max(80) }).strict(),
  deleteMedia: z.object({ media_id: z.string().trim().min(1).max(80) }).strict(),
  listDeletedMedia: none,
  restoreDeletedMedia: z.object({ media_id: z.string().trim().min(1).max(80) }).strict(),
  deletePage: z.object({ page_id: z.string().trim().min(1).max(80) }).strict(),
  listDeletedPages: none,
  restoreDeletedPage: z.object({ page_id: z.string().trim().min(1).max(80) }).strict(),
  unpublishPage: z
    .object({
      page_id: z.string().trim().min(1).max(80),
      redirectTo: z.string().max(300).nullish(),
    })
    .strict(),
  listPageVersions: z.object({ page_id: z.string().trim().min(1).max(80) }).strict(),
  restorePageVersion: z
    .object({
      page_id: z.string().trim().min(1).max(80),
      version_id: z.string().trim().min(1).max(80),
    })
    .strict(),
  listMemory: none,
  addMemory: z.object({ scope: z.enum(['site', 'user']), text: z.string().trim().min(1).max(MEMORY_MAX_CHARS) }).strict(),
  deleteMemory: z.object({ memory_id: z.string().trim().min(1).max(80) }).strict(),
  acceptMemory: z.object({ memory_id: z.string().trim().min(1).max(80) }).strict(),
  readAudit: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      targetType: z.string().max(40).optional(),
      targetId: z.string().max(64).optional(),
      actorId: z.string().max(64).optional(),
    })
    .strict(),
  listBackups: z.object({ banner: z.coerce.boolean().optional() }).strict(),
  createBackup: none,
  backupKey: z.object({ replace: z.boolean().optional() }).strict(),
  backupSettings: z.object({ dir: z.string().max(500).nullable().optional(), encrypt: z.boolean().optional() }).strict(),
  getJob: z.object({ job_id: z.string().trim().min(1).max(80) }).strict(),
  getSystem: none,
}

export const GuiSite = {
  listRedirects: (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'redirect.manage', 'manage redirects')
    return { items: listRedirects(ctx) }
  },
  createRedirect: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.createRedirect>) =>
    createRedirect(ctx, principal.actor, input),
  deleteRedirect: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.deleteRedirect>) => {
    deleteRedirect(ctx, principal.actor, input.redirect_id)
    return { ok: true as const }
  },
  embedScreen: (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'embed.read', 'read embeds')
    return embedScreen(ctx)
  },
  createEmbed: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.createEmbed>) =>
    createEmbed(ctx, principal.actor, input),
  archiveEmbed: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.archiveEmbed>) =>
    archiveEmbed(ctx, principal.actor, input.embed_id),
  deleteMedia: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.deleteMedia>) => {
    binMedia(ctx, principal.actor, input.media_id)
    return { ok: true as const }
  },
  listDeletedMedia: (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'media.delete', 'see the media bin')
    return { items: listMediaBin(ctx) }
  },
  restoreDeletedMedia: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.restoreDeletedMedia>) =>
    restoreMediaFromBin(ctx, principal.actor, input.media_id),
  deletePage: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.deletePage>) => {
    binPage(ctx, principal.actor, input.page_id)
    return { ok: true as const }
  },
  listDeletedPages: (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'page.restoreFromBin', 'see the bin')
    return { items: listBin(ctx) }
  },
  restoreDeletedPage: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.restoreDeletedPage>) =>
    restoreFromBin(ctx, principal.actor, input.page_id),
  unpublishPage: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.unpublishPage>) =>
    unpublishPage(ctx, principal.actor, input.page_id, input.redirectTo ?? null),
  listPageVersions: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.listPageVersions>) => {
    need(principal, 'page.read', 'read pages')
    return { items: listVersions(ctx, input.page_id) }
  },
  restorePageVersion: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.restorePageVersion>) =>
    restoreVersion(ctx, principal.actor, input.page_id, input.version_id),
  listMemory: (ctx: ServiceCtx, principal: Principal) => ({ items: listMemory(ctx, principal.actor) }),
  addMemory: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.addMemory>) => ({
    entry: addMemory(ctx, principal.actor, input),
  }),
  deleteMemory: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.deleteMemory>) => {
    deleteMemory(ctx, principal.actor, input.memory_id)
    return { ok: true as const }
  },
  acceptMemory: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.acceptMemory>) => ({
    entry: acceptMemory(ctx, principal.actor, input.memory_id),
  }),
  readAudit: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.readAudit>) =>
    listAudit(ctx, principal.actor, {
      page: input.page ?? 1,
      pageSize: input.pageSize ?? 25,
      targetType: input.targetType,
      targetId: input.targetId,
      actorId: input.actorId,
    }),
  listBackups: async (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.listBackups>) => {
    const status = await listBackups(ctx, principal.actor)
    return input.banner ? { banner: status.banner } : status
  },
  createBackup: (ctx: ServiceCtx, principal: Principal) => startBackup(ctx, principal.actor),
  backupKey: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.backupKey>) =>
    createBackupKey(ctx, principal.actor, input),
  backupSettings: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.backupSettings>) =>
    updateBackupSettings(ctx, principal.actor, input),
  getJob: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiSiteI.getJob>) =>
    jobStatus(ctx, principal.actor, input.job_id),
  getSystem: (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'system.read', 'read system status')
    return systemStatus(ctx, { version: process.env.npm_package_version ?? 'unknown', ...systemPaths(ctx, dbPath) })
  },
}
