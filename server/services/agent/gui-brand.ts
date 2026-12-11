// GUI adapters for brand + page types (ADMIN + GUI_ONLY). Builder OT uses replace-doc;
// agent edit_brand / update_page_type use set/unset. Rights via principal.actor only.
import { z } from 'zod'
import { can } from '../../../shared/roles'
import { templateRulesSchema } from '../../../shared/templates'
import type { ServiceCtx } from '../context'
import { forbidden } from '../errors'
import { editBrand, getBrand, listBrandVersions } from '../brand'
import { publishBrand, publishTemplate } from '../publish-now'
import {
  createTemplateDraft,
  editTemplate,
  getTemplate,
  listTemplates,
  listTemplateVersions,
} from '../templates'
import type { Principal } from './principal'

const none = z.object({}).strict()

function need(principal: Principal, action: Parameters<typeof can>[1], what: string): void {
  if (!can(principal.actor, action)) throw forbidden(`You may not ${what}.`)
}

export const GuiBrandI = {
  getBrand: none,
  /** Builder brand save: one replace op with the full doc. */
  applyBrandOps: z
    .object({
      baseRevision: z.number().int().min(0),
      ops: z.array(z.object({ op: z.literal('replace'), doc: z.record(z.string(), z.unknown()) }).strict()).length(1),
    })
    .strict(),
  publishBrand: z.object({ note: z.string().trim().max(1000).optional() }).strict(),
  listBrandVersions: none,
  listTemplates: none,
  getTemplate: z.object({ template_id: z.string().trim().min(1).max(80) }).strict(),
  createTemplate: z.object({ key: z.string().trim().min(1).max(40), rules: templateRulesSchema }).strict(),
  applyTemplateOps: z
    .object({
      template_id: z.string().trim().min(1).max(80),
      baseRevision: z.number().int().min(0),
      ops: z.array(z.object({ op: z.literal('replace'), doc: z.record(z.string(), z.unknown()) }).strict()).length(1),
    })
    .strict(),
  publishTemplate: z
    .object({
      template_id: z.string().trim().min(1).max(80),
      note: z.string().trim().max(1000).optional(),
      overrideReason: z.string().trim().min(5).max(500).optional(),
    })
    .strict(),
  listTemplateVersions: z.object({ template_id: z.string().trim().min(1).max(80) }).strict(),
}

export const GuiBrand = {
  getBrand: (ctx: ServiceCtx, principal: Principal) => {
    // Same floor as agent get_brand (page.read); brand.edit still gates edits.
    need(principal, 'page.read', 'read the brand')
    return getBrand(ctx)
  },
  applyBrandOps: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiBrandI.applyBrandOps>) =>
    editBrand(ctx, principal.actor, input.baseRevision, input.ops[0]!.doc),
  publishBrand: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiBrandI.publishBrand>) =>
    publishBrand(ctx, principal.actor, input),
  listBrandVersions: (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'brand.edit', 'change the brand')
    return { items: listBrandVersions(ctx) }
  },
  listTemplates: (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'template.read', 'read page types')
    return { items: listTemplates(ctx) }
  },
  getTemplate: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiBrandI.getTemplate>) => {
    need(principal, 'template.read', 'read page types')
    return getTemplate(ctx, input.template_id)
  },
  createTemplate: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiBrandI.createTemplate>) =>
    createTemplateDraft(ctx, principal.actor, input),
  applyTemplateOps: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiBrandI.applyTemplateOps>) =>
    editTemplate(ctx, principal.actor, input.template_id, input.baseRevision, input.ops[0]!.doc),
  publishTemplate: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiBrandI.publishTemplate>) =>
    publishTemplate(ctx, principal.actor, input.template_id, {
      note: input.note,
      overrideReason: input.overrideReason,
    }),
  listTemplateVersions: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiBrandI.listTemplateVersions>) => {
    need(principal, 'template.read', 'read page types')
    return { items: listTemplateVersions(ctx, input.template_id) }
  },
}
