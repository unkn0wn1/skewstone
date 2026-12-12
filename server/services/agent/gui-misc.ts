// GUI adapters for releases, notifications, agent audit/presets, and page briefs.
import { z } from 'zod'
import { BRIEF_QUESTION_IDS, MAX_BRIEF_PROMPT, plannedSectionSchema } from '../../../shared/page-brief'
import { can } from '../../../shared/roles'
import type { ServiceCtx } from '../context'
import { forbidden } from '../errors'
import { answerPageBrief, buildPageBrief, getPageBrief, startPageBrief } from '../page-brief'
import { listReleases, rollbackSite } from '../publish'
import { listNotificationsFor } from '../site-admin'
import { listAgentAudit, presetsView } from './admin'
import type { ChangeAuthor } from './changes'
import type { Principal } from './principal'

const none = z.object({}).strict()

function need(principal: Principal, action: Parameters<typeof can>[1], what: string): void {
  if (!can(principal.actor, action)) throw forbidden(`You may not ${what}.`)
}

export const GuiMiscI = {
  listReleases: none,
  rollbackSite: z
    .object({
      release_id: z.string().trim().min(1).max(80),
      reason: z.string().trim().min(5).max(500),
    })
    .strict(),
  listNotifications: none,
  listAgentAudit: z
    .object({
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(100).optional(),
      tokenId: z.string().max(80).optional(),
    })
    .strict(),
  agentPresets: none,
  startPageBrief: z.object({ prompt: z.string().trim().min(1).max(MAX_BRIEF_PROMPT) }).strict(),
  getPageBrief: z.object({ brief_id: z.string().trim().min(1).max(80) }).strict(),
  answerPageBrief: z
    .object({
      brief_id: z.string().trim().min(1).max(80),
      questionId: z.enum(BRIEF_QUESTION_IDS).optional(),
      prompt: z.string().max(280).optional(),
      chip: z.string().trim().max(80).optional(),
      text: z.string().trim().max(2000).optional(),
    })
    .strict(),
  buildPageBrief: z
    .object({
      brief_id: z.string().trim().min(1).max(80),
      saveAsTemplate: z.boolean().optional(),
      sections: z.array(plannedSectionSchema).min(1).max(16).optional(),
    })
    .strict(),
}

export const GuiMisc = {
  listReleases: (ctx: ServiceCtx, principal: Principal) => {
    need(principal, 'release.read', 'see releases')
    return { items: listReleases(ctx) }
  },
  rollbackSite: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiMiscI.rollbackSite>) =>
    rollbackSite(ctx, principal.actor, input.release_id, input.reason),
  listNotifications: (ctx: ServiceCtx, principal: Principal) => listNotificationsFor(ctx, principal.actor),
  listAgentAudit: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiMiscI.listAgentAudit>) =>
    listAgentAudit(ctx, principal.actor, {
      page: input.page ?? 1,
      pageSize: input.pageSize ?? 25,
      tokenId: input.tokenId,
    }),
  agentPresets: (_ctx: ServiceCtx, principal: Principal) => presetsView(principal.actor),
  startPageBrief: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiMiscI.startPageBrief>) =>
    startPageBrief(ctx, principal.actor, input.prompt),
  getPageBrief: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiMiscI.getPageBrief>) =>
    getPageBrief(ctx, principal.actor, input.brief_id),
  answerPageBrief: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiMiscI.answerPageBrief>) => {
    const { brief_id, ...rest } = input
    return answerPageBrief(ctx, principal.actor, brief_id, rest)
  },
  buildPageBrief: (ctx: ServiceCtx, principal: Principal, input: z.output<typeof GuiMiscI.buildPageBrief>) => {
    const { brief_id, ...rest } = input
    const author: ChangeAuthor = { actor: principal.actor, token: null, sessionId: principal.sessionId ?? null }
    return buildPageBrief(ctx, principal.actor, brief_id, rest, author)
  },
}
