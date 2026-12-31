<script setup lang="ts">
import SettingsNav from '../../../components/settings/SettingsNav.vue'
import PluginAddPanel from '../../../components/settings/plugins/PluginAddPanel.vue'
import PluginFilters from '../../../components/settings/plugins/PluginFilters.vue'
import PluginList from '../../../components/settings/plugins/PluginList.vue'
import PluginModals from '../../../components/settings/plugins/PluginModals.vue'
import { usePluginFilters } from '../../../composables/usePluginFilters'

definePageMeta({ layout: 'builder' })

const route = useRoute()
const router = useRouter()
const capabilities = useCapabilities()
const actions = computed(() => ({
  configure: capabilities.can('plugin.configure'),
  install: capabilities.can('plugin.install'),
}))
const canManageSettings = computed(() => capabilities.can('settings.manage'))

const {
  loading,
  busy,
  loadError,
  notice,
  formErrors,
  cardErrors,
  plugins,
  proposals,
  leftovers,
  catalogue,
  catalogueLoading,
  catalogueErrors,
  installErrors,
  confirmPhrase,
  archiveFile,
  signatureFile,
  formKey,
  adminConfirmsOrigins,
  choiceSaving,
  trustHold,
  originHold,
  load,
  loadCatalogue,
  loadChoices,
  installFromRepo,
  onChoice,
  addPlugin,
  run,
  removeData,
  confirmTrust,
  confirmOrigins,
} = usePlugins()

const addOpen = ref(false)
const modalMode = ref<null | 'proposals' | 'leftovers'>(null)

const {
  search,
  typeFilter,
  statusFilter,
  sortKey,
  sortDir,
  hasPendingOwner,
  hasActiveFilters,
  filtered,
  queryObject,
  toggleSort,
  clearFilters,
} = usePluginFilters(plugins, {
  q: typeof route.query.q === 'string' ? route.query.q : undefined,
  type: typeof route.query.type === 'string' ? route.query.type : undefined,
  status: typeof route.query.status === 'string' ? route.query.status : undefined,
  sort: typeof route.query.sort === 'string' ? route.query.sort : undefined,
  dir: typeof route.query.dir === 'string' ? route.query.dir : undefined,
})

const pendingOwnerCount = computed(() => plugins.value.filter((p) => p.status === 'pending_owner').length)

function onFile(which: 'archive' | 'signature', event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  const file = target.files?.[0] ?? null
  if (which === 'archive') {
    archiveFile.value = file
    trustHold.value = null
    originHold.value = null
  } else signatureFile.value = file
}

function setPhrase(pluginId: string, value: string) {
  confirmPhrase[pluginId] = value
}

function openAddPanel() {
  addOpen.value = true
  if (actions.value.install && !catalogue.value.length && !catalogueLoading.value) {
    void loadCatalogue()
  }
}

watch(queryObject, (next) => {
  if (!import.meta.client) return
  void router.replace({ query: next })
})

watch(canManageSettings, (allowed) => {
  if (allowed) void loadChoices()
}, { immediate: true })

onMounted(() => {
  if (import.meta.client && window.location.hash.startsWith('#plugin-')) {
    const targetId = window.location.hash.slice('#plugin-'.length).trim()
    if (targetId) {
      void router.replace(`/settings/plugins/${encodeURIComponent(targetId)}`)
      return
    }
  }
  void load()
  if (actions.value.install) void loadCatalogue()
})
</script>

<template>
  <div class="sb-page">
    <SettingsNav />

    <UiPageHeader title="Plugins" description="Sections, headers and footers you can add to this site.">
      <FwbButton v-if="actions.install" type="button" data-testid="add-plugin-btn" @click="openAddPanel">
        Add plugin
      </FwbButton>
    </UiPageHeader>

    <FwbAlert v-if="loadError" type="danger" class="mb-4">{{ loadError }}</FwbAlert>
    <FwbAlert v-else-if="notice" type="success" class="mb-4">{{ notice }}</FwbAlert>

    <div v-if="!loading" class="mb-5 space-y-3">
      <FwbAlert v-if="actions.install && proposals.length" type="info" data-testid="proposals-banner">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <span>An AI agent has suggested {{ proposals.length }} {{ proposals.length === 1 ? 'plugin change' : 'plugin changes' }}.</span>
          <FwbButton size="xs" color="light" type="button" @click="modalMode = 'proposals'">Review</FwbButton>
        </div>
      </FwbAlert>

      <FwbAlert v-if="pendingOwnerCount > 0" type="warning" data-testid="pending-owner-banner">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <span>{{ pendingOwnerCount }} {{ pendingOwnerCount === 1 ? 'plugin is' : 'plugins are' }} waiting for an owner to approve external addresses.</span>
          <FwbButton
            v-if="statusFilter !== 'pending_owner'"
            size="xs"
            color="light"
            type="button"
            @click="statusFilter = 'pending_owner'"
          >
            Show waiting
          </FwbButton>
        </div>
      </FwbAlert>

      <FwbAlert v-if="actions.install && leftovers.length" type="dark" data-testid="leftovers-banner">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <span>Settings remain from {{ leftovers.length }} {{ leftovers.length === 1 ? 'uninstalled plugin' : 'uninstalled plugins' }}.</span>
          <FwbButton size="xs" color="light" type="button" @click="modalMode = 'leftovers'">Review</FwbButton>
        </div>
      </FwbAlert>
    </div>

    <p v-if="loading" class="text-sm text-gray-500 dark:text-gray-400">Loading plugins...</p>

    <template v-else-if="!plugins.length">
      <UiEmptyState icon="strip" title="No plugins installed" description="Add a page section, header or footer plugin to extend this site.">
        <FwbButton v-if="actions.install" type="button" @click="openAddPanel">Add plugin</FwbButton>
      </UiEmptyState>
    </template>

    <template v-else>
      <PluginFilters
        :search="search"
        :type-filter="typeFilter"
        :status-filter="statusFilter"
        :has-pending-owner="hasPendingOwner"
        :has-active-filters="hasActiveFilters"
        :shown-count="filtered.length"
        :total-count="plugins.length"
        @update:search="search = $event"
        @update:type-filter="typeFilter = $event"
        @update:status-filter="statusFilter = $event"
        @clear="clearFilters"
      />

      <UiEmptyState
        v-if="!filtered.length"
        icon="search"
        title="No matching plugins"
        description="Try a different search term or clear your filters."
      >
        <FwbButton color="light" type="button" @click="clearFilters">Clear filters</FwbButton>
      </UiEmptyState>

      <PluginList
        v-else
        :plugins="filtered"
        :sort-key="sortKey"
        :sort-dir="sortDir"
        :filter-query="queryObject"
        @sort="toggleSort"
      />
    </template>

    <PluginAddPanel
      v-if="actions.install"
      :open="addOpen"
      :busy="busy"
      :catalogue="catalogue"
      :catalogue-loading="catalogueLoading"
      :catalogue-errors="catalogueErrors"
      :install-errors="installErrors"
      :form-errors="formErrors"
      :form-key="formKey"
      :can-manage-settings="canManageSettings"
      :admin-confirms-origins="adminConfirmsOrigins"
      :choice-saving="choiceSaving"
      :trust-hold="trustHold"
      :origin-hold="originHold"
      @close="addOpen = false"
      @install-repo="installFromRepo"
      @file-change="onFile"
      @upload-submit="addPlugin()"
      @choice-change="onChoice"
      @confirm-trust="confirmTrust"
      @confirm-origins="confirmOrigins"
    />

    <PluginModals
      v-if="actions.install"
      :mode="modalMode"
      :busy="busy"
      :proposals="proposals"
      :leftovers="leftovers"
      :card-errors="cardErrors"
      :confirm-phrase="confirmPhrase"
      @close="modalMode = null"
      @decide-proposal="(id, action) => run(id, action)"
      @set-phrase="setPhrase"
      @remove-leftover="(pluginId) => removeData(pluginId, pluginId)"
    />
  </div>
</template>
