<script setup lang="ts">
import { groupOriginsByDirective, type PluginContractEndpoint, type PluginContractScript } from '#shared/plugins/contracts'
import { formatByteSize } from '#shared/plugins/labels'
import type { PluginOrigin } from '#shared/plugins/manifest'
import { pluginScriptSrc } from '#shared/plugins/script-src'
import { useCapabilities } from '../../composables/useCapabilities'

const props = defineProps<{
  pluginId: string
  pluginName?: string
  pluginVersion?: string
  endpoints?: PluginContractEndpoint[]
  scripts?: string[]
  scriptFiles?: PluginContractScript[]
  origins?: PluginOrigin[]
}>()

const capabilities = useCapabilities()
const canConfigure = computed(() => capabilities.can('plugin.configure'))

const endpointList = computed(() => props.endpoints ?? [])
const resolvedScripts = computed<PluginContractScript[]>(() => {
  if (props.scriptFiles?.length) return props.scriptFiles
  return (props.scripts ?? []).map((path) => ({ path, url: pluginScriptSrc(props.pluginId, path), size: 0 }))
})
const groupedOrigins = computed(() => groupOriginsByDirective(props.origins ?? []))
const detailHref = computed(() => `/settings/plugins/${encodeURIComponent(props.pluginId)}`)
</script>

<template>
  <section
    class="space-y-3 rounded-lg border border-gray-200 bg-gray-50/70 p-3 text-xs dark:border-gray-700 dark:bg-gray-900/60"
    data-testid="plugin-contract-summary"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="min-w-0">
        <p class="m-0 font-semibold text-gray-900 dark:text-white">Plugin contracts</p>
        <p class="mt-0.5 mb-0 truncate font-mono text-[11px] text-gray-500 dark:text-gray-400">
          {{ pluginName || pluginId }}<template v-if="pluginVersion"> · v{{ pluginVersion }}</template>
        </p>
      </div>
      <NuxtLink
        v-if="canConfigure"
        :to="detailHref"
        data-testid="plugin-contract-link"
        class="inline-flex shrink-0 items-center gap-1 font-medium text-blue-700 no-underline hover:underline dark:text-blue-300"
      >
        Plugin details
      </NuxtLink>
    </div>

    <div class="space-y-1.5">
      <p class="m-0 text-[11px] font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">API contracts</p>
      <p v-if="!endpointList.length" class="m-0 text-gray-500 dark:text-gray-400">No declared API contracts.</p>
      <div v-else class="space-y-2">
        <div
          v-for="ep in endpointList"
          :key="ep.name"
          class="space-y-1.5 rounded-md border border-gray-200 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-800"
          :data-testid="`plugin-contract-endpoint-${ep.name}`"
        >
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-gray-800 dark:bg-gray-700 dark:text-gray-200">{{ ep.method }}</span>
            <span class="font-mono font-semibold text-gray-900 dark:text-white">{{ ep.name }}</span>
          </div>
          <p v-if="ep.configuredUrl" class="m-0 break-all font-mono text-[11px] text-gray-700 dark:text-gray-300">
            {{ ep.configuredUrl }}
          </p>
          <p v-else class="m-0 text-[11px] font-medium text-amber-800 dark:text-amber-300">
            Not configured yet.<template v-if="canConfigure"> Set it in plugin settings.</template>
          </p>
          <div v-if="ep.params.length" class="space-y-0.5">
            <p class="m-0 font-medium text-gray-600 dark:text-gray-400">Sends</p>
            <ul class="m-0 list-none space-y-0.5 p-0 text-[11px] text-gray-700 dark:text-gray-300">
              <li v-for="param in ep.params" :key="param.name">
                <span class="font-mono">{{ param.name }}</span> ({{ param.type }}<template v-if="param.required">, required</template>)
              </li>
            </ul>
          </div>
          <div class="space-y-0.5">
            <p class="m-0 font-medium text-gray-600 dark:text-gray-400">Gets back</p>
            <pre class="m-0 overflow-x-auto rounded bg-gray-50 p-1.5 font-mono text-[11px] text-gray-800 dark:bg-gray-900 dark:text-gray-200">{{ JSON.stringify(ep.example, null, 2) }}</pre>
          </div>
        </div>
      </div>
    </div>

    <div v-if="resolvedScripts.length" class="space-y-1">
      <p class="m-0 text-[11px] font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">Public JavaScript</p>
      <ul class="m-0 list-none space-y-1 p-0">
        <li v-for="file in resolvedScripts" :key="file.path" class="flex flex-wrap items-center justify-between gap-2">
          <a :href="file.url" target="_blank" rel="noopener noreferrer" class="break-all font-mono text-[11px] text-blue-700 no-underline hover:underline dark:text-blue-300">
            {{ file.url }}
          </a>
          <span v-if="file.size > 0" class="shrink-0 font-mono text-[11px] text-gray-500 dark:text-gray-400">{{ formatByteSize(file.size) }}</span>
        </li>
      </ul>
    </div>

    <div v-if="groupedOrigins.length" class="space-y-1">
      <p class="m-0 text-[11px] font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">External origins</p>
      <dl class="m-0 space-y-1">
        <div v-for="group in groupedOrigins" :key="group.directive">
          <dt class="font-medium text-gray-700 dark:text-gray-300">{{ group.label }}</dt>
          <dd class="m-0 space-y-0.5">
            <div v-for="origin in group.origins" :key="origin" class="break-all font-mono text-[11px] text-gray-600 dark:text-gray-400">{{ origin }}</div>
          </dd>
        </div>
      </dl>
    </div>
  </section>
</template>
