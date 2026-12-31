<script setup lang="ts">
import type { PluginStatusFilter, PluginTypeFilter } from '../../../composables/usePluginFilters'

const props = defineProps<{
  search: string
  typeFilter: PluginTypeFilter
  statusFilter: PluginStatusFilter
  hasPendingOwner: boolean
  hasActiveFilters: boolean
  shownCount: number
  totalCount: number
}>()

const emit = defineEmits<{
  'update:search': [string]
  'update:typeFilter': [PluginTypeFilter]
  'update:statusFilter': [PluginStatusFilter]
  clear: []
}>()

const TYPE_OPTIONS: { value: PluginTypeFilter; name: string }[] = [
  { value: 'all', name: 'All types' },
  { value: 'page', name: 'Page sections' },
  { value: 'header', name: 'Header' },
  { value: 'footer', name: 'Footer' },
  { value: 'api', name: 'API' },
]

const statusOptions = computed(() => {
  const base: { value: PluginStatusFilter; name: string }[] = [
    { value: 'all', name: 'All statuses' },
    { value: 'enabled', name: 'On' },
    { value: 'disabled', name: 'Off' },
  ]
  if (props.hasPendingOwner || props.statusFilter === 'pending_owner') {
    base.push({ value: 'pending_owner', name: 'Waiting for owner' })
  }
  return base
})

const countLabel = computed(() => {
  if (props.hasActiveFilters) {
    return `${props.shownCount} of ${props.totalCount} ${props.totalCount === 1 ? 'plugin' : 'plugins'}`
  }
  return `${props.totalCount} ${props.totalCount === 1 ? 'plugin' : 'plugins'}`
})
</script>

<template>
  <div class="mb-4 flex flex-wrap items-center gap-3">
    <div class="relative min-w-[200px] flex-1 sm:max-w-xs">
      <UiIcon name="search" :size="16" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gray-400" />
      <input
        type="search"
        :value="search"
        placeholder="Search plugins"
        aria-label="Search plugins"
        data-testid="plugins-search"
        class="w-full rounded-lg border border-gray-300 bg-white py-2 pr-3 pl-9 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:placeholder-gray-500"
        @input="emit('update:search', ($event.target as HTMLInputElement).value)"
      />
    </div>
    <select
      :value="typeFilter"
      aria-label="Filter by type"
      data-testid="plugins-type-filter"
      class="rounded-lg border border-gray-300 bg-white py-2 pr-9 pl-3 text-sm text-gray-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
      @change="emit('update:typeFilter', ($event.target as HTMLSelectElement).value as PluginTypeFilter)"
    >
      <option v-for="opt in TYPE_OPTIONS" :key="opt.value" :value="opt.value">{{ opt.name }}</option>
    </select>
    <select
      :value="statusFilter"
      aria-label="Filter by status"
      data-testid="plugins-status-filter"
      class="rounded-lg border border-gray-300 bg-white py-2 pr-9 pl-3 text-sm text-gray-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
      @change="emit('update:statusFilter', ($event.target as HTMLSelectElement).value as PluginStatusFilter)"
    >
      <option v-for="opt in statusOptions" :key="opt.value" :value="opt.value">{{ opt.name }}</option>
    </select>
    <button
      v-if="hasActiveFilters"
      type="button"
      class="rounded-lg px-2.5 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/50"
      @click="emit('clear')"
    >
      Clear
    </button>
    <span class="ml-auto text-sm text-gray-500 dark:text-gray-400" data-testid="plugins-count">{{ countLabel }}</span>
  </div>
</template>
