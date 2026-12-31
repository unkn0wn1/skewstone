// GUI adapters for ADMIN_OPERATIONS: camelCase / no-reason inputs and the same core services
// the builder routes called before. Rights via principal.actor only (via:'gui').
import { z } from 'zod'
import { agentGatewayFlag } from '../../../shared/agent-gateway-flag'
import { ROLES_WITH_NONE, can } from '../../../shared/roles'
import { settingsPatchSchema } from '../../../shared/settings'
import type { ServiceCtx } from '../context'
import { forbidden } from '../errors'
import { getSettings, updateSettings } from '../settings'
import { getSiteVoice, saveSiteVoice } from '../site-voice'
import { getSoul, saveSoul } from '../soul'
import { approveSoulProposal, listSoulProposals, rejectSoulProposal } from '../soul-proposals'
import { withUserAffordances } from '../policy/affordances'
import { writeSecret, listUsers, inviteAndNotify } from '../site-admin'
import { updateUser } from '../users'
import { sendTestEmail } from '../email'
import { disconnectGoogle, startGoogleConnect } from '../gmail'
import { disconnectXaiOauth } from '../xai-oauth'
import { listAiModels } from '../ai-models'
import { resetTotp } from '../two-factor'
import { appConnectionsOpen } from '../../repos/agent-settings'
import { installOf } from '../install-db'
import { principalOnSite } from '../multisite/principal'
import {
  agentsPaused,
  createAgentToken,
  listAgentTokens,
  revokeAgentToken,
  roleCeiling,
  setAgentsPaused,
  tokenInputSchema,
  tokenPatchSchema,
  updateAgentToken,
} from './tokens'
import { issueUserToken, listUserTokens, regenerateAgentToken } from './user-tokens'
import { queueTestWebhook, setWebhook, webhookView } from './webhook'
import { demoAgentConfigured, demoAgentOrigin } from '../demo-agent'
import type { Operation } from './operations'
import type { Principal } from './principal'

/** Same rule as utils/agent.agentGatewayEnabled() without importing that module (circular via OPERATIONS). */
function gatewayEnabled(): boolean {
  if (!agentGatewayFlag()) return false
  if (process.env.SITEBUILDER_DEMO_MODE !== '1') return true
  return demoAgentConfigured()
}

const none = z.object({}).strict()

/** Users screen body: one person, optional name and access. Settings sends the full token body, which does not have user_id. */
const issueForPerson = z
  .object({
    user_id: z.string().trim().min(1).max(80),
    name: z.string().trim().max(80).optional(),
    access: z.enum(['read', 'draft']).optional(),
  })
  .strict()

function need(principal: Principal, action: Parameters<typeof can>[1], what: string): void {
  if (!can(principal.actor, action)) throw forbidden(`You may not ${what}.`)
}

// ---------------------------------------------------------------------------------------------------------------------
// GUI inputs (builder body shapes)

export const GuiI = {
  getSettings: none,
  updateSettings: settingsPatchSchema,
  // Name is a plain string so unknown names reach writeSecret (404), matching the old route.
  writeSecret: z.object({ name: z.string().trim().min(1).max(80), value: z.string().min(1).max(4000) }).strict(),
  getSoul: none,
  updateSoul: z.object({ text: z.string() }).strict(),
  getSiteVoice: none,
  updateSiteVoice: z.object({ text: z.string() }).strict(),
  listSoulProposals: none,
  approveSoulProposal: z
    .object({
      proposal_id: z.string().trim().min(1).max(80),
      overwrite: z.boolean().optional(),
      currentHash: z.string().max(128).nullable().optional(),
    })
    .strict(),
  rejectSoulProposal: z.object({ proposal_id: z.string().trim().min(1).max(80), note: z.string().trim().max(500).optional() }).strict(),
  setAgentAlerts: z
    .object({
      url: z.string().max(500).nullable(),
      events: z.array(z.enum(['published', 'blocked', 'token_paused', 'publish_volume'])).max(4),
      secret: z.string().min(8).max(200).nullable().optional(),
    })
    .strict(),
  getAgentAlerts: none,
  testAgentAlerts: none,
  sendTestEmail: z
    .object({
      to: z
        .string()
        .trim()
        .toLowerCase()
        .max(254)
        .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Use a full email address.')
        .optional(),
    })
    .strict(),
  testAiConnection: none,
  listAiModels: z.object({ provider: z.enum(['openai', 'xai', 'anthropic', 'gemini', 'custom']).optional() }).strict(),
  startGoogleMail: none,
  disconnectGoogleMail: none,
  disconnectXai: none,
  listUsers: none,
  inviteUser: z
    .object({
      email: z.string().trim().email().max(254),
      name: z.string().trim().min(1).max(100),
      role: z.enum(ROLES_WITH_NONE),
      isOperator: z.boolean().default(false),
      active: z.boolean().optional(),
      site_id: z.string().trim().min(1).max(80).optional(),
    })
    .strict(),
  updateUser: z
    .object({
      user_id: z.string().trim().min(1).max(80),
      role: z.enum(ROLES_WITH_NONE).optional(),
      isOperator: z.boolean().optional(),
      status: z.enum(['active', 'deactivated']).optional(),
    })
    .strict(),
  resetUserTotp: z.object({ user_id: z.string().trim().min(1).max(80) }).strict(),
  // Users screen: one person's non-revoked tokens. Settings, Agents sends {}.
  listTokens: z.object({ user_id: z.string().trim().min(1).max(80).optional() }).strict(),
  // Users screen: `{ user_id, name?, access? }` (name defaults to "<person>'s AI").
  // Settings, Agents: the full token body (name required). Same createAgentToken path.
  createToken: z.union([issueForPerson, tokenInputSchema.loose()]),
  updateToken: tokenPatchSchema.extend({ token_id: z.string().trim().min(1).max(80) }).strict(),
  rotateToken: z.object({ token_id: z.string().trim().min(1).max(80) }).strict(),
  revokeToken: z.object({ token_id: z.string().trim().min(1).max(80) }).strict(),
  setAgentsPaused: z.object({ paused: z.boolean() }).strict(),
}

// ---------------------------------------------------------------------------------------------------------------------
// Handlers

export const GuiAdmin = {
  getSettings: (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'settings.manage', 'manage settings')
    return getSettings(ctx)
  },
  updateSettings: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.updateSettings>) =>
    updateSettings(ctx, principal.actor, input),
  writeSecret: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.writeSecret>) =>
    writeSecret(ctx, principal.actor, input.name, input.value),
  getSoul: (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'settings.manage', 'manage settings')
    return getSoul(ctx)
  },
  updateSoul: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.updateSoul>) =>
    saveSoul(ctx, principal.actor, input.text),
  // Same read as get_site: any signed-in person. The Settings screen stays admin-only (settings-areas).
  getSiteVoice: (ctx: ServiceCtx) => getSiteVoice(ctx),
  updateSiteVoice: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.updateSiteVoice>) =>
    saveSiteVoice(ctx, principal.actor, input.text),
  listSoulProposals: (ctx: ServiceCtx, principal: Principal) => listSoulProposals(ctx, principal.actor),
  approveSoulProposal: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.approveSoulProposal>) =>
    approveSoulProposal(ctx, principal.actor, input.proposal_id, { overwrite: input.overwrite, currentHash: input.currentHash }),
  rejectSoulProposal: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.rejectSoulProposal>) =>
    rejectSoulProposal(ctx, principal.actor, input.proposal_id, { note: input.note }),
  getAgentAlerts: (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'settings.manage', 'manage settings')
    return webhookView(ctx)
  },
  setAgentAlerts: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.setAgentAlerts>) =>
    setWebhook(ctx, principal.actor, input),
  testAgentAlerts: (ctx: ServiceCtx, principal: Principal) => queueTestWebhook(ctx, principal.actor),
  sendTestEmail: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.sendTestEmail>) =>
    sendTestEmail(ctx, principal.actor, input.to),
  testAiConnection: async (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'settings.manage', 'manage settings')
    const { testAiConnection } = await import('../ai-loop')
    return testAiConnection(ctx)
  },
  listAiModels: async (ctx: ServiceCtx, principal: Principal, input?: z.output<typeof GuiI.listAiModels>) => {
    need(principal, 'settings.manage', 'manage settings')
    return listAiModels(ctx, { provider: input?.provider })
  },
  startGoogleMail: (ctx: ServiceCtx, principal: Principal) => startGoogleConnect(ctx, principal.actor),
  disconnectGoogleMail: (ctx: ServiceCtx, principal: Principal) => {
    disconnectGoogle(ctx, principal.actor)
    return { ok: true as const }
  },
  disconnectXai: (ctx: ServiceCtx, principal: Principal) => disconnectXaiOauth(ctx, principal.actor),
  listUsers: (ctx: ServiceCtx, principal: Principal) => {
    const listed = listUsers(ctx, principal.actor)
    return { items: withUserAffordances(principal.actor, listed.items, (installOf(ctx).prepare("SELECT COUNT(*) AS n FROM identities WHERE platform_operator = 1 AND status = 'active'").get() as { n: number }).n) }
  },
  inviteUser: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.inviteUser>) =>
    inviteAndNotify(ctx, principal.actor, { ...input, site_id: input.site_id }),
  updateUser: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.updateUser>) => {
    updateUser(ctx, principal.actor, input.user_id, {
      role: input.role,
      isOperator: input.isOperator,
      status: input.status,
    })
    return { ok: true as const }
  },
  resetUserTotp: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.resetUserTotp>) => {
    need(principal, 'users.manage', 'manage users')
    // Same ceiling as minting a token. Self is left to resetTotp, which refuses it.
    if (principal.actor.id !== input.user_id) {
      const target = principalOnSite(installOf(ctx), input.user_id, ctx.siteId)
      if (target && roleCeiling(principal.actor, target) !== 'ok') throw forbidden('You cannot reset two-factor sign-in for someone with a higher role than yours.')
    }
    resetTotp(ctx, principal.actor, input.user_id)
    return { ok: true as const }
  },
  listTokens: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.listTokens>) => {
    if (input.user_id) return { tokens: listUserTokens(ctx, principal.actor, input.user_id) }
    return {
      tokens: listAgentTokens(ctx, principal.actor),
      allPaused: agentsPaused(ctx),
      appConnections: appConnectionsOpen(ctx.db, ctx.siteId),
      gatewayEnabled: gatewayEnabled(),
      agentOrigin: demoAgentOrigin(),
      privateDoor: demoAgentConfigured(),
    }
  },
  createToken: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.createToken>) => {
    const issued = issueForPerson.safeParse(input)
    if (issued.success) return issueUserToken(ctx, principal.actor, issued.data.user_id, { name: issued.data.name, access: issued.data.access })
    // invoke() already accepted the settings body. createAgentToken parses it again.
    return createAgentToken(ctx, principal.actor, input as z.input<typeof tokenInputSchema>)
  },
  updateToken: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.updateToken>) => {
    const { token_id, ...patch } = input
    return { token: updateAgentToken(ctx, principal.actor, token_id, patch) }
  },
  rotateToken: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.rotateToken>) =>
    regenerateAgentToken(ctx, principal.actor, input.token_id),
  revokeToken: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.revokeToken>) => ({
    token: revokeAgentToken(ctx, principal.actor, input.token_id),
  }),
  setAgentsPaused: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiI.setAgentsPaused>) =>
    setAgentsPaused(ctx, principal.actor, input.paused),
}

/** Wire allowGui / runGui / guiInput onto an ADMIN op already in OPERATIONS. */
export function enableGuiOnAdmin(ops: Operation[], name: string, runGui: Operation['runGui'], guiInput?: z.ZodType): void {
  const o = ops.find((x) => x.name === name)
  if (!o) throw new Error(`enableGuiOnAdmin: no operation ${name}`)
  o.allowGui = true
  o.runGui = runGui
  if (guiInput) o.guiInput = guiInput
}
