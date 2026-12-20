import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { CHANGE_STATUS_LABELS, type AgentChangeItem } from '../utils/agents'
import type { PageOption, SitePartDetail, SitePartListItem } from '../utils/site-parts'
import type { PageDoc } from '#shared/page'
import type { PageDiff } from '#shared/diff'
import type { MenuDoc, SitePartDoc, SitePartKind } from '#shared/site-parts'

export interface PreviewItem {
  type: 'page' | 'site_part'
  id: string
  title: string
  path?: string
  kind?: SitePartKind
  created?: boolean
  doc: PageDoc | SitePartDoc | null
  hasBefore: boolean
  diff?: PageDiff | null
}

export interface Preview {
  change: {
    id: string
    title: string
    status: keyof typeof CHANGE_STATUS_LABELS
    publishStatus?: 'queued' | 'publishing' | 'live'
    publishMessage?: string
    reasonByAgent: string
    tokenName: string
    createdAt: string
    publishedAt: string | null
    undoOf: string | null
    decision: { outcome?: string; reasons?: string[]; viaAlwaysAllow?: boolean } | null
  }
  mode: 'draft' | 'after_publish'
  undoable: boolean
  items: PreviewItem[]
}

export function useAgentChange(id: () => string) {
  const data = ref<Preview | null>(null)
  const loading = ref(true)
  const error = ref('')
  const menus = ref<Record<string, MenuDoc>>({})
  const pages = ref<PageOption[]>([])

  async function load() {
    loading.value = true
    error.value = ''
    try {
      data.value = await api<Preview>(`/agent/changes/${id()}/preview`)
      if (data.value.items.some((i) => i.type === 'site_part')) {
        const [pageData, partData] = await Promise.all([
          api<{ items: PageOption[] }>('/pages?page=1&pageSize=100'),
          api<{ items: SitePartListItem[] }>('/site-parts'),
        ])
        pages.value = pageData.items
        const loaded = await Promise.all(
          partData.items
            .filter((p) => p.kind === 'menu')
            .map(async (p) => [p.key, (await api<SitePartDetail>(`/site-parts/${p.id}`)).doc as MenuDoc] as const),
        )
        menus.value = Object.fromEntries(loaded)
      }
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not open this change.'
    } finally {
      loading.value = false
    }
    if (data.value?.change.status === 'publishing' && typeof setTimeout === 'function') {
      setTimeout(() => {
        void loadQuiet()
      }, 400)
    }
  }

  async function loadQuiet() {
    try {
      data.value = await api<Preview>(`/agent/changes/${id()}/preview`)
    } catch {
      return
    }
    if (data.value?.change.status === 'publishing') setTimeout(() => { void loadQuiet() }, 400)
  }

  async function publishThis() {
    error.value = ''
    try {
      const reply = await api<{ message?: string }>('/agent/changes/publish', { method: 'POST', body: { change_ids: [id()] } })
      await load()
      return reply.message ?? 'Publishing now'
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not publish this change.'
      return ''
    }
  }

  return { data, loading, error, menus, pages, load, publishThis }
}

export function useUndoAgentChange(changeId: () => string, title: () => string, done: (message: string) => void) {
  const reason = ref('')
  const busy = ref(false)
  const error = ref('')

  async function undo() {
    busy.value = true
    error.value = ''
    try {
      const r = await api<{ pagesTakenOffline?: string[] }>(`/agent/changes/${changeId()}/undo`, { method: 'POST', body: { reason: reason.value.trim() } })
      const offline = r.pagesTakenOffline?.length ? ` ${r.pagesTakenOffline.length === 1 ? 'The new page' : `The ${r.pagesTakenOffline.length} new pages`} (${r.pagesTakenOffline.join(', ')}) ${r.pagesTakenOffline.length === 1 ? 'is' : 'are'} being taken offline.` : ''
      done(`Undone: "${title()}". The earlier version is going live now.${offline}`)
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not undo that change.'
    } finally {
      busy.value = false
    }
  }

  return { reason, busy, error, undo }
}

export function useAgentChangeList(onError: (text: string) => void, onMessage?: (text: string) => void) {
  const loading = ref(true)
  const publishing = ref(false)
  const changes = ref<AgentChangeItem[]>([])
  const selected = ref<string[]>([])

  async function load() {
    loading.value = true
    try {
      changes.value = (await api<{ changes: AgentChangeItem[] }>('/agent/changes?limit=50')).changes
      selected.value = selected.value.filter((id) => changes.value.some((c) => c.id === id && c.status === 'open'))
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Could not load changes.')
    } finally {
      loading.value = false
    }
  }

  function toggle(id: string, on: boolean) {
    selected.value = on ? [...new Set([...selected.value, id])] : selected.value.filter((x) => x !== id)
  }

  async function publishSelected() {
    if (!selected.value.length) return
    publishing.value = true
    try {
      const reply = await api<{ message?: string }>('/agent/changes/publish', { method: 'POST', body: { change_ids: selected.value } })
      onMessage?.(reply.message ?? 'Publishing now')
      selected.value = []
      await load()
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Could not publish the selected changes.')
    } finally {
      publishing.value = false
    }
  }

  return { loading, publishing, changes, selected, load, toggle, publishSelected }
}
