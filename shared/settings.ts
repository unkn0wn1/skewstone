// Site settings stored on the sites row. One schema so reads, writes and the GUI agree.
// See docs/04-gui.md (Settings) and ADR 0011 (named tracking integrations).
import { z } from 'zod'
import { isIanaZone } from './zoned-time'
import { DEFAULT_XAI_MODEL, normaliseAiSettings } from './ai-models'
import { cloneDraft } from './clone'
import { SITE_VOICE_MAX_CHARS } from './site-voice'
import { SOUL_RAW_MAX } from './soul'
import { choicesSchema } from './choices'

const id = (re: RegExp, example: string) => z.string().trim().regex(re, `Should look like ${example}.`)

export const EMBED_PROVIDER_KEYS = ['virtuous', 'virtuous_raise', 'youtube', 'tally', 'google_forms', 'vimeo', 'google_maps', 'calendly', 'mailchimp', 'eventbrite', 'iframe'] as const

/** Hosted Fathom. Page views are an image request; the departure ping is sendBeacon. Both use this origin. */
export const FATHOM_SCRIPT_ORIGIN = 'https://cdn.usefathom.com'
export const UMAMI_CLOUD_ORIGIN = 'https://cloud.umami.is'
/** Umami Cloud's script.js posts here. A self-hosted script.js posts to its own origin. */
export const UMAMI_CLOUD_COLLECT_ORIGIN = 'https://gateway.umami.is'

const httpsOrigin = z
  .string()
  .trim()
  .max(300)
  .refine((value) => {
    try {
      const url = new URL(value)
      return url.protocol === 'https:' && url.origin === value && url.username === '' && url.password === ''
    } catch {
      return false
    }
  }, { message: 'Use an https origin, like https://analytics.example.org.' })

const rawTrackingScriptSchema = z
  .object({
    src: z.string().trim().max(500).url().refine((v) => v.startsWith('https://'), { message: 'Use an https address.' }),
    consent: z.enum(['necessary', 'analytics', 'marketing']).default('analytics'),
  })
  .strict()

const matomoTrackingScriptSchema = z
  .object({
    preset: z.literal('matomo'),
    baseUrl: httpsOrigin,
    siteId: z.string().trim().regex(/^[1-9][0-9]{0,9}$/, 'A Matomo site id is a number, like 1.'),
  })
  .strict()

const umamiTrackingScriptSchema = z
  .object({
    preset: z.literal('umami'),
    baseUrl: httpsOrigin,
    websiteId: z.string().trim().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'An Umami website id looks like 94db1cb1-74f4-4a40-ad6c-962362670409.'),
  })
  .strict()

const fathomTrackingScriptSchema = z
  .object({
    preset: z.literal('fathom'),
    siteId: z.string().trim().regex(/^[A-Za-z0-9]{6,12}$/, 'A Fathom site id is a short code, like ABCDEFG.'),
  })
  .strict()

/** A raw https script, or a Matomo / Umami / Fathom preset. Presets are entries in this list, not a second store. */
export const trackingScriptSchema = z.union([matomoTrackingScriptSchema, umamiTrackingScriptSchema, fathomTrackingScriptSchema, rawTrackingScriptSchema])

export type TrackingScript = z.infer<typeof trackingScriptSchema>

export const trackingSchema = z
  .object({
    ga4: id(/^G-[A-Z0-9]{4,12}$/, 'G-ABC123XYZ').nullable().default(null),
    gtm: id(/^GTM-[A-Z0-9]{4,10}$/, 'GTM-ABC1234').nullable().default(null),
    plausible: id(/^[a-z0-9.-]{3,253}$/, 'example.org').nullable().default(null),
    cookiebot: id(/^[0-9a-f-]{36}$/, 'a Cookiebot domain group id (36 characters)').nullable().default(null),
    /** Allow Cloudflare Web Analytics origins in the published-page CSP. Unset means off. Does not inject the script (Cloudflare does that). */
    cloudflareWebAnalytics: z.boolean().optional(),
    /** How visitors are asked before Google tags run (ADR 0011). Unset means 'banner'. 'none' leaves Consent Mode out entirely: your call, for sites outside cookie-law areas. */
    consent: z.enum(['banner', 'none']).optional(),
    /** Load Google tags straight away with consent denied (Consent Mode "advanced": cookieless pings). Unset means off: tags wait for Accept. */
    tagsBeforeConsent: z.boolean().optional(),
    /** Your own wording for the built-in banner. Blank uses the default sentence. */
    bannerText: z.string().trim().max(300).nullable().optional(),
    /** Raw https scripts, plus Matomo, Umami and Fathom presets. 'necessary' loads straight away; analytics and marketing wait for consent. */
    scripts: z.array(trackingScriptSchema).max(10).optional(),
  })
  .strict()

export type TrackingSettings = z.infer<typeof trackingSchema>

/** Hosts a published page must allow for this entry, and no others. */
export function trackingScriptHosts(script: TrackingScript): { scriptSrc: string[]; connectSrc: string[]; imgSrc: string[] } {
  if ('preset' in script && script.preset === 'matomo') {
    const origin = new URL(script.baseUrl).origin
    return { scriptSrc: [origin], connectSrc: [origin], imgSrc: [origin] }
  }
  if ('preset' in script && script.preset === 'umami') {
    const origin = new URL(script.baseUrl).origin
    if (origin === UMAMI_CLOUD_ORIGIN) return { scriptSrc: [UMAMI_CLOUD_ORIGIN], connectSrc: [UMAMI_CLOUD_COLLECT_ORIGIN], imgSrc: [] }
    return { scriptSrc: [origin], connectSrc: [origin], imgSrc: [] }
  }
  if ('preset' in script && script.preset === 'fathom') {
    return { scriptSrc: [FATHOM_SCRIPT_ORIGIN], connectSrc: [FATHOM_SCRIPT_ORIGIN], imgSrc: [FATHOM_SCRIPT_ORIGIN] }
  }
  const origin = new URL(script.src).origin
  return { scriptSrc: [origin], connectSrc: [origin], imgSrc: [] }
}

/** Matomo sets cookies. Umami, Fathom and a script marked necessary do not ask. */
export function trackingScriptNeedsConsent(script: TrackingScript): boolean {
  if ('preset' in script) return script.preset === 'matomo'
  return script.consent !== 'necessary'
}

/** True when Google tags (GA4 or Tag Manager) are set, so consent matters. Plausible is cookieless and needs no banner. */
export function trackingUsesGoogle(tracking: Pick<TrackingSettings, 'ga4' | 'gtm'>): boolean {
  return !!(tracking.ga4 || tracking.gtm)
}

/** True when something on the site needs consent: Google tags, Matomo, or a custom script that isn't marked necessary. */
export function trackingNeedsConsent(tracking: TrackingSettings): boolean {
  return trackingUsesGoogle(tracking) || !!tracking.scripts?.some(trackingScriptNeedsConsent)
}

/** True when the public site shows Skewstone's own consent banner: something needs consent, consent on, and no Cookiebot (Cookiebot brings its own). */
export function builtInConsentBanner(tracking: TrackingSettings): boolean {
  return trackingNeedsConsent(tracking) && (tracking.consent ?? 'banner') === 'banner' && !tracking.cookiebot
}

/** True when both ids are set. The public script then loads Tag Manager and leaves out the separate GA4 tag. */
export function ga4SkippedBecauseGtm(tracking: { ga4?: string | null; gtm?: string | null }): boolean {
  const filled = (value: string | null | undefined) => !!value?.trim()
  return filled(tracking.ga4) && filled(tracking.gtm)
}

/** Agent alert event names still offered and stored (ADR 0005 removed review_requested). */
export const AGENT_WEBHOOK_EVENTS = ['published', 'blocked', 'token_paused', 'publish_volume'] as const

export const siteSettingsSchema = z
  .object({
    titlePattern: z.string().trim().max(80).default('{page} | {site}'),
    allowedEmbedProviders: z.array(z.enum(EMBED_PROVIDER_KEYS)).optional(),
    tracking: trackingSchema.default({ ga4: null, gtm: null, plausible: null, cookiebot: null }),
    /** Owner choices that used to be hard rules (shared/choices.ts). */
    choices: choicesSchema.default({}),
    /** Kill switch for every agent token at once (ADR 0018). Changed through /api/v1/agent/pause, not PATCH /settings. */
    agent: z
      .object({
        paused: z.boolean().default(false),
        /** AI app connections (OAuth) may act on this site. Bearer tokens ignore this. Missing on old rows means on. */
        appConnections: z.boolean().default(true),
        /** Optional alert to an address you choose when an agent publishes, is blocked or is paused (ADR 0018). Changed through /api/v1/agent/webhook. The signing secret is stored encrypted, not here. */
        webhook: z
          .object({ url: z.string().max(500).nullable().default(null), events: z.array(z.enum(AGENT_WEBHOOK_EVENTS)).max(4).default(['published', 'blocked', 'token_paused', 'publish_volume']) })
          .strict()
          .default({ url: null, events: ['published', 'blocked', 'token_paused', 'publish_volume'] }),
      })
      .strict()
      .default({ paused: false, appConnections: true, webhook: { url: null, events: ['published', 'blocked', 'token_paused', 'publish_volume'] } }),
    /** Read-only preview links for people with no sign-in (G12). Off until an admin turns it on; SITEBUILDER_PREVIEW_LINKS=0 overrides. */
    previewLinks: z.object({ enabled: z.boolean().default(false) }).strict().default({ enabled: false }),
    /** Liquid Glass on the published site (ADR 0027). Off until an admin turns it on; SITEBUILDER_GLASS=off overrides. */
    glass: z.object({ enabled: z.boolean().default(false) }).strict().default({ enabled: false }),
    seo: z.object({ defaultSocialImage: z.string().max(64).nullable().default(null), allowIndexing: z.boolean().default(true), robotsTxt: z.string().max(8000).nullable().default(null) }).strict().default({ defaultSocialImage: null, allowIndexing: true, robotsTxt: null }),
    /** Visitor search. Off until an admin turns it on, so existing sites stay byte-identical. */
    search: z.object({ enabled: z.boolean().default(false) }).strict().default({ enabled: false }),
    ai: z
      .object({
        enabled: z.boolean().default(false),
        /** openai, xai, anthropic or custom — all talk the OpenAI-compatible chat API. */
        provider: z.enum(['openai', 'xai', 'anthropic', 'custom']).default('xai'),
        /** Base URL for a custom OpenAI-compatible provider (only allowed when provider is custom). */
        baseUrl: z.string().trim().url().max(300).nullable().default(null),
        model: z.string().trim().min(1).max(120).default(DEFAULT_XAI_MODEL),
        /** Optional cheaper model for small jobs such as alt text. */
        smallModel: z.string().trim().min(1).max(120).nullable().default(null),
        monthlyCapPence: z.number().int().min(0).max(1_000_000).default(2000),
        sessionCapPence: z.number().int().min(0).max(1_000_000).default(200),
        requestCapPence: z.number().int().min(0).max(1_000_000).default(50),
      })
      .strict()
      .default({
        enabled: false,
        provider: 'xai',
        baseUrl: null,
        model: DEFAULT_XAI_MODEL,
        smallModel: null,
        monthlyCapPence: 2000,
        sessionCapPence: 200,
        requestCapPence: 50,
      }),
    /** Assistant personality. Null means the shipped default. Changed through PUT /settings/soul, not PATCH /settings. */
    soul: z.string().max(SOUL_RAW_MAX).nullable().default(null),
    /**
     * House style for published words. Null means none has been set (agents get a short unset sentence, not soul.md).
     * Changed through PUT /settings/site-voice, not PATCH /settings.
     */
    siteVoice: z.string().max(SITE_VOICE_MAX_CHARS).nullable().default(null),
    /** IANA zone for scheduled publish. Instants stay UTC. Old rows with no key read as UTC. */
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .default('UTC')
      .refine((zone) => isIanaZone(zone), 'Use an IANA time zone name, like Europe/London.'),
    mail: z
      .object({
        from: z.string().trim().toLowerCase().max(254).nullable().default(null),
        googleClientId: z.string().trim().max(200).nullable().default(null),
        /** Optional Google Workspace hosted domain. Empty means any Google account. */
        googleWorkspaceDomain: z.string().trim().toLowerCase().max(253).nullable().default(null),
        /** Set only by the Google OAuth callback, not by PATCH. */
        googleAccount: z.string().trim().toLowerCase().max(254).nullable().default(null),
        /** Set when the install mailer refused this site's from address and sent from the install default. */
        fromRefused: z.boolean().optional(),
      })
      .strict()
      .default({ from: null, googleClientId: null, googleWorkspaceDomain: null, googleAccount: null }),
  })
  .strict()

export type SiteSettings = z.infer<typeof siteSettingsSchema>

/**
 * Drop approval-era fields ADR 0005 retired so old stored JSON and old PATCH bodies
 * still load (strip on read / before parse; never crash).
 */
export function stripRetiredSettings(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const obj = { ...(raw as Record<string, unknown>) }
  delete obj.workflow
  if (obj.agent && typeof obj.agent === 'object' && !Array.isArray(obj.agent)) {
    const agent = { ...(obj.agent as Record<string, unknown>) }
    if (agent.webhook && typeof agent.webhook === 'object' && !Array.isArray(agent.webhook)) {
      const webhook = { ...(agent.webhook as Record<string, unknown>) }
      if (Array.isArray(webhook.events)) {
        webhook.events = webhook.events.filter((e) => e !== 'review_requested')
      }
      agent.webhook = webhook
    }
    obj.agent = agent
  }
  return obj
}

/** What PATCH /settings accepts: any subset, one level of nesting merged. CamelCase for GUI / storage. */
export const settingsPatchObject = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    primaryDomain: z.string().trim().toLowerCase().regex(/^[a-z0-9.-]{3,253}$/, 'Just the domain, like example.org.').nullable().optional(),
    titlePattern: z.string().trim().max(80).optional(),
    timezone: z.string().trim().min(1).max(80).refine((zone) => isIanaZone(zone), 'Use an IANA time zone name, like Europe/London.').optional(),
    allowedEmbedProviders: z.array(z.enum(EMBED_PROVIDER_KEYS)).optional(),
    tracking: trackingSchema.partial().optional(),
    choices: choicesSchema.optional(),
    previewLinks: z.object({ enabled: z.boolean() }).strict().optional(),
    glass: z.object({ enabled: z.boolean() }).strict().optional(),
    seo: z.object({ defaultSocialImage: z.string().max(64).nullable(), allowIndexing: z.boolean(), robotsTxt: z.string().max(8000).nullable() }).partial().strict().optional(),
    search: z.object({ enabled: z.boolean() }).strict().optional(),
    ai: z
      .object({
        enabled: z.boolean(),
        provider: z.enum(['openai', 'xai', 'anthropic', 'custom']),
        baseUrl: z.string().trim().url().max(300).nullable(),
        model: z.string().trim().min(1).max(120),
        smallModel: z.string().trim().min(1).max(120).nullable(),
        monthlyCapPence: z.number().int().min(0).max(1_000_000),
        sessionCapPence: z.number().int().min(0).max(1_000_000),
        requestCapPence: z.number().int().min(0).max(1_000_000),
      })
      .partial()
      .strict()
      .optional(),
    mail: z
      .object({
        from: z
          .string()
          .trim()
          .toLowerCase()
          .max(254)
          .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Use a full email address, like noreply@example.org.')
          .nullable(),
        googleClientId: z.string().trim().max(200).nullable(),
        googleWorkspaceDomain: z.string().trim().toLowerCase().max(253).nullable().meta({ description: 'Optional Google Workspace domain. When set, Connect adds hd=<domain> and the callback refuses an account outside it. Null clears it.' }),
      })
      .partial()
      .strict()
      .optional(),
  })
  .strict()

/** Preprocess strips retired approval-era keys (workflow.selfApproval) so old clients do not fail. */
export const settingsPatchSchema = z.preprocess(stripRetiredSettings, settingsPatchObject)

export type SettingsPatch = z.infer<typeof settingsPatchObject>

/** Read stored settings leniently: unknown or broken values fall back to defaults rather than failing. */
export function readSettings(raw: unknown): SiteSettings {
  const cleaned = stripRetiredSettings(raw ?? {})
  const parsed = siteSettingsSchema.safeParse(cleaned)
  if (parsed.success) return normaliseSettings(parsed.data)
  const base = siteSettingsSchema.parse({})
  if (cleaned && typeof cleaned === 'object') {
    for (const [key, value] of Object.entries(cleaned as Record<string, unknown>)) {
      const one = siteSettingsSchema.shape[key as keyof SiteSettings]?.safeParse(value)
      if (one?.success) (base as Record<string, unknown>)[key] = one.data
    }
  }
  return normaliseSettings(base)
}

export function mergeSettings(current: SiteSettings, patch: Omit<SettingsPatch, 'name' | 'primaryDomain'>): SiteSettings {
  const next: Record<string, unknown> = cloneDraft(current)
  const cleaned = stripRetiredSettings(patch) as Record<string, unknown>
  for (const [key, value] of Object.entries(cleaned)) {
    if (value === undefined) continue
    const cur = next[key]
    next[key] = value && typeof value === 'object' && !Array.isArray(value) && cur && typeof cur === 'object' ? { ...cur, ...value } : value
  }
  return normaliseSettings(siteSettingsSchema.parse(next))
}

function normaliseSettings(settings: SiteSettings): SiteSettings {
  const ai = normaliseAiSettings(settings.ai)
  return { ...settings, ai: ai.provider === 'custom' ? ai : { ...ai, baseUrl: null } }
}
