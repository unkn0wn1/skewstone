import { computed, ref, type Ref } from 'vue'
import { classifyPluginType } from '../../shared/plugins/labels'
import type { PluginsRow } from '../types/plugins'

export type PluginTypeFilter = 'all' | 'page' | 'header' | 'footer' | 'api'
export type PluginStatusFilter = 'all' | 'enabled' | 'disabled' | 'pending_owner'
export type PluginSortKey = 'default' | 'name' | 'usage' | 'status'
export type PluginSortDir = 'asc' | 'desc'

export interface PluginFilterQuery {
  q?: string
  type?: string
  status?: string
  sort?: string
  dir?: string
}

const VALID_TYPES = new Set<PluginTypeFilter>(['all', 'page', 'header', 'footer', 'api'])
const VALID_STATUSES = new Set<PluginStatusFilter>(['all', 'enabled', 'disabled', 'pending_owner'])
const VALID_SORTS = new Set<PluginSortKey>(['default', 'name', 'usage', 'status'])

function usageTotal(plugin: PluginsRow): number {
  return (plugin.usage?.pageCount ?? 0) + (plugin.usage?.sitePartCount ?? 0)
}

function statusRank(status: PluginsRow['status']): number {
  if (status === 'pending_owner') return 0
  if (status === 'enabled') return 1
  return 2
}

export function usageSummaryLabel(plugin: PluginsRow): string {
  const usage = plugin.usage
  if (!usage) return 'Not used'
  const parts: string[] = []
  if (usage.siteParts.length) {
    for (const part of usage.siteParts) {
      parts.push(part.kind === 'header' ? 'Site header' : 'Site footer')
    }
  }
  if (usage.pageCount > 0) {
    parts.push(usage.pageCount === 1 ? '1 page' : `${usage.pageCount} pages`)
  }
  return parts.length ? parts.join(', ') : 'Not used'
}

function matchesFilter(plugin: PluginsRow, term: string, typeFilter: PluginTypeFilter, statusFilter: PluginStatusFilter): boolean {
  if (term) {
    const hay = `${plugin.name} ${plugin.pluginId} ${plugin.description ?? ''}`.toLowerCase()
    if (!hay.includes(term)) return false
  }
  if (typeFilter !== 'all') {
    const info = classifyPluginType(plugin)
    if (typeFilter === 'api' ? !info.matchesApi : info.kind !== typeFilter) return false
  }
  return statusFilter === 'all' || plugin.status === statusFilter
}

function comparePlugins(a: PluginsRow, b: PluginsRow, sortKey: PluginSortKey, sortDir: PluginSortDir): number {
  const dir = sortDir === 'desc' ? -1 : 1
  if (sortKey === 'name') return dir * (a.name.localeCompare(b.name) || a.pluginId.localeCompare(b.pluginId))
  if (sortKey === 'usage') return dir * (usageTotal(a) - usageTotal(b)) || a.name.localeCompare(b.name)
  if (sortKey === 'status') return dir * (statusRank(a.status) - statusRank(b.status)) || a.name.localeCompare(b.name)
  const pendingDiff = (a.status === 'pending_owner' ? 0 : 1) - (b.status === 'pending_owner' ? 0 : 1)
  return pendingDiff !== 0 ? pendingDiff : a.name.localeCompare(b.name) || a.pluginId.localeCompare(b.pluginId)
}

export function usePluginFilters(plugins: Ref<PluginsRow[]>, initial: PluginFilterQuery = {}) {
  const search = ref(typeof initial.q === 'string' ? initial.q : '')
  const typeFilter = ref<PluginTypeFilter>(VALID_TYPES.has(initial.type as PluginTypeFilter) ? (initial.type as PluginTypeFilter) : 'all')
  const statusFilter = ref<PluginStatusFilter>(VALID_STATUSES.has(initial.status as PluginStatusFilter) ? (initial.status as PluginStatusFilter) : 'all')
  const sortKey = ref<PluginSortKey>(VALID_SORTS.has(initial.sort as PluginSortKey) ? (initial.sort as PluginSortKey) : 'default')
  const sortDir = ref<PluginSortDir>(initial.dir === 'desc' ? 'desc' : 'asc')

  const hasPendingOwner = computed(() => plugins.value.some((p) => p.status === 'pending_owner'))
  const hasActiveFilters = computed(() => search.value.trim().length > 0 || typeFilter.value !== 'all' || statusFilter.value !== 'all')

  const filtered = computed(() => {
    const term = search.value.trim().toLowerCase()
    return plugins.value
      .filter((plugin) => matchesFilter(plugin, term, typeFilter.value, statusFilter.value))
      .sort((a, b) => comparePlugins(a, b, sortKey.value, sortDir.value))
  })

  function toggleSort(key: 'name' | 'usage' | 'status') {
    if (sortKey.value === key) {
      sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
    } else {
      sortKey.value = key
      sortDir.value = key === 'usage' ? 'desc' : 'asc'
    }
  }

  function clearFilters() {
    search.value = ''
    typeFilter.value = 'all'
    statusFilter.value = 'all'
  }

  const queryObject = computed<Record<string, string>>(() => {
    const q: Record<string, string> = {}
    if (search.value.trim()) q.q = search.value.trim()
    if (typeFilter.value !== 'all') q.type = typeFilter.value
    if (statusFilter.value !== 'all') q.status = statusFilter.value
    if (sortKey.value !== 'default') {
      q.sort = sortKey.value
      q.dir = sortDir.value
    }
    return q
  })

  return { search, typeFilter, statusFilter, sortKey, sortDir, hasPendingOwner, hasActiveFilters, filtered, queryObject, toggleSort, clearFilters }
}
