<script setup lang="ts">
import { groupOriginsByDirective } from '../../../../shared/plugins/contracts'
import { describePermission } from '../../../../shared/plugins/labels'
import type { PluginsOrigin } from '../../../types/plugins'

const props = defineProps<{
  permissions: string[]
  origins: PluginsOrigin[]
}>()

const describedPermissions = computed(() => props.permissions.map((key) => describePermission(key)))
const groupedOrigins = computed(() => groupOriginsByDirective(props.origins))
</script>

<template>
  <UiSection id="section-permissions" title="What it can do" description="Access this plugin declares in its manifest." icon="approvals" data-testid="plugin-permissions-section">
    <p v-if="!describedPermissions.length" class="m-0 text-sm text-gray-500 dark:text-gray-400">
      Doesn't ask for any special access.
    </p>
    <ul v-else class="m-0 list-none space-y-2.5 p-0 text-sm">
      <li
        v-for="item in describedPermissions"
        :key="item.key"
        class="flex items-start gap-2.5"
        :class="item.unknown ? 'rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100' : 'text-gray-800 dark:text-gray-200'"
      >
        <UiIcon
          :name="item.unknown ? 'warning' : 'check'"
          :size="16"
          class="mt-0.5 shrink-0"
          :class="item.unknown ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'"
        />
        <span>{{ item.text }}</span>
      </li>
    </ul>
  </UiSection>

  <UiSection id="section-origins" title="Websites it loads from" description="External addresses allowed in the page security policy." icon="globe" data-testid="plugin-origins-section">
    <p v-if="!groupedOrigins.length" class="m-0 text-sm text-gray-500 dark:text-gray-400">
      Doesn't load anything from other websites.
    </p>
    <template v-else>
      <dl class="m-0 divide-y divide-gray-100 dark:divide-gray-800">
        <div v-for="group in groupedOrigins" :key="group.directive" class="grid grid-cols-1 gap-1 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-3 sm:gap-4">
          <dt class="text-sm font-medium text-gray-700 dark:text-gray-300">{{ group.label }}</dt>
          <dd class="m-0 space-y-1 sm:col-span-2">
            <div v-for="origin in group.origins" :key="origin" class="break-all font-mono text-xs text-gray-800 dark:text-gray-200">{{ origin }}</div>
          </dd>
        </div>
      </dl>
      <p class="m-0 text-xs text-gray-500 dark:text-gray-400">
        Visitors' browsers will contact these addresses when they view a page that uses this plugin.
      </p>
    </template>
  </UiSection>
</template>
