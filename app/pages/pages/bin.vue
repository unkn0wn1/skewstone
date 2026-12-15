<script setup lang="ts">
// Deleted pages. Restore undoes the delete_page change (ADR 0029), same as undo_change.
import { timeAgo } from '../../utils/format'
import { can } from '#shared/roles'

definePageMeta({ layout: 'builder' })

const { user } = useSession()
const { items, loading, error, notice, restoring, load, restore } = usePagesBin()
const allowed = computed(() => Boolean(user.value && can(user.value, 'page.restoreFromBin')))

onMounted(load)
</script>

<template>
  <div class="sb-page">
    <UiPageHeader title="Bin" description="Pages that were deleted. Restore undoes the delete." :back="{ to: '/pages', label: 'Pages' }" />
    <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
    <FwbAlert v-if="notice" type="success" class="mb-4" data-testid="bin-notice">{{ notice }} <NuxtLink to="/pages">Back to pages</NuxtLink></FwbAlert>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading the bin…</p>
    <UiEmptyState v-else-if="!items.length" icon="pages" title="The bin is empty" description="Deleted pages wait here until you restore them." />
    <ul v-else class="m-0 flex list-none flex-col gap-2 p-0">
      <li v-for="item in items" :key="item.id" data-testid="bin-row" class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 dark:border-gray-800 dark:bg-gray-900">
        <div class="min-w-0">
          <p class="m-0 break-words text-base font-semibold text-gray-900 dark:text-white">{{ item.title }}</p>
          <p class="m-0 truncate font-mono text-xs text-gray-500 dark:text-gray-400">{{ item.path || 'No address' }} · deleted {{ timeAgo(item.deletedAt) }}</p>
        </div>
        <FwbButton v-if="allowed" size="sm" color="light" :disabled="restoring === item.id" @click="restore(item)">{{ restoring === item.id ? 'Restoring…' : 'Restore' }}</FwbButton>
      </li>
    </ul>
  </div>
</template>
