<script setup lang="ts">
import { classifyPluginType } from '../../../../shared/plugins/labels'
import SettingsNav from '../../../components/settings/SettingsNav.vue'
import PluginSettingsFields from '../../../components/settings/PluginSettingsFields.vue'
import PluginAccess from '../../../components/settings/plugins/PluginAccess.vue'
import PluginCode from '../../../components/settings/plugins/PluginCode.vue'
import PluginCss from '../../../components/settings/plugins/PluginCss.vue'
import PluginDangerZone from '../../../components/settings/plugins/PluginDangerZone.vue'
import PluginUsage from '../../../components/settings/plugins/PluginUsage.vue'
import { testPluginEndpoint } from '../../../composables/plugin-endpoint-test'
import type { PluginDraftValue } from '../../../composables/plugin-settings-draft'
import type { PluginsRow, PluginsSetting } from '../../../types/plugins'
import { usageSummaryLabel } from '../../../composables/usePluginFilters'

definePageMeta({ layout: 'builder' })

const route = useRoute()
const router = useRouter()
const session = useSession()
const capabilities = useCapabilities()
const actions = computed(() => ({
  configure: capabilities.can('plugin.configure'),
  install: capabilities.can('plugin.install'),
  approve: capabilities.can('plugin.approve'),
}))

const {
  loading,
  busy,
  loadError,
  notice,
  cardErrors,
  plugins,
  drafts,
  cssDrafts,
  confirmPhrase,
  endpointHold,
  load,
  run,
  textValue,
  saveSettings,
  saveCss,
  removeData,
} = usePlugins()

const endpointNotes = reactive<Record<string, string>>({})
const showDisableConfirm = ref(false)

const targetParam = computed(() => decodeURIComponent(String(route.params.id ?? '')))
const plugin = computed<PluginsRow | null>(() =>
  plugins.value.find((item) => item.pluginId === targetParam.value || item.id === targetParam.value) ?? null,
)

const backTo = computed(() => {
  const query: Record<string, string> = {}
  for (const key of ['q', 'type', 'status', 'sort', 'dir']) {
    const val = route.query[key]
    if (typeof val === 'string' && val) query[key] = val
  }
  return Object.keys(query).length ? { path: '/settings/plugins', query } : '/settings/plugins'
})

const inUse = computed(() => {
  const p = plugin.value
  return !!p && ((p.usage?.pageCount ?? 0) + (p.usage?.sitePartCount ?? 0)) > 0
})

const usageSummary = computed(() => (plugin.value ? usageSummaryLabel(plugin.value) : 'Not used'))

const statusMeta = computed(() => {
  const status = plugin.value?.status
  if (status === 'enabled') return { label: 'On', cls: 'sb-status-published' }
  if (status === 'pending_owner') return { label: 'Waiting for owner', cls: 'sb-status-in_review' }
  return { label: 'Off', cls: 'sb-status-draft' }
})

const jumpLinks = computed(() => {
  const p = plugin.value
  if (!p) return []
  const items = [{ id: 'section-used-on', label: 'Used on' }]
  if (p.settings.length) items.push({ id: 'section-settings', label: 'Settings' })
  items.push({ id: 'section-css', label: 'Custom CSS' })
  items.push({ id: 'section-permissions', label: 'What it can do' })
  items.push({ id: 'section-origins', label: 'Websites it loads from' })
  items.push({ id: 'section-code', label: 'Code and API' })
  if (actions.value.install) items.push({ id: 'section-danger', label: 'Danger zone' })
  return items
})

function setCurrentDraft(key: string, value: PluginDraftValue) {
  const p = plugin.value
  if (!p) return
  const draft = drafts[p.id]
  if (!draft) return
  draft[key] = value
}

async function onTest(row: PluginsRow, field: PluginsSetting) {
  const key = `${row.id}:${field.key}`
  const endpoint = row.endpoints?.find((item) => item.name === field.endpoint)
  endpointNotes[key] = await testPluginEndpoint({
    address: textValue(row.id, field.key),
    endpoint,
    primaryDomain: session.site.value?.primaryDomain ?? null,
  })
}

function onToggleStatus(next: boolean) {
  const p = plugin.value
  if (!p) return
  if (next) {
    void run(p.id, 'enable')
    return
  }
  if (inUse.value) {
    showDisableConfirm.value = true
    return
  }
  void run(p.id, 'disable')
}

function requestDisable() {
  const p = plugin.value
  if (!p) return
  if (inUse.value) showDisableConfirm.value = true
  else void run(p.id, 'disable')
}

async function confirmDisable() {
  const p = plugin.value
  showDisableConfirm.value = false
  if (!p) return
  await run(p.id, 'disable')
}

async function onUninstall() {
  const p = plugin.value
  if (!p) return
  await run(p.id, 'uninstall')
  if (!cardErrors.value[p.id]?.length) {
    await router.push(backTo.value)
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div class="sb-page">
    <SettingsNav />

    <div class="mb-4">
      <NuxtLink :to="backTo" class="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 no-underline hover:text-gray-900 dark:text-gray-400 dark:hover:text-white" data-testid="plugins-back-link">
        <UiIcon name="back" :size="15" /> Plugins
      </NuxtLink>
    </div>

    <FwbAlert v-if="loadError" type="danger" class="mb-4">{{ loadError }}</FwbAlert>
    <FwbAlert v-else-if="notice" type="success" class="mb-4">{{ notice }}</FwbAlert>

    <p v-if="loading" class="text-sm text-gray-500 dark:text-gray-400">Loading plugin...</p>

    <UiEmptyState
      v-else-if="!plugin"
      icon="strip"
      title="Plugin not found"
      description="This plugin is not installed on this site."
    >
      <NuxtLink :to="backTo" class="rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm font-medium text-gray-800 no-underline hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800">
        Back to Plugins
      </NuxtLink>
    </UiEmptyState>

    <div v-else class="flex items-start gap-8" :data-testid="`plugin-detail-${plugin.pluginId}`">
      <div class="min-w-0 flex-1 max-w-4xl space-y-6">
        <UiCard>
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div class="min-w-0 space-y-2">
              <div class="flex flex-wrap items-center gap-3">
                <h1 class="m-0 text-2xl font-semibold tracking-tight text-gray-900 dark:text-white">{{ plugin.name }}</h1>
                <span class="sb-status" :class="statusMeta.cls">{{ statusMeta.label }}</span>
              </div>
              <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-gray-600 dark:text-gray-400">
                <span class="font-mono text-gray-700 dark:text-gray-300">{{ plugin.pluginId }}</span>
                <span aria-hidden="true">·</span>
                <span class="font-mono">v{{ plugin.version }}</span>
                <span aria-hidden="true">·</span>
                <span>{{ classifyPluginType(plugin).label }}</span>
                <span aria-hidden="true">·</span>
                <span
                  v-if="plugin.trust === 'Official'"
                  class="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 font-medium text-blue-700 ring-1 ring-blue-200 ring-inset dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800"
                >
                  Official
                </span>
                <span
                  v-else
                  class="inline-flex items-center rounded-full border border-gray-300 px-2 py-0.5 font-medium text-gray-700 dark:border-gray-600 dark:text-gray-300"
                >
                  {{ plugin.trust }}
                </span>
                <span
                  v-if="plugin.scripts.length"
                  title="Adds JavaScript to public pages that use it."
                  class="inline-flex items-center rounded-full border border-gray-300 px-2 py-0.5 font-medium text-gray-700 dark:border-gray-600 dark:text-gray-300"
                >
                  Runs JS
                </span>
              </div>
              <p v-if="plugin.description" class="m-0 max-w-2xl text-sm text-gray-600 dark:text-gray-400">{{ plugin.description }}</p>
            </div>

            <div v-if="actions.install" class="flex shrink-0 items-center gap-3">
              <FwbButton
                v-if="plugin.status === 'pending_owner' && actions.approve"
                type="button"
                :disabled="busy"
                data-testid="plugin-approve-btn"
                @click="run(plugin.id, 'approve')"
              >
                Allow and turn on
              </FwbButton>
              <FwbToggle
                v-else-if="plugin.status !== 'pending_owner'"
                :model-value="plugin.status === 'enabled'"
                :label="plugin.status === 'enabled' ? 'On' : 'Off'"
                :disabled="busy"
                data-testid="plugin-status-toggle"
                @update:model-value="onToggleStatus(Boolean($event))"
              />
            </div>
          </div>

          <FwbAlert v-if="plugin.status === 'pending_owner'" type="warning" class="mt-4">
            An owner has to approve this plugin before it can load those addresses.
          </FwbAlert>

          <ul v-if="cardErrors[plugin.id]?.length" class="mt-4 mb-0 list-none space-y-1 p-0">
            <li v-for="issue in cardErrors[plugin.id]" :key="`${issue.path}-${issue.message}`" class="text-sm text-red-700 dark:text-red-400">
              {{ issue.path }}: {{ issue.message }}
            </li>
          </ul>
        </UiCard>

        <PluginUsage :usage="plugin.usage" />

        <UiSection
          v-if="plugin.settings.length"
          id="section-settings"
          title="Settings"
          description="Changes apply to every page and site part using this plugin."
          icon="settings"
          data-testid="plugin-settings-section"
        >
          <form class="space-y-4" @submit.prevent="saveSettings(plugin)">
            <PluginSettingsFields
              :plugin-id="plugin.id"
              :fields="plugin.settings"
              :draft="drafts[plugin.id] ?? {}"
              :busy="busy"
              :endpoint-notes="endpointNotes"
              @update="(key, value) => setCurrentDraft(key, value)"
              @test="onTest(plugin, $event)"
            />
            <FwbAlert v-if="endpointHold?.pluginId === plugin.id" type="warning">
              This save would let the published page call {{ endpointHold.origins.join(', ') }}.
            </FwbAlert>
            <div class="flex flex-wrap items-center gap-3 pt-1">
              <FwbButton type="submit" :disabled="busy" data-testid="plugin-settings-save">Save settings</FwbButton>
              <FwbButton v-if="endpointHold?.pluginId === plugin.id" type="button" color="light" :disabled="busy" @click="saveSettings(plugin, true)">
                Allow this address
              </FwbButton>
            </div>
          </form>
        </UiSection>

        <PluginCss
          :plugin-name="plugin.name"
          :css="cssDrafts[plugin.id] ?? ''"
          :saved-css="plugin.css"
          :busy="busy"
          @update:css="cssDrafts[plugin.id] = $event"
          @save="saveCss(plugin)"
        />

        <PluginAccess :permissions="plugin.permissions" :origins="plugin.origins" />

        <PluginCode
          :plugin-id="plugin.pluginId"
          :scripts="plugin.scripts"
          :script-files="plugin.scriptFiles"
          :endpoints="plugin.endpoints"
          :settings="plugin.settings"
        />

        <PluginDangerZone
          v-if="actions.install"
          :plugin-name="plugin.name"
          :status="plugin.status"
          :usage-summary="usageSummary"
          :in-use="inUse"
          :confirm-phrase="confirmPhrase[plugin.pluginId] ?? ''"
          :busy="busy"
          @request-disable="requestDisable"
          @uninstall="onUninstall"
          @update:confirm-phrase="confirmPhrase[plugin.pluginId] = $event"
          @remove-data="removeData(plugin.pluginId, plugin.id)"
        />
      </div>

      <aside class="sticky top-8 hidden w-48 shrink-0 xl:block" aria-label="On this page">
        <p class="mt-0 mb-2.5 text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">On this page</p>
        <nav class="space-y-1.5 border-l border-gray-200 pl-3 dark:border-gray-800">
          <a
            v-for="link in jumpLinks"
            :key="link.id"
            :href="`#${link.id}`"
            class="block text-xs text-gray-600 no-underline hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
          >
            {{ link.label }}
          </a>
        </nav>
      </aside>
    </div>

    <Teleport to="body">
      <div v-if="showDisableConfirm && plugin" class="fixed inset-0 z-50 flex items-center justify-center bg-gray-950/50 p-4" role="dialog" aria-modal="true" @click.self="showDisableConfirm = false">
        <div class="w-full max-w-md rounded-xl border border-gray-200 bg-white p-5 shadow-xl dark:border-gray-800 dark:bg-gray-900">
          <h4 class="m-0 text-base font-semibold text-gray-900 dark:text-white">Turn off {{ plugin.name }}?</h4>
          <p class="mt-2 mb-0 text-sm text-gray-600 dark:text-gray-400">
            It's used on {{ usageSummary }}. Turning it off stops it from rendering on those places until you turn it back on.
          </p>
          <div class="mt-5 flex justify-end gap-2">
            <FwbButton color="light" size="sm" type="button" @click="showDisableConfirm = false">Cancel</FwbButton>
            <FwbButton color="red" size="sm" type="button" :disabled="busy" @click="confirmDisable">Turn off</FwbButton>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
