<script setup lang="ts">
import { classifyPluginType } from '../../../../shared/plugins/labels'
import type { PluginsRow } from '../../../types/plugins'
import { usageSummaryLabel, type PluginSortDir, type PluginSortKey } from '../../../composables/usePluginFilters'

const props = defineProps<{
  plugins: PluginsRow[]
  sortKey: PluginSortKey
  sortDir: PluginSortDir
  filterQuery: Record<string, string>
}>()

const emit = defineEmits<{
  sort: [key: 'name' | 'usage' | 'status']
}>()

function detailLocation(plugin: PluginsRow) {
  const path = `/settings/plugins/${encodeURIComponent(plugin.pluginId)}`
  return Object.keys(props.filterQuery).length ? { path, query: props.filterQuery } : path
}

function statusMeta(status: PluginsRow['status']): { label: string; cls: string } {
  if (status === 'enabled') return { label: 'On', cls: 'sb-status-published' }
  if (status === 'pending_owner') return { label: 'Waiting for owner', cls: 'sb-status-in_review' }
  return { label: 'Off', cls: 'sb-status-draft' }
}

function usageUsed(plugin: PluginsRow): boolean {
  return ((plugin.usage?.pageCount ?? 0) + (plugin.usage?.sitePartCount ?? 0)) > 0
}

function sortArrow(key: 'name' | 'usage' | 'status'): string {
  if (props.sortKey !== key) return ''
  return props.sortDir === 'asc' ? ' ↑' : ' ↓'
}

function ariaSort(key: 'name' | 'usage' | 'status'): 'ascending' | 'descending' | 'none' {
  if (props.sortKey !== key) return 'none'
  return props.sortDir === 'asc' ? 'ascending' : 'descending'
}
</script>

<template>
  <UiCard flush class="overflow-hidden">
    <div class="overflow-x-auto">
      <table class="w-full border-collapse text-left text-sm">
        <thead class="hidden border-b border-gray-200 bg-gray-50/80 text-xs font-medium tracking-wide text-gray-500 uppercase md:table-header-group dark:border-gray-800 dark:bg-gray-950/50 dark:text-gray-400">
          <tr>
            <th scope="col" class="px-4 py-3" :aria-sort="ariaSort('name')">
              <button type="button" class="inline-flex items-center gap-1 font-medium uppercase hover:text-gray-900 dark:hover:text-white" @click="emit('sort', 'name')">
                Name<span>{{ sortArrow('name') }}</span>
              </button>
            </th>
            <th scope="col" class="px-4 py-3">Type</th>
            <th scope="col" class="px-4 py-3" :aria-sort="ariaSort('usage')">
              <button type="button" class="inline-flex items-center gap-1 font-medium uppercase hover:text-gray-900 dark:hover:text-white" @click="emit('sort', 'usage')">
                Used on<span>{{ sortArrow('usage') }}</span>
              </button>
            </th>
            <th scope="col" class="px-4 py-3">Source</th>
            <th scope="col" class="px-4 py-3">Version</th>
            <th scope="col" class="px-4 py-3">JS</th>
            <th scope="col" class="px-4 py-3 text-right" :aria-sort="ariaSort('status')">
              <button type="button" class="inline-flex items-center gap-1 font-medium uppercase hover:text-gray-900 dark:hover:text-white" @click="emit('sort', 'status')">
                Status<span>{{ sortArrow('status') }}</span>
              </button>
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-gray-200/80 dark:divide-gray-800">
          <tr
            v-for="plugin in plugins"
            :key="plugin.id"
            :data-testid="`plugin-row-${plugin.pluginId}`"
            class="group relative transition hover:bg-gray-50/90 dark:hover:bg-gray-800/50"
          >
            <td class="px-4 py-3.5 align-middle">
              <div class="flex items-start justify-between gap-3 md:block">
                <div class="min-w-0">
                  <NuxtLink
                    :to="detailLocation(plugin)"
                    class="font-medium text-gray-900 no-underline after:absolute after:inset-0 focus:outline-none focus-visible:underline group-hover:text-blue-700 dark:text-white dark:group-hover:text-blue-300"
                  >
                    {{ plugin.name }}
                  </NuxtLink>
                  <p class="mt-0.5 mb-0 font-mono text-xs text-gray-500 dark:text-gray-400">{{ plugin.pluginId }}</p>
                </div>
                <span class="shrink-0 md:hidden">
                  <span class="sb-status" :class="statusMeta(plugin.status).cls">{{ statusMeta(plugin.status).label }}</span>
                </span>
              </div>
              <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600 md:hidden dark:text-gray-400">
                <span>{{ classifyPluginType(plugin).label }}</span>
                <span>{{ usageSummaryLabel(plugin) }}</span>
                <span>{{ plugin.trust }}</span>
                <span class="font-mono">v{{ plugin.version }}</span>
                <span v-if="plugin.scripts.length" class="rounded border border-gray-300 px-1.5 py-0.5 text-[11px] font-medium text-gray-700 dark:border-gray-600 dark:text-gray-300">Runs JS</span>
              </div>
            </td>
            <td class="hidden px-4 py-3.5 align-middle text-gray-700 md:table-cell dark:text-gray-300">
              {{ classifyPluginType(plugin).label }}
            </td>
            <td class="hidden px-4 py-3.5 align-middle md:table-cell" :class="usageUsed(plugin) ? 'text-gray-800 dark:text-gray-200' : 'text-gray-400 dark:text-gray-500'">
              {{ usageSummaryLabel(plugin) }}
            </td>
            <td class="hidden px-4 py-3.5 align-middle md:table-cell">
              <span
                v-if="plugin.trust === 'Official'"
                class="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-blue-200 ring-inset dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800"
              >
                Official
              </span>
              <span
                v-else
                class="inline-flex items-center rounded-full border border-gray-300 bg-transparent px-2.5 py-0.5 text-xs font-medium text-gray-700 dark:border-gray-600 dark:text-gray-300"
              >
                {{ plugin.trust }}
              </span>
            </td>
            <td class="hidden px-4 py-3.5 align-middle font-mono text-xs text-gray-600 md:table-cell dark:text-gray-400">
              v{{ plugin.version }}
            </td>
            <td class="hidden px-4 py-3.5 align-middle md:table-cell">
              <span
                v-if="plugin.scripts.length"
                title="Adds JavaScript to public pages that use it."
                class="relative z-10 inline-flex items-center rounded-full border border-gray-300 px-2 py-0.5 text-xs font-medium text-gray-700 dark:border-gray-600 dark:text-gray-300"
              >
                Runs JS
              </span>
            </td>
            <td class="hidden px-4 py-3.5 text-right align-middle md:table-cell">
              <span class="sb-status" :class="statusMeta(plugin.status).cls">{{ statusMeta(plugin.status).label }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </UiCard>
</template>
