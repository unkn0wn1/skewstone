// Site voice: the house style for published words. Not part of PATCH /settings.
import { eq } from 'drizzle-orm'
import { can } from '../../shared/roles'
import { SITE_VOICE_MAX_CHARS, siteVoiceBudgetError, siteVoiceForAgents, storedSiteVoice } from '../../shared/site-voice'
import { readSettings } from '../../shared/settings'
import { sites } from '../db/schema'
import { audit } from './audit'
import { inTx, type ActingAs, type ServiceCtx } from './context'
import { AppError, forbidden } from './errors'

export interface SiteVoiceView {
  text: string
  limit: number
  length: number
  isUnset: boolean
}

function view(stored: string | null): SiteVoiceView {
  const text = stored ?? ''
  return { text, limit: SITE_VOICE_MAX_CHARS, length: text.length, isUnset: stored === null }
}

function storedOf(ctx: ServiceCtx): string | null {
  const site = ctx.db.select().from(sites).where(eq(sites.id, ctx.siteId)).get()
  return site ? readSettings(site.settings).siteVoice : null
}

export function getSiteVoice(ctx: ServiceCtx): SiteVoiceView {
  return view(storedOf(ctx))
}

/** Framed house style for the assistant, the page planner and outside agents. */
export function siteVoiceText(ctx: ServiceCtx): string {
  return siteVoiceForAgents(storedOf(ctx))
}

/**
 * Write the house style the same way a settings save does, and audit `settings.site_voice.updated`.
 * The text is not copied into the audit log. The caller decides who is allowed to write.
 */
export function applySiteVoice(ctx: ServiceCtx, actor: ActingAs, text: string): SiteVoiceView {
  const problem = siteVoiceBudgetError(text)
  if (problem) throw new AppError('validation_failed', problem)
  const siteVoice = storedSiteVoice(text)
  return inTx(ctx, () => {
    const site = ctx.db.select().from(sites).where(eq(sites.id, ctx.siteId)).get()!
    const settings = { ...readSettings(site.settings), siteVoice }
    ctx.db.update(sites).set({ settings }).where(eq(sites.id, ctx.siteId)).run()
    audit(ctx, actor, 'settings.site_voice.updated', { type: 'site', id: ctx.siteId }, { isUnset: siteVoice === null, length: siteVoice?.length ?? 0 })
    return view(siteVoice)
  })
}

export function saveSiteVoice(ctx: ServiceCtx, actor: ActingAs, text: string): SiteVoiceView {
  if (!can(actor, 'settings.manage')) throw forbidden()
  return applySiteVoice(ctx, actor, text)
}
