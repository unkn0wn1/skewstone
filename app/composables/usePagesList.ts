import { ref, type Ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { importKitPictures } from '../utils/kit-import'
import type { WorkflowState } from '#shared/workflow'

export interface PagesListItem {
  id: string
  title: string
  path: string | null
  template: string
  state: WorkflowState
  hasUnpublishedChanges: boolean
  updatedAt: string
}

export interface PagesListTemplate {
  key: string
  label: string
  live?: boolean
}

export interface PagesListKit {
  key: string
  label: string
  summary: string
}

export interface PagesListKitChoice {
  key: string
  title: string
  path: string
}

interface KitPages {
  ready: boolean
  plugins: 'official' | null
  unresolved: { media: string[]; embeds: string[] }
  uploads: { key: string }[]
  embeds: { key: string; provider: string; name: string; config: Record<string, string> }[]
  choices: PagesListKitChoice[]
  pages: { pages: Record<string, unknown>[] }[]
}

interface State {
  open: (path: string) => unknown
  items: Ref<PagesListItem[]>
  total: Ref<number>
  search: Ref<string>
  state: Ref<string>
  error: Ref<string>
  loading: Ref<boolean>
  creating: Ref<boolean>
  showNew: Ref<boolean>
  newTitle: Ref<string>
  newTemplate: Ref<string>
  templates: Ref<PagesListTemplate[]>
  kitMode: Ref<boolean>
  kits: Ref<PagesListKit[]>
  kitKey: Ref<string>
  kitPages: Ref<PagesListKitChoice[]>
  kitPageKey: Ref<string>
  kitNote: Ref<string>
}

async function loadPages(screen: State) {
  screen.loading.value = true
  screen.error.value = ''
  try {
    const q = new URLSearchParams()
    if (screen.search.value) q.set('search', screen.search.value)
    if (screen.state.value) q.set('state', screen.state.value)
    const data = await api<{ items: PagesListItem[]; total: number }>(`/pages?${q.toString()}`)
    screen.items.value = data.items
    screen.total.value = data.total
  } catch (err) {
    screen.error.value = err instanceof ApiError ? err.message : 'Could not load pages.'
  } finally {
    screen.loading.value = false
  }
}

async function loadPageTemplates(screen: State) {
  try {
    const data = await api<{ items: PagesListTemplate[] }>('/templates')
    screen.templates.value = data.items.filter((item) => item.live !== false)
    if (screen.templates.value.some((t) => t.key === 'standard')) screen.newTemplate.value = 'standard'
    else if (screen.templates.value[0]) screen.newTemplate.value = screen.templates.value[0].key
  } catch {
    screen.templates.value = [
      { key: 'standard', label: 'Standard' },
      { key: 'home', label: 'Home' },
      { key: 'campaign', label: 'Campaign' },
      { key: 'story', label: 'Story' },
    ]
  }
}

async function openKitPages(screen: State) {
  screen.kitMode.value = true
  screen.error.value = ''
  screen.kitNote.value = ''
  if (screen.kits.value.length) return
  try {
    const data = await api<{ kits: PagesListKit[] }>('/kits')
    screen.kits.value = data.kits
    screen.kitKey.value = data.kits[0]?.key ?? ''
    if (screen.kitKey.value) await loadKitPages(screen)
  } catch (err) {
    screen.error.value = err instanceof ApiError ? err.message : 'Could not load the kits.'
  }
}

async function loadKitPages(screen: State) {
  screen.kitPages.value = []
  screen.kitPageKey.value = ''
  screen.kitNote.value = ''
  if (!screen.kitKey.value) return
  try {
    const data = await api<KitPages>('/kits/get', { method: 'POST', body: { key: screen.kitKey.value, part: 'pages' } })
    screen.kitPages.value = data.choices
    screen.kitPageKey.value = data.choices[0]?.key ?? ''
    if (data.plugins === 'official') screen.kitNote.value = 'This kit uses plugin sections. They need to be installed, or creating the page will say which section is not allowed.'
  } catch (err) {
    screen.error.value = err instanceof ApiError ? err.message : 'Could not load that kit.'
  }
}

async function createFromKit(screen: State) {
  if (!screen.kitKey.value || !screen.kitPageKey.value) return
  screen.creating.value = true
  screen.error.value = ''
  try {
    const first = await api<KitPages>('/kits/get', { method: 'POST', body: { key: screen.kitKey.value, part: 'pages', page_key: screen.kitPageKey.value } })
    const mediaIds = first.uploads.length ? await importKitPictures(screen.kitKey.value, first.uploads.map((file) => file.key)) : {}
    const embedIds: Record<string, string> = {}
    for (const embed of first.embeds) {
      const made = await api<{ id: string }>('/embeds', { method: 'POST', body: { provider: embed.provider, name: embed.name, config: embed.config } })
      embedIds[embed.key] = made.id
    }
    const ready = await api<KitPages>('/kits/get', {
      method: 'POST',
      body: { key: screen.kitKey.value, part: 'pages', page_key: screen.kitPageKey.value, media_ids: mediaIds, embed_ids: embedIds },
    })
    if (!ready.ready) {
      screen.error.value = 'Some pictures or forms in this page are still unresolved.'
      return
    }
    const batch = ready.pages[0]
    if (!batch) {
      screen.error.value = 'That kit page has nothing to create.'
      return
    }
    const made = await api<{ pages_created: { page_id: string }[] }>('/pages/build', { method: 'POST', body: { pages: batch.pages } })
    const id = made.pages_created[0]?.page_id
    if (!id) {
      screen.error.value = 'The page was not created.'
      return
    }
    screen.showNew.value = false
    await screen.open(`/pages/${id}`)
  } catch (err) {
    screen.error.value = err instanceof ApiError ? err.message : 'Could not create that page.'
  } finally {
    screen.creating.value = false
  }
}

async function createPage(screen: State) {
  if (!screen.newTitle.value.trim()) return
  screen.creating.value = true
  screen.error.value = ''
  try {
    const data = await api<{ page: { id: string } }>('/pages', { method: 'POST', body: { title: screen.newTitle.value.trim(), template: screen.newTemplate.value } })
    screen.showNew.value = false
    await screen.open(`/pages/${data.page.id}`)
  } catch (err) {
    screen.error.value = err instanceof ApiError ? err.message : 'Could not create that page.'
  } finally {
    screen.creating.value = false
  }
}

export function usePagesList(open: (path: string) => unknown) {
  const items = ref<PagesListItem[]>([])
  const total = ref(0)
  const search = ref('')
  const state = ref('')
  const error = ref('')
  const loading = ref(true)
  const creating = ref(false)
  const showNew = ref(false)
  const newTitle = ref('')
  const newTemplate = ref('standard')
  const templates = ref<PagesListTemplate[]>([])
  const kitMode = ref(false)
  const kits = ref<PagesListKit[]>([])
  const kitKey = ref('')
  const kitPages = ref<PagesListKitChoice[]>([])
  const kitPageKey = ref('')
  const kitNote = ref('')
  const screen: State = {
    open, items, total, search, state, error, loading, creating, showNew, newTitle, newTemplate,
    templates, kitMode, kits, kitKey, kitPages, kitPageKey, kitNote,
  }

  return {
    items, total, search, state, error, loading, creating, showNew, newTitle, newTemplate, templates,
    kitMode, kits, kitKey, kitPages, kitPageKey, kitNote,
    load: () => loadPages(screen),
    loadTemplates: () => loadPageTemplates(screen),
    openKitPages: () => openKitPages(screen),
    loadKitPages: () => loadKitPages(screen),
    createFromKit: () => createFromKit(screen),
    createPage: () => createPage(screen),
  }
}
