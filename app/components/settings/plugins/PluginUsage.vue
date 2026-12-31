<script setup lang="ts">
import type { PluginUsage } from '../../../types/plugins'

const props = defineProps<{
  usage?: PluginUsage
}>()

const pages = computed(() => props.usage?.pages ?? [])
const siteParts = computed(() => props.usage?.siteParts ?? [])
const empty = computed(() => pages.value.length === 0 && siteParts.value.length === 0)

function statusMeta(item: { inDraft: boolean; live: boolean }): { label: string; cls: string } {
  if (item.live && item.inDraft) return { label: 'Live', cls: 'sb-status-published' }
  if (item.live) return { label: 'Live only', cls: 'sb-status-approved' }
  return { label: 'Draft', cls: 'sb-status-draft' }
}

function blockSummary(blocks: { label: string; count: number }[]): string {
  return blocks.map((b) => (b.count > 1 ? `${b.label} (${b.count})` : b.label)).join(', ')
}
</script>

<template>
  <UiSection id="section-used-on" title="Used on" description="Pages and site parts that place this plugin." icon="pages" data-testid="plugin-usage-section">
    <p v-if="empty" class="m-0 text-sm text-gray-500 dark:text-gray-400">Not used on any pages or site parts yet.</p>

    <div v-if="siteParts.length" class="space-y-2">
      <h4 class="m-0 text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">Site parts</h4>
      <ul class="m-0 list-none divide-y divide-gray-100 rounded-lg border border-gray-200 p-0 dark:divide-gray-800 dark:border-gray-800">
        <li v-for="part in siteParts" :key="part.sitePartId" class="flex items-center justify-between gap-3 px-3.5 py-2.5">
          <div class="min-w-0">
            <NuxtLink :to="part.href" class="text-sm font-medium text-blue-700 no-underline hover:underline dark:text-blue-300">
              {{ part.label }}
            </NuxtLink>
            <span class="ml-2 text-xs text-gray-500 capitalize dark:text-gray-400">{{ part.kind }}</span>
          </div>
          <span class="sb-status shrink-0" :class="statusMeta(part).cls">{{ statusMeta(part).label }}</span>
        </li>
      </ul>
    </div>

    <div v-if="pages.length" class="space-y-2">
      <h4 class="m-0 text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">Pages</h4>
      <ul class="m-0 list-none divide-y divide-gray-100 rounded-lg border border-gray-200 p-0 dark:divide-gray-800 dark:border-gray-800">
        <li v-for="item in pages" :key="item.pageId" class="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
          <div class="min-w-0">
            <NuxtLink :to="item.href" class="text-sm font-medium text-blue-700 no-underline hover:underline dark:text-blue-300">
              {{ item.title }}
            </NuxtLink>
            <p v-if="item.blocks.length" class="mt-0.5 mb-0 text-xs text-gray-500 dark:text-gray-400">
              {{ blockSummary(item.blocks) }}
            </p>
          </div>
          <span class="sb-status shrink-0" :class="statusMeta(item).cls">{{ statusMeta(item).label }}</span>
        </li>
      </ul>
    </div>
  </UiSection>
</template>
