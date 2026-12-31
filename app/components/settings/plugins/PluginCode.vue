<script setup lang="ts">
import { formatByteSize } from '../../../../shared/plugins/labels'
import { pluginScriptSrc } from '../../../../shared/plugins/script-src'
import type { PluginEndpoint } from '../../../../shared/plugins/endpoint'
import type { PluginScriptFile, PluginsSetting } from '../../../types/plugins'

const props = defineProps<{
  pluginId: string
  scripts: string[]
  scriptFiles?: PluginScriptFile[]
  endpoints?: PluginEndpoint[]
  settings: PluginsSetting[]
}>()

const resolvedScripts = computed<PluginScriptFile[]>(() => {
  if (props.scriptFiles?.length) return props.scriptFiles
  return props.scripts.map((path) => ({ path, url: pluginScriptSrc(props.pluginId, path), size: 0 }))
})

const endpointUrls = computed(() => {
  const map = new Map<string, string>()
  for (const field of props.settings) {
    if (field.type === 'endpoint' && field.endpoint && typeof field.value === 'string' && field.value.trim()) {
      map.set(field.endpoint, field.value.trim())
    }
  }
  return map
})

const endpointList = computed(() => props.endpoints ?? [])
</script>

<template>
  <UiSection id="section-code" title="Code and API" description="Public visitor scripts and declared API contracts." icon="link" data-testid="plugin-code-section">
    <div class="space-y-2">
      <h4 class="m-0 text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">JavaScript on public pages</h4>
      <p v-if="!resolvedScripts.length" class="m-0 text-sm text-gray-500 dark:text-gray-400">No JavaScript on public pages.</p>
      <ul v-else class="m-0 list-none divide-y divide-gray-100 rounded-lg border border-gray-200 p-0 dark:divide-gray-800 dark:border-gray-800">
        <li v-for="file in resolvedScripts" :key="file.path" class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm">
          <a :href="file.url" target="_blank" rel="noopener noreferrer" class="break-all font-mono text-xs text-blue-700 no-underline hover:underline dark:text-blue-300">
            {{ file.url }}
          </a>
          <span v-if="file.size > 0" class="font-mono text-xs text-gray-500 dark:text-gray-400">{{ formatByteSize(file.size) }}</span>
        </li>
      </ul>
    </div>

    <div class="space-y-3">
      <h4 class="m-0 text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">API connections</h4>
      <p v-if="!endpointList.length" class="m-0 text-sm text-gray-500 dark:text-gray-400">No API connections.</p>
      <div v-else class="space-y-3">
        <UiCard v-for="endpoint in endpointList" :key="endpoint.name" tone="muted">
          <div class="flex flex-wrap items-center gap-2">
            <span class="rounded bg-gray-200 px-2 py-0.5 font-mono text-xs font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-200">{{ endpoint.method }}</span>
            <span class="font-mono text-sm font-semibold text-gray-900 dark:text-white">{{ endpoint.name }}</span>
          </div>
          <p v-if="endpointUrls.get(endpoint.name)" class="mt-2 mb-0 break-all font-mono text-xs text-gray-700 dark:text-gray-300">
            {{ endpointUrls.get(endpoint.name) }}
          </p>
          <p v-else class="mt-2 mb-0 text-xs font-medium text-amber-800 dark:text-amber-300">
            Not set yet. Add it in Settings above.
          </p>

          <div v-if="endpoint.params.length" class="mt-3">
            <p class="mt-0 mb-1.5 text-xs font-semibold text-gray-600 dark:text-gray-400">Sends</p>
            <div class="overflow-x-auto rounded-lg border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
              <table class="w-full border-collapse text-left text-xs">
                <thead class="border-b border-gray-200 bg-gray-50 text-gray-500 dark:border-gray-800 dark:bg-gray-950/60 dark:text-gray-400">
                  <tr>
                    <th class="px-3 py-1.5 font-medium">Name</th>
                    <th class="px-3 py-1.5 font-medium">Type</th>
                    <th class="px-3 py-1.5 font-medium">Required</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                  <tr v-for="param in endpoint.params" :key="param.name">
                    <td class="px-3 py-1.5 font-mono text-gray-900 dark:text-gray-100">{{ param.name }}</td>
                    <td class="px-3 py-1.5 text-gray-600 dark:text-gray-400">{{ param.type }}</td>
                    <td class="px-3 py-1.5 text-gray-600 dark:text-gray-400">{{ param.required ? 'Yes' : 'No' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="mt-3">
            <p class="mt-0 mb-1.5 text-xs font-semibold text-gray-600 dark:text-gray-400">Gets back</p>
            <pre class="m-0 overflow-x-auto rounded-lg border border-gray-200 bg-white p-2.5 font-mono text-xs text-gray-800 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-200">{{ JSON.stringify(endpoint.example, null, 2) }}</pre>
          </div>
        </UiCard>
      </div>
    </div>
  </UiSection>
</template>
