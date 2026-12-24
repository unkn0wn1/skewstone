// Site settings: read, change (admins), and which secrets are set (never their values).
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { mergeSettings, readSettings, type SettingsPatch, type SiteSettings } from '../../shared/settings'
import { migratePageDoc } from '../../shared/page'
import { pageHasSearch } from '../../shared/search-index'
import { can } from '../../shared/roles'
import { jobs, pages, secrets, sites, versions } from '../db/schema'
import { audit } from './audit'
import { inTx, type ActingAs, type ServiceCtx } from './context'
import { demoMode } from './demo-mode'
import { AppError, forbidden } from './errors'
import { sanitizeRobotsTxt } from '../../shared/robots'
import { allowPrivateAiBaseUrl } from './ai-provider'
import { deleteSecret, hasSecret, USER_SECRET_NAMES } from './auth'
import { enqueueJob } from './jobs'
import { checkPublicUrl } from './net-guard'
import { useMultisite } from './multisite/state'
import { currentRelease } from './publish'
import { primaryHostOf } from './site-host'
import { xaiOauthStatus } from './xai-oauth'
import { googleCallbackUrl } from './gmail'
import { isInstallGmailConnected, siteMailerLabel } from './install-mail'
import { parseWorkspaceDomain } from './mail-workspace'

export function getSettings(ctx: ServiceCtx): {
  name: string
  primaryDomain: string | null
  settings: SiteSettings
  secretsSet: Record<string, boolean>
  mail: { transport: 'gmail' | 'outbox' | 'none'; googleConnected: boolean; googleAccount: string | null; from: string | null; mailerInUse: string; fromRefused: boolean; googleRedirectUri: string; googleWorkspaceDomain: string | null; affordances: { copyGoogleRedirectUri: true } }
  xaiOauth: { enabled: boolean; connected: boolean; account: string | null }
  /** Set when search is on and no published page has a Search section. */
  searchNotice?: string
} {
  const site = ctx.db.select().from(sites).where(eq(sites.id, ctx.siteId)).get()!
  const set = new Set(ctx.db.select({ name: secrets.name }).from(secrets).where(eq(secrets.siteId, ctx.siteId)).all().map((s) => s.name))
  const settings = readSettings(site.settings)
  const googleConnected = set.has('gmail_oauth')
  const installConnected = isInstallGmailConnected(ctx)
  return {
    name: site.name,
    primaryDomain: useMultisite() ? primaryHostOf(ctx) : site.primaryDomain,
    settings,
    secretsSet: Object.fromEntries(USER_SECRET_NAMES.map((n) => [n, set.has(n)])),
    mail: {
      transport: process.env.SITEBUILDER_MAIL_OUTBOX ? 'outbox' : googleConnected || installConnected ? 'gmail' : process.env.NODE_ENV === 'production' ? 'none' : 'outbox',
      googleConnected,
      googleAccount: settings.mail.googleAccount,
      from: settings.mail.from ?? settings.mail.googleAccount,
      mailerInUse: siteMailerLabel(ctx, googleConnected),
      fromRefused: settings.mail.fromRefused === true,
      googleRedirectUri: googleCallbackUrl(),
      googleWorkspaceDomain: settings.mail.googleWorkspaceDomain,
      affordances: { copyGoogleRedirectUri: true },
    },
    xaiOauth: xaiOauthStatus(ctx),
    ...(settings.search.enabled && publishedSearchMissing(ctx) ? { searchNotice: 'Site search is on, but no published page has a Search section.' } : {}),
  }
}

function publishedSearchMissing(ctx: ServiceCtx): boolean {
  const rows = ctx.db
    .select({ doc: versions.doc })
    .from(pages)
    .innerJoin(versions, eq(versions.id, pages.publishedVersionId))
    .where(and(eq(pages.siteId, ctx.siteId), isNotNull(pages.publishedVersionId), isNull(pages.deletedAt)))
    .all()
  for (const row of rows) {
    try {
      if (pageHasSearch(migratePageDoc(row.doc, ctx.registry).blocks)) return false
    } catch {
      // A document that cannot be read is not a results page.
    }
  }
  return true
}

function normaliseAiPatch(before: SiteSettings['ai'], patchAi: NonNullable<SettingsPatch['ai']>): NonNullable<SettingsPatch['ai']> {
  const nextProvider = patchAi.provider ?? before.provider
  const explicitBaseUrl = 'baseUrl' in patchAi && patchAi.baseUrl !== undefined
  if (nextProvider !== 'custom') {
    if (explicitBaseUrl && patchAi.baseUrl !== null) {
      throw new AppError('validation_failed', 'Custom base URL is only allowed when provider is custom.', [
        { path: 'ai.baseUrl', message: 'Custom base URL is only allowed when provider is custom.' },
      ])
    }
    return { ...patchAi, baseUrl: null }
  }
  const nextBaseUrl = explicitBaseUrl ? patchAi.baseUrl : before.baseUrl
  if (nextBaseUrl != null) {
    const cleaned = checkPublicUrl(nextBaseUrl, { allowHttp: allowPrivateAiBaseUrl(), field: 'ai.baseUrl' })
    return { ...patchAi, baseUrl: cleaned }
  }
  return patchAi
}

export function updateSettings(ctx: ServiceCtx, actor: ActingAs, patch: SettingsPatch) {
  if (!can(actor, 'settings.manage')) throw forbidden()
  if (demoMode()) {
    if (patch.primaryDomain !== undefined) throw new AppError('forbidden', 'The demo cannot change the public hostname.')
    if (patch.seo && ('allowIndexing' in patch.seo || 'robotsTxt' in patch.seo)) throw new AppError('forbidden', 'The demo cannot change indexing.')
    if (patch.search) throw new AppError('forbidden', 'The demo cannot change site search.')
    if (patch.mail) throw new AppError('forbidden', 'The demo cannot change mail settings.')
    if (patch.ai) throw new AppError('forbidden', 'The demo cannot change AI settings.')
  }
  if (useMultisite() && patch.primaryDomain !== undefined) {
    throw new AppError('invalid_state', "Set this site's address on the Domains screen.")
  }
  return inTx(ctx, () => {
    const site = ctx.db.select().from(sites).where(eq(sites.id, ctx.siteId)).get()!
    const { name, primaryDomain, ...rest } = patch
    const before = readSettings(site.settings)
    if (rest.seo && 'robotsTxt' in rest.seo) {
      const raw = rest.seo.robotsTxt
      if (raw == null || !raw.trim()) {
        rest.seo = { ...rest.seo, robotsTxt: null }
      } else {
        const clean = sanitizeRobotsTxt(raw)
        if (!clean.ok) throw new AppError('validation_failed', clean.message, [{ path: 'seo.robotsTxt', message: clean.message }])
        rest.seo = { ...rest.seo, robotsTxt: clean.text }
      }
    }
    if (rest.mail && 'googleWorkspaceDomain' in rest.mail) {
      rest.mail = { ...rest.mail, googleWorkspaceDomain: parseWorkspaceDomain(rest.mail.googleWorkspaceDomain) }
    }
    if (rest.ai) {
      rest.ai = normaliseAiPatch(before.ai, rest.ai)
    }
    const settings = mergeSettings(before, rest)
    const nextName = name !== undefined ? name : site.name
    const nextDomain = primaryDomain !== undefined ? primaryDomain : site.primaryDomain
    ctx.db
      .update(sites)
      .set({ settings, ...(name !== undefined ? { name } : {}), ...(primaryDomain !== undefined ? { primaryDomain } : {}) })
      .where(eq(sites.id, ctx.siteId))
      .run()
    const aiKeyCleared = settings.ai.baseUrl !== before.ai.baseUrl && hasSecret(ctx, 'ai_api_key')
    if (aiKeyCleared) deleteSecret(ctx, 'ai_api_key')
    const projectionChanged =
      renderProjection({ name: site.name, primaryDomain: site.primaryDomain, settings: before }) !==
      renderProjection({ name: nextName, primaryDomain: nextDomain, settings })
    // A running rebuild does not count: one more queued job reads the latest settings when it runs.
    const rebuilding = projectionChanged && currentRelease(ctx) ? queueSettingsRebuild(ctx, actor) : false
    // Tag Manager can load any script, so its changes are called out in the audit log (ADR 0011).
    audit(ctx, actor, 'settings.updated', { type: 'site', id: ctx.siteId }, {
      changed: Object.keys(patch),
      gtmChanged: patch.tracking?.gtm !== undefined && patch.tracking.gtm !== before.tracking.gtm,
      ...(aiKeyCleared ? { aiApiKeyCleared: true } : {}),
    })
    return { ...getSettings(ctx), rebuilding }
  })
}

/** What a public page, robots.txt, the sitemap, and analytics.js are built from. */
function renderProjection(input: { name: string; primaryDomain: string | null; settings: SiteSettings }): string {
  const { settings } = input
  return JSON.stringify({
    name: input.name,
    primaryDomain: input.primaryDomain,
    titlePattern: settings.titlePattern,
    allowIndexing: settings.seo.allowIndexing,
    robotsTxt: settings.seo.robotsTxt,
    defaultSocialImage: settings.seo.defaultSocialImage,
    // Only when on, so turning the feature on in code changes nothing for sites that never use it.
    ...(settings.glass.enabled ? { glass: true } : {}),
    ...(settings.search.enabled ? { search: true } : {}),
    tracking: settings.tracking,
    ...(settings.choices.customCode ? { customCode: settings.choices.headHtml ?? '' } : {}),
  })
}

/** Returns true only when this call inserted the job. An identical queued job is left as it is. */
function queueSettingsRebuild(ctx: ServiceCtx, actor: ActingAs): boolean {
  const queued = ctx.db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.siteId, ctx.siteId), eq(jobs.kind, 'publish'), eq(jobs.state, 'queued'), sql`json_extract(${jobs.payload}, '$.rebuild') = ${'settings'}`))
    .get()
  if (queued) return false
  enqueueJob(ctx, 'publish', { rebuild: 'settings' }, { createdBy: actor.id })
  return true
}
