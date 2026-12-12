// GUI adapters for site-parts, domains/sites, media (non-streaming), and plugin archive install.
// Multipart parse stays in the route; buffers + metadata enter invoke. Binary view/files stay HTTP.
import { z } from 'zod'
import { can } from '../../../shared/roles'
import { ALT_TEXT_BATCH_LIMIT, suggestAltForMedia, suggestAltForMediaBatch } from '../alt-text'
import type { ServiceCtx } from '../context'
import { AppError, forbidden } from '../errors'
import {
  approveCrop,
  cropInputSchema,
  getMedia,
  listMedia,
  mediaPatchSchema,
  updateMedia,
  uploadMedia,
} from '../media'
import { syncEdgeConfig } from '../multisite/edge-sync'
import { changeSiteDomain, listSiteDomains } from '../multisite/domain-admin'
import { provisionSite, sitesFor } from '../multisite/sites'
import { useMultisite } from '../multisite/state'
import { installPluginArchive } from '../plugins/install'
import { publishSitePart } from '../publish-now'
import {
  addSitePart,
  editSitePart,
  getSitePart,
  listSitePartVersions,
  listSiteParts,
} from '../site-parts'
import { mediaDir } from '../../utils/state'
import type { Principal } from './principal'

const none = z.object({}).strict()
const buffer = z.custom<Buffer>((v) => Buffer.isBuffer(v), { message: 'Expected a file buffer.' })

function need(principal: Principal, action: Parameters<typeof can>[1], what: string): void {
  if (!can(principal.actor, action)) throw forbidden(`You may not ${what}.`)
}

export const GuiInfraI = {
  listSiteParts: none,
  addSitePart: z.object({ kind: z.enum(['menu', 'banner']), label: z.string().trim().min(1).max(60) }).strict(),
  getSitePart: z.object({ site_part_id: z.string().trim().min(1).max(80) }).strict(),
  editSitePart: z
    .object({
      site_part_id: z.string().trim().min(1).max(80),
      baseRevision: z.number().int().min(0),
      ops: z.array(z.object({ op: z.literal('replace'), doc: z.record(z.string(), z.unknown()) }).strict()).length(1),
    })
    .strict(),
  publishSitePart: z
    .object({
      site_part_id: z.string().trim().min(1).max(80),
      note: z.string().trim().max(1000).optional(),
    })
    .strict(),
  listSitePartVersions: z.object({ site_part_id: z.string().trim().min(1).max(80) }).strict(),
  listDomains: none,
  changeDomain: z
    .object({
      change: z.enum(['add', 'confirm', 'fail', 'primary', 'remove']),
      id: z.string().max(80).optional(),
      hostname: z.string().trim().max(253).optional(),
      reason: z.string().max(300).optional(),
    })
    .strict(),
  listSites: none,
  createSite: z.object({ name: z.string().trim().min(1).max(120), slug: z.string().trim().toLowerCase().max(48).optional() }).strict(),
  listMedia: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      search: z.string().max(200).optional(),
      kind: z.enum(['image', 'video', 'document', 'font']).optional(),
      deleted: z.coerce.boolean().optional(),
    })
    .strict(),
  getMedia: z.object({ media_id: z.string().trim().min(1).max(80) }).strict(),
  uploadMedia: z.object({ filename: z.string().min(1).max(260), data: buffer }).strict(),
  updateMedia: z
    .object({
      media_id: z.string().trim().min(1).max(80),
      ...mediaPatchSchema.shape,
    })
    .strict(),
  approveCrop: z
    .object({
      media_id: z.string().trim().min(1).max(80),
      ...cropInputSchema.shape,
    })
    .strict(),
  suggestAlt: z.object({ media_id: z.string().trim().min(1).max(80) }).strict(),
  suggestAltBatch: z
    .object({
      ids: z.array(z.string().min(1).max(64)).max(ALT_TEXT_BATCH_LIMIT).optional(),
      limit: z.number().int().min(1).max(ALT_TEXT_BATCH_LIMIT).optional(),
    })
    .strict(),
  installPluginArchive: z
    .object({
      archive: buffer,
      signature: buffer.nullable().optional(),
      trustScripts: z.boolean().optional(),
      confirmOrigins: z.boolean().optional(),
    })
    .strict(),
}

export const GuiInfra = {
  listSiteParts: (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'page.read', 'read site parts')
    return { items: listSiteParts(ctx) }
  },
  addSitePart: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.addSitePart>) =>
    addSitePart(ctx, principal.actor, input),
  getSitePart: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.getSitePart>) => {
    need(principal, 'page.read', 'read site parts')
    return getSitePart(ctx, input.site_part_id)
  },
  editSitePart: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.editSitePart>) =>
    editSitePart(ctx, principal.actor, input.site_part_id, input.baseRevision, input.ops[0]!.doc),
  publishSitePart: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.publishSitePart>) =>
    publishSitePart(ctx, principal.actor, input.site_part_id, { note: input.note }),
  listSitePartVersions: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.listSitePartVersions>) => {
    need(principal, 'page.read', 'read site parts')
    return { items: listSitePartVersions(ctx, input.site_part_id) }
  },
  listDomains: (ctx: ServiceCtx, principal: Principal) => listSiteDomains(ctx, principal.actor),
  changeDomain: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.changeDomain>) =>
    changeSiteDomain(ctx, principal.actor, input.change, input),
  listSites: (_ctx: ServiceCtx, principal: Principal) => {
    const ms = useMultisite()
    return { sites: ms ? sitesFor(ms.install, principal.actor.id, principal.actor.isOperator) : [] }
  },
  createSite: (_ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.createSite>) => {
    if (!principal.actor.isOperator) throw new AppError('forbidden', 'Only a platform operator can create sites.')
    const ms = useMultisite()
    if (!ms) throw new AppError('not_set_up', 'Multisite is not switched on for this builder.')
    const created = provisionSite(ms.install, ms.pool, ms.dataRoot, {
      name: input.name,
      slug: input.slug,
      adminIdentityId: principal.actor.id,
      rootDomain: ms.rootDomain,
    })
    syncEdgeConfig(ms)
    return created
  },
  listMedia: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.listMedia>) => {
    if (input.deleted) need(principal, 'media.delete', 'see the media bin')
    else need(principal, 'page.read', 'read media')
    return listMedia(ctx, {
      search: input.search,
      kind: input.kind,
      deleted: input.deleted,
      page: input.page ?? 1,
      pageSize: input.pageSize ?? 25,
    })
  },
  getMedia: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.getMedia>) => {
    need(principal, 'page.read', 'read media')
    return getMedia(ctx, input.media_id)
  },
  uploadMedia: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.uploadMedia>) => {
    need(principal, 'media.upload', 'upload media')
    return uploadMedia(ctx, principal.actor, { filename: input.filename, data: input.data, mediaDir: mediaDir(ctx) })
  },
  updateMedia: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.updateMedia>) => {
    const { media_id, ...patch } = input
    return { media: updateMedia(ctx, principal.actor, media_id, patch) }
  },
  approveCrop: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.approveCrop>) => {
    const { media_id, ...crop } = input
    return approveCrop(ctx, principal.actor, media_id, crop)
  },
  suggestAlt: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.suggestAlt>) =>
    suggestAltForMedia(ctx, principal.actor, input.media_id, { mediaDir: mediaDir(ctx) }),
  suggestAltBatch: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.suggestAltBatch>) =>
    suggestAltForMediaBatch(ctx, principal.actor, { mediaDir: mediaDir(ctx), ids: input.ids, limit: input.limit }),
  installPluginArchive: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.installPluginArchive>) => {
    need(principal, 'plugin.install', 'install plugins')
    return installPluginArchive(ctx, principal.actor, input.archive, input.signature ?? null, {
      trustScripts: input.trustScripts,
      confirmOrigins: input.confirmOrigins,
    })
  },
}
