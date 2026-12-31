<script setup lang="ts">
import { directiveLabel } from '../../../../shared/plugins/labels'
import type { PluginsCatalogueItem, PluginsInstallHold, PluginsIssue } from '../../../types/plugins'

const props = defineProps<{
  open: boolean
  busy: boolean
  catalogue: PluginsCatalogueItem[]
  catalogueLoading: boolean
  catalogueErrors: PluginsIssue[]
  installErrors: PluginsIssue[]
  formErrors: PluginsIssue[]
  formKey: number
  canManageSettings: boolean
  adminConfirmsOrigins: boolean
  choiceSaving: boolean
  trustHold: PluginsInstallHold | null
  originHold: PluginsInstallHold | null
}>()

const emit = defineEmits<{
  close: []
  installRepo: [item: PluginsCatalogueItem]
  fileChange: [which: 'archive' | 'signature', event: Event]
  uploadSubmit: []
  choiceChange: [event: Event]
  confirmTrust: []
  confirmOrigins: []
}>()

const tab = ref<'repo' | 'upload'>('repo')
const repoSearch = ref('')

const filteredCatalogue = computed(() => {
  const term = repoSearch.value.trim().toLowerCase()
  if (!term) return props.catalogue
  return props.catalogue.filter((item) => item.id.toLowerCase().includes(term) || item.version.toLowerCase().includes(term))
})

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.open) emit('close')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-50 flex justify-end bg-gray-950/50 backdrop-blur-[1px]" role="dialog" aria-modal="true" aria-labelledby="add-plugin-title" @click.self="emit('close')">
      <div class="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl dark:bg-gray-900">
        <header class="flex items-center justify-between border-b border-gray-200 px-6 py-4 dark:border-gray-800">
          <div>
            <h2 id="add-plugin-title" class="m-0 text-lg font-semibold text-gray-900 dark:text-white">Add plugin</h2>
            <p class="mt-0.5 mb-0 text-xs text-gray-600 dark:text-gray-400">Official and Self-installed are the only trust labels.</p>
          </div>
          <button type="button" class="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white" aria-label="Close" @click="emit('close')">
            <UiIcon name="close" :size="20" />
          </button>
        </header>

        <div class="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <UiSegmented
            v-model="tab"
            label="Plugin source"
            :options="[
              { value: 'repo', label: 'From Skewstone' },
              { value: 'upload', label: 'Upload file' },
            ]"
          />

          <section v-if="trustHold" class="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-950/50">
            <p class="m-0 text-sm text-amber-950 dark:text-amber-100">This plugin runs its own JavaScript on your public site. Only install it if you trust its author.</p>
            <ul v-if="trustHold.origins.length" class="m-0 list-none space-y-1 p-0 text-xs text-amber-900 dark:text-amber-200">
              <li v-for="origin in trustHold.origins" :key="`${origin.directive}-${origin.origin}`">{{ directiveLabel(origin.directive) }}: <span class="font-mono">{{ origin.origin }}</span></li>
            </ul>
            <FwbButton type="button" :disabled="busy" @click="emit('confirmTrust')">Install this plugin</FwbButton>
          </section>

          <section v-if="originHold" class="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-950/50">
            <p class="m-0 text-sm text-amber-950 dark:text-amber-100">This plugin asks to load these addresses. Allow them to turn it on.</p>
            <ul class="m-0 list-none space-y-1 p-0 font-mono text-xs text-amber-900 dark:text-amber-200">
              <li v-for="origin in originHold.origins" :key="`${origin.directive}-${origin.origin}`">{{ origin.origin }}</li>
            </ul>
            <FwbButton type="button" :disabled="busy" @click="emit('confirmOrigins')">Allow these addresses</FwbButton>
          </section>

          <section v-if="tab === 'repo'" class="space-y-4" data-testid="plugin-repo-section">
            <h3 class="m-0 text-sm font-semibold text-gray-900 dark:text-white">Add from the Skewstone repository</h3>
            <div v-if="catalogue.length > 3" class="relative">
              <UiIcon name="search" :size="15" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gray-400" />
              <input
                v-model="repoSearch"
                type="search"
                placeholder="Search official plugins"
                aria-label="Search official plugins"
                class="w-full rounded-lg border border-gray-300 bg-white py-1.5 pr-3 pl-9 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
              />
            </div>
            <p v-if="catalogueLoading" class="m-0 text-sm text-gray-500 dark:text-gray-400">Loading the repository...</p>
            <ul v-if="catalogueErrors.length" class="m-0 list-none space-y-1 p-0">
              <li v-for="issue in catalogueErrors" :key="`${issue.path}-${issue.message}`" class="text-sm text-red-700 dark:text-red-400">{{ issue.path }}: {{ issue.message }}</li>
            </ul>
            <ul v-if="installErrors.length" class="m-0 list-none space-y-1 p-0">
              <li v-for="issue in installErrors" :key="`${issue.path}-${issue.message}`" class="text-sm text-red-700 dark:text-red-400">{{ issue.path }}: {{ issue.message }}</li>
            </ul>
            <p v-if="!catalogueLoading && !catalogueErrors.length && !filteredCatalogue.length" class="m-0 text-sm text-gray-500 dark:text-gray-400">
              {{ catalogue.length ? 'No matching plugins in the repository.' : 'The repository has no plugins.' }}
            </p>
            <article v-for="item in filteredCatalogue" :key="`${item.id}@${item.version}`" class="rounded-lg border border-gray-200 p-4 dark:border-gray-700">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <h4 class="m-0 text-sm font-semibold text-gray-900 dark:text-white">{{ item.id }}</h4>
                  <p class="mt-0.5 mb-0 text-xs text-gray-600 dark:text-gray-400">version {{ item.version }}, Official</p>
                </div>
                <FwbButton type="button" size="sm" :disabled="busy || !item.compatible" @click="emit('installRepo', item)">Install</FwbButton>
              </div>
              <p class="mt-2 mb-0 text-xs text-gray-600 dark:text-gray-400">Core {{ item.core }}</p>
              <p class="mt-1 mb-0 break-all font-mono text-[11px] text-gray-500 dark:text-gray-400">Content hash {{ item.contentHash }}</p>
              <p v-if="!item.compatible" class="mt-2 mb-0 text-xs text-amber-800 dark:text-amber-300">This plugin needs a different Skewstone version.</p>
            </article>
          </section>

          <form v-else class="space-y-4" @submit.prevent="emit('uploadSubmit')">
            <div :key="formKey" class="space-y-4">
              <label class="block text-sm font-medium text-gray-800 dark:text-gray-200">
                Plugin archive (.tar.gz)
                <input class="mt-1.5 block w-full text-sm text-gray-700 dark:text-gray-300" type="file" accept=".tar.gz,.tgz,application/gzip" @change="emit('fileChange', 'archive', $event)" />
              </label>
              <label class="block text-sm font-medium text-gray-800 dark:text-gray-200">
                Signature file (optional)
                <input class="mt-1.5 block w-full text-sm text-gray-700 dark:text-gray-300" type="file" @change="emit('fileChange', 'signature', $event)" />
              </label>
            </div>
            <ul v-if="formErrors.length" class="m-0 list-none space-y-1 p-0">
              <li v-for="issue in formErrors" :key="`${issue.path}-${issue.message}`" class="text-sm text-red-700 dark:text-red-400">{{ issue.path }}: {{ issue.message }}</li>
            </ul>
            <FwbButton type="submit" :disabled="busy">{{ busy ? 'Working...' : 'Install' }}</FwbButton>
          </form>
        </div>

        <footer v-if="canManageSettings" class="border-t border-gray-200 bg-gray-50/70 px-6 py-4 dark:border-gray-800 dark:bg-gray-950/60">
          <label class="flex items-start gap-2.5 text-sm text-gray-800 dark:text-gray-200">
            <input type="checkbox" class="mt-0.5 rounded border-gray-300 dark:border-gray-600" :checked="adminConfirmsOrigins" :disabled="choiceSaving || busy" @change="emit('choiceChange', $event)" />
            <span>
              <span class="font-medium">Ask an admin to allow external addresses when installing</span>
              <span class="mt-0.5 block text-xs text-gray-600 dark:text-gray-400">Admins confirm external addresses at install. When off, a plugin that asks for an external address stays off until an owner confirms it.</span>
            </span>
          </label>
        </footer>
      </div>
    </div>
  </Teleport>
</template>
