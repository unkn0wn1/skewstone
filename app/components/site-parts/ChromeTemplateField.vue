<script setup lang="ts">
import type { PluginCatalogChrome } from '#shared/blocks/fields'
import { useCapabilities } from '../../composables/useCapabilities'
import PluginContractSummary from '../plugins/PluginContractSummary.vue'

const BUILTIN = '__builtin__'

const props = defineProps<{
  kind: 'header' | 'footer'
  pluginId?: string | null
  chromePlugins?: PluginCatalogChrome[]
}>()
const emit = defineEmits<{ 'update:pluginId': [string | null] }>()

const capabilities = useCapabilities()
const canConfigure = computed(() => capabilities.can('plugin.configure'))
const plugins = computed(() => props.chromePlugins ?? [])
const selectedId = computed(() => (typeof props.pluginId === 'string' && props.pluginId.trim() ? props.pluginId : null))
const show = computed(() => plugins.value.length > 0 || selectedId.value !== null)
const active = computed(() => plugins.value.find((plugin) => plugin.pluginId === selectedId.value) ?? null)
const missing = computed(() => selectedId.value !== null && !active.value)

const title = computed(() => (props.kind === 'header' ? 'Header template' : 'Footer template'))
const description = computed(() =>
  props.kind === 'header' ? 'Choose the built-in header or an installed header plugin.' : 'Choose the built-in footer or an installed footer plugin.',
)
const warning = computed(() =>
  props.kind === 'header'
    ? 'This header plugin is turned off or uninstalled. The site is using the built-in header.'
    : 'This footer plugin is turned off or uninstalled. The site is using the built-in footer.',
)

const options = computed(() => {
  const counts = new Map<string, number>()
  for (const plugin of plugins.value) counts.set(plugin.name, (counts.get(plugin.name) ?? 0) + 1)
  const rows = [{ name: 'Built-in default', value: BUILTIN }]
  for (const plugin of plugins.value) {
    const name = (counts.get(plugin.name) ?? 0) > 1 ? `${plugin.name} (${plugin.pluginId})` : plugin.name
    rows.push({ name, value: plugin.pluginId })
  }
  if (missing.value && selectedId.value) rows.push({ name: `${selectedId.value} (unavailable)`, value: selectedId.value })
  return rows
})

function choose(value: unknown) {
  const next = String(value ?? '')
  emit('update:pluginId', !next || next === BUILTIN ? null : next)
}
</script>

<template>
  <UiSection
    v-if="show"
    :title="title"
    :description="description"
    :icon="kind"
    data-section="template"
    data-testid="chrome-plugin-select"
  >
    <div>
      <FwbSelect :model-value="selectedId ?? BUILTIN" :options="options" label="Template" @update:model-value="choose" />
      <p v-if="active" class="m-0 mt-1.5 text-xs leading-5 text-gray-600 dark:text-gray-400">Your menus, links, and brand settings are passed to this template.</p>
      <NuxtLink
        v-if="active?.hasSettings && canConfigure"
        :to="`/settings/plugins#plugin-${active.pluginId}`"
        class="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-blue-700 no-underline hover:underline dark:text-blue-300"
      >
        <UiIcon name="settings" :size="13" /> Plugin settings
      </NuxtLink>
    </div>
    <PluginContractSummary
      v-if="active"
      :plugin-id="active.pluginId"
      :plugin-name="active.pluginName ?? active.name"
      :plugin-version="active.pluginVersion ?? active.version"
      :endpoints="active.endpoints"
      :scripts="active.scripts"
      :script-files="active.scriptFiles"
      :origins="active.origins"
    />
    <div
      v-if="missing"
      class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-50"
      role="alert"
      data-testid="chrome-plugin-warning"
    >
      <p class="m-0">{{ warning }}</p>
      <FwbButton class="mt-3" size="sm" color="light" type="button" data-testid="chrome-plugin-builtin" @click="emit('update:pluginId', null)">Use built-in default</FwbButton>
    </div>
  </UiSection>
</template>
