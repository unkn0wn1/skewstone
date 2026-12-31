// GUI adapters for plugins + section styles. Multipart archive install stays HTTP.
import { z } from 'zod'
import { PLUGIN_CSS_MAX_BYTES } from '../../../shared/plugins/limits'
import { can } from '../../../shared/roles'
import type { ServiceCtx } from '../context'
import { AppError, forbidden } from '../errors'
import { listComponents, readComponentDefaults, saveComponentSettings } from '../components'
import { chromeCatalog, pluginCatalog } from '../plugins/catalog'
import {
  approvePlugin,
  disablePlugin,
  enablePlugin,
  listPlugins,
  rejectPluginProposal,
  removePluginData,
  savePluginCss,
  savePluginSettings,
  uninstallPlugin,
} from '../plugins/lifecycle'
import { installFromRepository, listRepository, RepoError } from '../plugins/repository'
import type { Principal } from './principal'

const none = z.object({}).strict()

function need(principal: Principal, action: Parameters<typeof can>[1], what: string): void {
  if (!can(principal.actor, action)) throw forbidden(`You may not ${what}.`)
}

function wantsRepo(e: unknown): never {
  if (e instanceof RepoError) throw new AppError('validation_failed', e.message, [{ path: 'repository', message: e.message }])
  throw e
}

export const GuiPluginI = {
  listPlugins: none,
  listRepository: z.object({ repoUrl: z.string().max(300).optional() }).strict(),
  installFromRepo: z
    .object({
      id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/),
      version: z.string().min(1).max(32),
      repoUrl: z.string().max(300).optional(),
      trustScripts: z.boolean().optional(),
      confirmOrigins: z.boolean().optional(),
    })
    .strict(),
  setEnabled: z.object({ plugin_id: z.string().trim().min(1).max(80), enabled: z.boolean() }).strict(),
  removePlugin: z.object({ plugin_id: z.string().trim().min(1).max(80) }).strict(),
  saveSettings: z.object({
    plugin_id: z.string().trim().min(1).max(80),
    settings: z.record(z.string(), z.unknown()),
    confirmOrigins: z.boolean().optional(),
  }).strict(),
  setCss: z.object({ plugin_id: z.string().trim().min(1).max(80), css: z.string().max(PLUGIN_CSS_MAX_BYTES) }).strict(),
  removeData: z.object({ plugin_id: z.string().trim().min(1).max(80), confirm: z.string() }).strict(),
  decide: z.object({ id: z.string().trim().min(1).max(80), decision: z.enum(['approve', 'reject']) }).strict(),
  listComponents: none,
  setComponentStyle: z
    .object({
      type: z.string().min(1).max(64),
      css: z.string().max(16384).optional(),
      defaults: z.record(z.string(), z.unknown()).optional(),
      glass: z.object({ off: z.boolean().optional(), tint: z.string().max(7).optional() }).strict().nullable().optional(),
    })
    .strict(),
  pluginCatalog: none,
}

export const GuiPlugins = {
  listPlugins: (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'plugin.configure', 'see plugins')
    return listPlugins(ctx, principal.actor)
  },
  listRepository: async (_ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiPluginI.listRepository>) => {
    need(principal, 'plugin.install', 'install plugins')
    try {
      return await listRepository(input.repoUrl)
    } catch (e) {
      return wantsRepo(e)
    }
  },
  installFromRepo: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiPluginI.installFromRepo>) =>
    installFromRepository(ctx, principal.actor, input),
  setEnabled: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiPluginI.setEnabled>) =>
    input.enabled ? enablePlugin(ctx, principal.actor, input.plugin_id) : disablePlugin(ctx, principal.actor, input.plugin_id),
  removePlugin: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiPluginI.removePlugin>) =>
    uninstallPlugin(ctx, principal.actor, input.plugin_id),
  saveSettings: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiPluginI.saveSettings>) =>
    savePluginSettings(ctx, principal.actor, input.plugin_id, input.settings, input.confirmOrigins === true),
  setCss: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiPluginI.setCss>) =>
    savePluginCss(ctx, principal.actor, input.plugin_id, input.css),
  removeData: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiPluginI.removeData>) =>
    removePluginData(ctx, principal.actor, input.plugin_id, input.confirm),
  decide: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiPluginI.decide>) =>
    input.decision === 'approve' ? approvePlugin(ctx, principal.actor, input.id) : rejectPluginProposal(ctx, principal.actor, input.id),
  listComponents: (ctx: ServiceCtx, principal: Principal) => ({ components: listComponents(ctx, principal.actor) }),
  setComponentStyle: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiPluginI.setComponentStyle>) => {
    const { type, ...rest } = input
    return saveComponentSettings(ctx, principal.actor, type, rest)
  },
  pluginCatalog: (ctx: ServiceCtx, principal: Principal) => {
    // Any signed-in builder user (catalog for the section picker).
    if (!principal.actor?.id) throw forbidden()
    return { blocks: pluginCatalog(ctx.registry, ctx), chrome: chromeCatalog(ctx), defaults: readComponentDefaults(ctx) }
  },
}
