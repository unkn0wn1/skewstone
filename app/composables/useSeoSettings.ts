import { ref, type Ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { MediaItem } from '../utils/media'
import type { SettingsPayload } from '../utils/settings'
import { defaultRobotsTxt, sanitizeRobotsTxt } from '#shared/robots'

export interface RedirectItem {
  id: string
  fromPath: string
  toPath: string
  statusCode: number
  source: string
}

function fail(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback
}

function useSeoForm(error: Ref<string>, saved: Ref<string>) {
  const saving = ref(false)
  const allowIndexing = ref(true)
  const siteSearch = ref(false)
  const searchNotice = ref('')
  const robotsTxt = ref('')
  const robotsError = ref('')
  const defaultSocialImage = ref<string | null>(null)
  const showPicker = ref(false)

  function apply(data: SettingsPayload) {
    allowIndexing.value = data.settings.seo.allowIndexing
    siteSearch.value = data.settings.search.enabled
    searchNotice.value = data.searchNotice ?? ''
    defaultSocialImage.value = data.settings.seo.defaultSocialImage
    const origin = data.primaryDomain ? `https://${data.primaryDomain}` : null
    robotsTxt.value = data.settings.seo.robotsTxt ?? defaultRobotsTxt(origin)
    robotsError.value = ''
  }

  function robotsForSave(): { ok: true; text: string | null } | { ok: false } {
    const raw = robotsTxt.value
    const fallback = defaultRobotsTxt()
    if (!raw.trim() || raw.trim() === fallback.trim()) return { ok: true, text: null }
    const clean = sanitizeRobotsTxt(raw)
    if (!clean.ok) {
      robotsError.value = clean.message
      return { ok: false }
    }
    robotsError.value = ''
    return { ok: true, text: clean.text }
  }

  async function saveSeo() {
    saving.value = true
    error.value = ''
    saved.value = ''
    robotsError.value = ''
    try {
      const custom = robotsForSave()
      if (!custom.ok) return
      const data = await api<SettingsPayload>('/settings', {
        method: 'PATCH',
        body: {
          seo: {
            allowIndexing: allowIndexing.value,
            defaultSocialImage: defaultSocialImage.value,
            robotsTxt: custom.text,
          },
          search: { enabled: siteSearch.value },
        },
      })
      saved.value = data.rebuilding ? 'Saved. Updating the live site now.' : 'Saved.'
    } catch (err) {
      error.value = fail(err, 'Could not save settings.')
    } finally {
      saving.value = false
    }
  }

  function onPickImage(item: MediaItem) {
    defaultSocialImage.value = item.id
    showPicker.value = false
  }

  return { saving, allowIndexing, siteSearch, searchNotice, robotsTxt, robotsError, defaultSocialImage, showPicker, apply, saveSeo, onPickImage }
}

function useRedirects(error: Ref<string>) {
  const redirects = ref<RedirectItem[]>([])
  const fromPath = ref('')
  const toPath = ref('')
  const statusCode = ref<'301' | '302'>('301')
  const adding = ref(false)

  async function reload() {
    const list = await api<{ items: RedirectItem[] }>('/redirects')
    redirects.value = list.items
  }

  async function addRedirect() {
    if (!fromPath.value.trim() || !toPath.value.trim()) return
    adding.value = true
    error.value = ''
    try {
      await api('/redirects', {
        method: 'POST',
        body: {
          fromPath: fromPath.value.trim(),
          toPath: toPath.value.trim(),
          statusCode: Number(statusCode.value),
        },
      })
      fromPath.value = ''
      toPath.value = ''
      statusCode.value = '301'
      await reload()
    } catch (err) {
      error.value = fail(err, 'Could not add that redirect.')
    } finally {
      adding.value = false
    }
  }

  async function removeRedirect(id: string) {
    if (!confirm('Delete this redirect?')) return
    error.value = ''
    try {
      await api(`/redirects/${id}`, { method: 'DELETE' })
      redirects.value = redirects.value.filter((item) => item.id !== id)
    } catch (err) {
      error.value = fail(err, 'Could not delete that redirect.')
    }
  }

  return { redirects, fromPath, toPath, statusCode, adding, reload, addRedirect, removeRedirect }
}

export function useSeoSettings() {
  const loading = ref(true)
  const error = ref('')
  const saved = ref('')
  const form = useSeoForm(error, saved)
  const redirectList = useRedirects(error)

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const data = await api<SettingsPayload>('/settings')
      form.apply(data)
      await redirectList.reload()
    } catch (err) {
      error.value = fail(err, 'Could not load settings.')
    } finally {
      loading.value = false
    }
  }

  return {
    loading,
    saving: form.saving,
    error,
    saved,
    allowIndexing: form.allowIndexing,
    siteSearch: form.siteSearch,
    searchNotice: form.searchNotice,
    robotsTxt: form.robotsTxt,
    robotsError: form.robotsError,
    defaultSocialImage: form.defaultSocialImage,
    showPicker: form.showPicker,
    redirects: redirectList.redirects,
    fromPath: redirectList.fromPath,
    toPath: redirectList.toPath,
    statusCode: redirectList.statusCode,
    adding: redirectList.adding,
    load,
    saveSeo: form.saveSeo,
    addRedirect: redirectList.addRedirect,
    removeRedirect: redirectList.removeRedirect,
    onPickImage: form.onPickImage,
  }
}
