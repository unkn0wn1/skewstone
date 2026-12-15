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
import { changeSiteDomain, listSiteDomains } from '../multisite/domain-admin'
import { contentField, kitField } from '../multisite/kit-fields'
import { createSiteAs, listSitesFor } from '../multisite/site-admin'
import { installPluginArchive } from '../plugins/install'
import { publishSitePart } from '../publish-now'
import { inputId, publishOwnedChangeOr } from './changes'
import { capabilities } from '../policy/capabilities'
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
  createSite: z.object({ name: z.string().trim().min(1).max(120), slug: z.string().trim().toLowerCase().max(48).optional(), kit: kitField, content: contentField }).strict(),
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
  setAltText: z
    .object({
      media_id: z.string().trim().min(1).max(80),
      alt: mediaPatchSchema.shape.alt,
      decorative: mediaPatchSchema.shape.decorative,
    })
    .strict(),
  setFocalPoint: z
    .object({
      media_id: z.string().trim().min(1).max(80),
      focalX: mediaPatchSchema.shape.focalX,
      focalY: mediaPatchSchema.shape.focalY,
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
  getSitePart: (ctx: ServiceCtx, principal: Principal, input: { site_part_id?: string; sitePartId?: string }) => {
    need(principal, 'page.read', 'read site parts')
    return { ...getSitePart(ctx, inputId(input, ['sitePartId', 'site_part_id'])), affordances: capabilities(ctx, principal) }
  },
  editSitePart: (ctx: ServiceCtx, principal: Principal, input: { site_part_id?: string; sitePartId?: string; baseRevision?: number; base_revision?: number; ops: { doc: unknown }[] }) =>
    editSitePart(ctx, principal.actor, inputId(input, ['sitePartId', 'site_part_id']), input.baseRevision ?? input.base_revision ?? 0, input.ops[0]!.doc),
  publishSitePart: (ctx: ServiceCtx, principal: Principal, input: { site_part_id?: string; sitePartId?: string; note?: string }) => {
    const id = inputId(input, ['sitePartId', 'site_part_id'])
    return publishOwnedChangeOr(ctx, principal, { type: 'site_part', id }, { note: input.note }, () => publishSitePart(ctx, principal.actor, id, { note: input.note }))
  },
  listSitePartVersions: (ctx: ServiceCtx, principal: Principal, input: { site_part_id?: string; sitePartId?: string }) => {
    need(principal, 'page.read', 'read site parts')
    return { items: listSitePartVersions(ctx, inputId(input, ['sitePartId', 'site_part_id'])) }
  },
  listDomains: (ctx: ServiceCtx, principal: Principal) => listSiteDomains(ctx, principal.actor),
  changeDomain: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.changeDomain>) =>
    changeSiteDomain(ctx, principal.actor, input.change, input),
  listSites: (_ctx: ServiceCtx, principal: Principal) => listSitesFor(principal.actor),
  createSite: (_ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.createSite>) => createSiteAs(principal.actor, input),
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
  getMedia: (ctx: ServiceCtx, principal: Principal, input: { media_id?: string; mediaId?: string }) => {
    need(principal, 'page.read', 'read media')
    return getMedia(ctx, inputId(input, ['mediaId', 'media_id']))
  },
  uploadMedia: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.uploadMedia>) => {
    need(principal, 'media.upload', 'upload media')
    return uploadMedia(ctx, principal.actor, { filename: input.filename, data: input.data, mediaDir: mediaDir(ctx) })
  },
  setAltText: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.setAltText>) => {
    if (!input.decorative && !input.alt) throw new AppError('validation_failed', 'Give alt text, or set decorative: true.', [{ path: 'alt', message: 'Required unless decorative.' }])
    const row = updateMedia(ctx, principal.actor, input.media_id, input.decorative ? { decorative: true, alt: null } : { decorative: false, alt: input.alt! })
    return { media: row }
  },
  setFocalPoint: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiInfraI.setFocalPoint>) => {
    const patch: { focalX?: number | null; focalY?: number | null } = {}
    if (input.focalX !== undefined) patch.focalX = input.focalX
    if (input.focalY !== undefined) patch.focalY = input.focalY
    return { media: updateMedia(ctx, principal.actor, input.media_id, patch) }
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
