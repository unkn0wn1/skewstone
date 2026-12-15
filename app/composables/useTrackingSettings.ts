import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { emptyToNull, type SettingsPayload } from '../utils/settings'
import { type TrackingScript } from '#shared/settings'

type ScriptEntry = { src: string; consent: 'necessary' | 'analytics' | 'marketing' }

/** Other scripts, one per line: an https address, then optionally analytics, marketing or necessary. */
function parseScripts(text: string): ScriptEntry[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [src = '', kind = 'analytics'] = line.split(/\s+/)
      return { src, consent: (['necessary', 'analytics', 'marketing'].includes(kind) ? kind : 'analytics') as ScriptEntry['consent'] }
    })
}

function originInput(value: string): string {
  return value.trim().replace(/\/$/, '')
}

function isPreset<P extends 'matomo' | 'umami' | 'fathom'>(script: TrackingScript, preset: P): script is Extract<TrackingScript, { preset: P }> {
  return 'preset' in script && script.preset === preset
}

function readScripts(scripts: TrackingScript[]) {
  const matomo = scripts.find((script) => isPreset(script, 'matomo'))
  const umami = scripts.find((script) => isPreset(script, 'umami'))
  const fathom = scripts.find((script) => isPreset(script, 'fathom'))
  return {
    matomoUrl: matomo?.baseUrl ?? '',
    matomoSiteId: matomo?.siteId ?? '',
    umamiUrl: umami?.baseUrl ?? '',
    umamiWebsiteId: umami?.websiteId ?? '',
    fathomSiteId: fathom?.siteId ?? '',
    scriptsText: scripts.filter((script): script is Extract<TrackingScript, { src: string }> => 'src' in script).map((script) => `${script.src} ${script.consent}`).join('\n'),
  }
}

export function useTrackingSettings() {
  const loading = ref(true)
  const saving = ref(false)
  const error = ref('')
  const saved = ref('')
  const ga4 = ref('')
  const gtm = ref('')
  const plausible = ref('')
  const cookiebot = ref('')
  const cloudflareWebAnalytics = ref(false)
  const matomoUrl = ref('')
  const matomoSiteId = ref('')
  const umamiUrl = ref('')
  const umamiWebsiteId = ref('')
  const fathomSiteId = ref('')
  const consent = ref<'banner' | 'none'>('banner')
  const tagsBeforeConsent = ref(false)
  const bannerText = ref('')
  const scriptsText = ref('')

  function presetScripts(): TrackingScript[] {
    const scripts: TrackingScript[] = []
    const matomoBase = originInput(matomoUrl.value)
    const matomoId = matomoSiteId.value.trim()
    if (matomoBase || matomoId) scripts.push({ preset: 'matomo', baseUrl: matomoBase, siteId: matomoId })
    const umamiBase = originInput(umamiUrl.value)
    const umamiId = umamiWebsiteId.value.trim()
    if (umamiBase || umamiId) scripts.push({ preset: 'umami', baseUrl: umamiBase, websiteId: umamiId })
    const fathomId = fathomSiteId.value.trim()
    if (fathomId) scripts.push({ preset: 'fathom', siteId: fathomId })
    return scripts
  }

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const data = await api<SettingsPayload>('/settings')
      const t = data.settings.tracking
      ga4.value = t.ga4 ?? ''
      gtm.value = t.gtm ?? ''
      plausible.value = t.plausible ?? ''
      cookiebot.value = t.cookiebot ?? ''
      cloudflareWebAnalytics.value = t.cloudflareWebAnalytics ?? false
      const scripts = readScripts(t.scripts ?? [])
      matomoUrl.value = scripts.matomoUrl
      matomoSiteId.value = scripts.matomoSiteId
      umamiUrl.value = scripts.umamiUrl
      umamiWebsiteId.value = scripts.umamiWebsiteId
      fathomSiteId.value = scripts.fathomSiteId
      scriptsText.value = scripts.scriptsText
      consent.value = t.consent ?? 'banner'
      tagsBeforeConsent.value = t.tagsBeforeConsent ?? false
      bannerText.value = t.bannerText ?? ''
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load settings.'
    } finally {
      loading.value = false
    }
  }

  async function save() {
    saving.value = true
    error.value = ''
    saved.value = ''
    try {
      const data = await api<SettingsPayload>('/settings', {
        method: 'PATCH',
        body: { tracking: { ga4: emptyToNull(ga4.value), gtm: emptyToNull(gtm.value), plausible: emptyToNull(plausible.value), cookiebot: emptyToNull(cookiebot.value), cloudflareWebAnalytics: cloudflareWebAnalytics.value, consent: consent.value, tagsBeforeConsent: tagsBeforeConsent.value, bannerText: emptyToNull(bannerText.value), scripts: [...presetScripts(), ...parseScripts(scriptsText.value)] } },
      })
      saved.value = data.rebuilding ? 'Saved. Updating the live site now.' : 'Saved.'
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not save settings.'
    } finally {
      saving.value = false
    }
  }

  return { loading, saving, error, saved, ga4, gtm, plausible, cookiebot, cloudflareWebAnalytics, matomoUrl, matomoSiteId, umamiUrl, umamiWebsiteId, fathomSiteId, consent, tagsBeforeConsent, bannerText, scriptsText, load, save }
}
