import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { SitePartDoc } from '#shared/site-parts'
import type { SitePartDetail, SitePartListItem } from '../utils/site-parts'

export function useSiteParts(open: (path: string) => unknown) {
  const items = ref<SitePartListItem[]>([])
  const docs = ref<Record<string, SitePartDoc>>({})
  const error = ref('')
  const loading = ref(true)
  const newMenuLabel = ref('')
  const creating = ref(false)

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const data = await api<{ items: SitePartListItem[] }>('/site-parts')
      items.value = data.items
      const details = await Promise.all(data.items.map((p) => api<SitePartDetail>(`/site-parts/${p.id}`).then((d) => [p.id, d.doc] as const)))
      docs.value = Object.fromEntries(details)
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load the site parts.'
    } finally {
      loading.value = false
    }
  }

  async function createMenu() {
    if (!newMenuLabel.value.trim()) return
    creating.value = true
    try {
      const made = await api<{ id: string }>('/site-parts', { method: 'POST', body: { kind: 'menu', label: newMenuLabel.value.trim() } })
      await open(`/site-parts/${made.id}`)
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not add that menu.'
      creating.value = false
    }
  }

  async function createSitePart(kind: 'header' | 'footer') {
    creating.value = true
    try {
      const made = await api<{ id: string }>('/site-parts', { method: 'POST', body: { kind, label: kind === 'header' ? 'Header' : 'Footer' } })
      await open(`/site-parts/${made.id}`)
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : `Could not add that ${kind}.`
      creating.value = false
    }
  }

  function createHeader() {
    return createSitePart('header')
  }

  function createFooter() {
    return createSitePart('footer')
  }

  return { items, docs, error, loading, newMenuLabel, creating, load, createMenu, createHeader, createFooter }
}
