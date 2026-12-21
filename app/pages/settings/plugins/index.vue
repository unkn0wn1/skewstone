<script setup lang="ts">
import type { PluginsRow, PluginsSetting } from '../../../composables/usePlugins'
import { testPluginEndpoint } from '../../../composables/plugin-endpoint-test'
import SettingsNav from '../../../components/settings/SettingsNav.vue'

definePageMeta({ layout: 'builder' })

const DIRECTIVES: Record<string, string> = {
  img: 'Images',
  frame: 'Frames',
  script: 'Scripts',
  connect: 'Connections',
  font: 'Fonts',
  head: 'Head',
}

const session = useSession()
const endpointNotes = reactive<Record<string, string>>({})
const capabilities = useCapabilities()
// Designer and up: settings and CSS. Admin: install, approve, turn on or off, uninstall, remove data.
const actions = computed(() => ({ configure: capabilities.can('plugin.configure'), install: capabilities.can('plugin.install') }))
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
  drafts,
  cssDrafts,
  confirmPhrase,
  archiveFile,
  signatureFile,
  formKey,
  adminConfirmsOrigins,
  choiceSaving,
  trustHold,
  originHold,
  endpointHold,
  load,
  loadCatalogue,
  loadChoices,
  installFromRepo,
  onChoice,
  addPlugin,
  run,
  textValue,
  checked,
  saveSettings,
  saveCss,
  removeData,
  confirmTrust,
  confirmOrigins,
} = usePlugins()

function statusLabel(status: PluginsRow['status']): string {
  if (status === 'enabled') return 'On'
  if (status === 'disabled') return 'Off'
  return 'Waiting for an owner'
}

function directiveLabel(directive: string): string {
  return DIRECTIVES[directive] ?? directive
}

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

function onInstallSubmit() {
  return addPlugin()
}

function setText(id: string, key: string, value: unknown) {
  const draft = drafts[id]
  if (!draft) return
  draft[key] = typeof value === 'string' ? value : String(value ?? '')
}

function onCheck(id: string, key: string, event: Event) {
  const target = event.target
  const draft = drafts[id]
  if (!(target instanceof HTMLInputElement) || !draft) return
  draft[key] = target.checked
}

function setPhrase(id: string, value: unknown) {
  confirmPhrase[id] = typeof value === 'string' ? value : ''
}

function setCss(id: string, value: unknown) {
  cssDrafts[id] = typeof value === 'string' ? value : ''
}

async function onTest(plugin: PluginsRow, field: PluginsSetting) {
  const key = `${plugin.id}:${field.key}`
  const endpoint = plugin.endpoints?.find((item) => item.name === field.endpoint)
  endpointNotes[key] = await testPluginEndpoint({
    address: textValue(plugin.id, field.key),
    endpoint,
    primaryDomain: session.site.value?.primaryDomain ?? null,
  })
}

watch(canManageSettings, (allowed) => {
  if (allowed) void loadChoices()
}, { immediate: true })

onMounted(() => {
  void load()
  if (actions.value.install) void loadCatalogue()
})

watch(plugins, () => {
  if (!import.meta.client) return
  const id = window.location.hash.replace(/^#/, '')
  if (!id.startsWith('plugin-')) return
  nextTick(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }))
})
</script>

<template>
  <div class="sb-page">
    <SettingsNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Plugins</h1>
      </template>
    </SettingsNav>
    <p v-if="actions.install" class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">Install a declarative plugin from a .tar.gz file. Official and Self-installed are the only trust labels. When admins confirm external addresses at install, the person installing can allow those addresses in that install. When that is off, a plugin that asks for an external address stays off until an owner confirms it.</p>
    <p v-else class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">Set the options and CSS of the plugins on this site. Changes go live on every page that uses the plugin. An admin installs, turns on and removes plugins.</p>
    <FwbAlert v-if="loadError" type="danger" class="mb-4">{{ loadError }}</FwbAlert>
    <FwbAlert v-else-if="notice" type="success" class="mb-4">{{ notice }}</FwbAlert>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading plugins...</p>
    <div v-else class="space-y-8">
      <section v-if="canManageSettings" class="max-w-xl">
        <label class="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
          <input type="checkbox" class="mt-1 rounded border-gray-300 dark:border-gray-600" :checked="adminConfirmsOrigins" :disabled="choiceSaving || busy" @change="onChoice" />
          <span>
            Admins confirm external addresses at install.
            <span class="mt-1 block text-gray-600 dark:text-gray-400">When this is on, the person installing can allow the addresses in that install. When it is off, an operator still has to approve them.</span>
          </span>
        </label>
      </section>

      <section v-if="trustHold" class="max-w-xl space-y-3 rounded-lg border border-gray-200 p-4 dark:border-gray-700">
        <p class="m-0 text-sm text-gray-800 dark:text-gray-200">This plugin runs its own JavaScript on your public site. Only install it if you trust its author.</p>
        <ul v-if="trustHold.origins.length" class="m-0 list-none space-y-1 p-0 text-sm text-gray-700 dark:text-gray-300">
          <li v-for="origin in trustHold.origins" :key="`${origin.directive}-${origin.origin}`">{{ directiveLabel(origin.directive) }}: {{ origin.origin }}</li>
        </ul>
        <FwbButton type="button" :disabled="busy" @click="confirmTrust">Install this plugin</FwbButton>
      </section>

      <section v-if="originHold" class="max-w-xl space-y-3 rounded-lg border border-gray-200 p-4 dark:border-gray-700">
        <p class="m-0 text-sm text-gray-800 dark:text-gray-200">This plugin asks to load these addresses. Allow them to turn it on.</p>
        <ul class="m-0 list-none space-y-1 p-0 text-sm text-gray-700 dark:text-gray-300">
          <li v-for="origin in originHold.origins" :key="`${origin.directive}-${origin.origin}`">{{ origin.origin }}</li>
        </ul>
        <FwbButton type="button" :disabled="busy" @click="confirmOrigins">Allow these addresses</FwbButton>
      </section>

      <section v-if="actions.install" class="max-w-xl space-y-4">
        <h2 class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">Add from the Skewstone repository</h2>
        <p v-if="catalogueLoading" class="m-0 text-sm text-gray-500 dark:text-gray-400">Loading the repository...</p>
        <ul v-if="catalogueErrors.length" class="m-0 list-none space-y-1 p-0">
          <li v-for="issue in catalogueErrors" :key="`${issue.path}-${issue.message}`" class="text-sm text-red-700 dark:text-red-400">{{ issue.path }}: {{ issue.message }}</li>
        </ul>
        <ul v-if="installErrors.length" class="m-0 list-none space-y-1 p-0">
          <li v-for="issue in installErrors" :key="`${issue.path}-${issue.message}`" class="text-sm text-red-700 dark:text-red-400">{{ issue.path }}: {{ issue.message }}</li>
        </ul>
        <p v-if="!catalogueLoading && !catalogueErrors.length && !catalogue.length" class="m-0 text-sm text-gray-500 dark:text-gray-400">The repository has no plugins.</p>
        <article v-for="item in catalogue" :key="`${item.id}@${item.version}`" class="rounded-lg border border-gray-200 p-4 dark:border-gray-700">
          <h3 class="m-0 text-base font-semibold text-gray-900 dark:text-gray-100">{{ item.id }}</h3>
          <p class="mt-1 mb-0 text-sm text-gray-600 dark:text-gray-400">version {{ item.version }}, Official</p>
          <p class="mt-2 mb-0 text-sm text-gray-700 dark:text-gray-300">Core {{ item.core }}</p>
          <p class="mt-2 mb-0 break-all text-sm text-gray-700 dark:text-gray-300">Content hash {{ item.contentHash }}</p>
          <p v-if="!item.compatible" class="mt-2 mb-0 text-sm text-gray-700 dark:text-gray-300">This plugin needs a different Skewstone version.</p>
          <div class="mt-4">
            <FwbButton type="button" :disabled="busy || !item.compatible" @click="installFromRepo(item)">Install</FwbButton>
          </div>
        </article>
      </section>

      <form v-if="actions.install" class="max-w-xl space-y-3" @submit.prevent="onInstallSubmit">
        <h2 class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">Add a plugin</h2>
        <div :key="formKey" class="space-y-3">
          <label class="block text-sm text-gray-800 dark:text-gray-200">
            Plugin archive (.tar.gz)
            <input class="mt-1 block w-full text-sm" type="file" accept=".tar.gz,.tgz,application/gzip" @change="onFile('archive', $event)" />
          </label>
          <label class="block text-sm text-gray-800 dark:text-gray-200">
            Signature file, optional
            <input class="mt-1 block w-full text-sm" type="file" @change="onFile('signature', $event)" />
          </label>
        </div>
        <ul v-if="formErrors.length" class="m-0 list-none space-y-1 p-0">
          <li v-for="issue in formErrors" :key="`${issue.path}-${issue.message}`" class="text-sm text-red-700 dark:text-red-400">{{ issue.path }}: {{ issue.message }}</li>
        </ul>
        <FwbButton type="submit" :disabled="busy">{{ busy ? 'Working...' : 'Install' }}</FwbButton>
      </form>

      <section v-if="actions.install && proposals.length" class="space-y-4">
        <h2 class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">Proposals</h2>
        <article v-for="proposal in proposals" :key="proposal.id" class="rounded-lg border border-gray-200 p-4 dark:border-gray-700">
          <h3 class="m-0 text-base font-semibold text-gray-900 dark:text-gray-100">{{ proposal.agentLabel }}</h3>
          <p class="mt-1 mb-0 text-sm text-gray-600 dark:text-gray-400">{{ proposal.pluginId }}, version {{ proposal.version }}, {{ proposal.trust }}</p>
          <p class="mt-2 mb-0 text-sm text-gray-700 dark:text-gray-300">{{ proposal.reason }}</p>
          <ul v-if="cardErrors[proposal.id]?.length" class="mt-3 mb-0 list-none space-y-1 p-0">
            <li v-for="issue in cardErrors[proposal.id]" :key="`${issue.path}-${issue.message}`" class="text-sm text-red-700 dark:text-red-400">{{ issue.path }}: {{ issue.message }}</li>
          </ul>
          <div class="mt-4 flex flex-wrap gap-2">
            <FwbButton type="button" :disabled="busy" @click="run(proposal.id, 'approve')">Approve</FwbButton>
            <FwbButton color="light" type="button" :disabled="busy" @click="run(proposal.id, 'reject')">Reject</FwbButton>
          </div>
        </article>
      </section>

      <section class="space-y-4">
        <h2 class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">Installed</h2>
        <p v-if="!plugins.length" class="m-0 text-sm text-gray-500 dark:text-gray-400">No plugins are installed.</p>
        <article v-for="plugin in plugins" :id="`plugin-${plugin.pluginId}`" :key="plugin.id" :data-testid="`plugin-card-${plugin.pluginId}`" class="scroll-mt-6 rounded-lg border border-gray-200 p-4 dark:border-gray-700">
          <h3 class="m-0 text-base font-semibold text-gray-900 dark:text-gray-100">{{ plugin.name }}</h3>
          <p class="mt-1 mb-0 text-sm text-gray-600 dark:text-gray-400">{{ plugin.pluginId }}, version {{ plugin.version }}, {{ plugin.trust }}</p>
          <p class="mt-2 mb-0 text-sm text-gray-700 dark:text-gray-300">Permissions: {{ plugin.permissions.join(', ') }}</p>
          <ul v-if="plugin.origins.length" class="mt-2 mb-0 list-none space-y-1 p-0 text-sm text-gray-700 dark:text-gray-300">
            <li v-for="origin in plugin.origins" :key="`${origin.directive}-${origin.origin}`">{{ directiveLabel(origin.directive) }} ({{ origin.directive }}): {{ origin.origin }}</li>
          </ul>
          <p v-else class="mt-2 mb-0 text-sm text-gray-700 dark:text-gray-300">No external origins</p>
          <p v-if="plugin.scripts.length" class="mt-2 mb-0 text-sm text-gray-700 dark:text-gray-300">This plugin runs its own JavaScript on your public site.</p>
          <p class="mt-2 mb-0 text-sm text-gray-700 dark:text-gray-300">Status: {{ statusLabel(plugin.status) }}</p>
          <p v-if="plugin.status === 'pending_owner'" class="mt-2 mb-0 text-sm text-gray-700 dark:text-gray-300">An owner has to approve this plugin before it can load those addresses.</p>
          <ul v-if="cardErrors[plugin.id]?.length" class="mt-3 mb-0 list-none space-y-1 p-0">
            <li v-for="issue in cardErrors[plugin.id]" :key="`${issue.path}-${issue.message}`" class="text-sm text-red-700 dark:text-red-400">{{ issue.path }}: {{ issue.message }}</li>
          </ul>
          <div v-if="actions.install" class="mt-4 flex flex-wrap gap-2">
            <FwbButton v-if="plugin.status === 'pending_owner' && capabilities.can('plugin.approve')" type="button" :disabled="busy" @click="run(plugin.id, 'approve')">Confirm</FwbButton>
            <FwbButton v-if="plugin.status !== 'disabled'" color="light" type="button" :disabled="busy" @click="run(plugin.id, 'disable')">Disable</FwbButton>
            <FwbButton v-if="plugin.status === 'disabled'" type="button" :disabled="busy" @click="run(plugin.id, 'enable')">Enable</FwbButton>
          </div>

          <section v-if="plugin.endpoints?.length" class="mt-4 space-y-2">
            <h4 class="m-0 text-sm font-semibold text-gray-900 dark:text-gray-100">Backend</h4>
            <article v-for="endpoint in plugin.endpoints" :key="endpoint.name" class="text-sm text-gray-700 dark:text-gray-300">
              <p class="m-0">{{ endpoint.method }} {{ endpoint.name }}</p>
              <p v-if="endpoint.params.length" class="m-0">Query: {{ endpoint.params.map((param) => param.name).join(', ') }}</p>
              <pre class="m-0 overflow-x-auto">{{ JSON.stringify(endpoint.example) }}</pre>
            </article>
          </section>

          <form v-if="plugin.settings.length" class="mt-4 space-y-3" @submit.prevent="saveSettings(plugin)">
            <h4 class="m-0 text-sm font-semibold text-gray-900 dark:text-gray-100">Settings</h4>
            <template v-for="field in plugin.settings" :key="field.key">
              <FwbSelect
                v-if="field.type === 'enum'"
                :model-value="textValue(plugin.id, field.key)"
                :label="field.key"
                :options="(field.options ?? []).map((option) => ({ name: option, value: option }))"
                @update:model-value="setText(plugin.id, field.key, $event)"
              />
              <label v-else-if="field.type === 'boolean'" class="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                <input :checked="checked(plugin.id, field.key)" type="checkbox" class="rounded border-gray-300 dark:border-gray-600" @change="onCheck(plugin.id, field.key, $event)" />
                {{ field.key }}
              </label>
              <div v-else class="space-y-2">
                <FwbInput
                  :model-value="textValue(plugin.id, field.key)"
                  :type="field.type === 'number' ? 'number' : 'text'"
                  :label="field.type === 'endpoint' ? `${field.key} (https or a path on this site)` : field.key"
                  @update:model-value="setText(plugin.id, field.key, $event)"
                />
                <div v-if="field.type === 'endpoint'" class="flex flex-wrap items-center gap-2">
                  <FwbButton type="button" color="light" :disabled="busy" @click="onTest(plugin, field)">Test connection</FwbButton>
                  <p v-if="endpointNotes[`${plugin.id}:${field.key}`]" class="m-0 text-sm text-gray-700 dark:text-gray-300">{{ endpointNotes[`${plugin.id}:${field.key}`] }}</p>
                </div>
              </div>
            </template>
            <p v-if="endpointHold?.pluginId === plugin.id" class="m-0 text-sm text-gray-700 dark:text-gray-300">This save would let the published page call {{ endpointHold.origins.join(', ') }}.</p>
            <div class="flex flex-wrap gap-2">
              <FwbButton type="submit" :disabled="busy">Save</FwbButton>
              <FwbButton v-if="endpointHold?.pluginId === plugin.id" type="button" :disabled="busy" @click="saveSettings(plugin, true)">Allow this address</FwbButton>
            </div>
          </form>

          <form v-if="plugin.blockTypes.length" class="mt-4 space-y-3" @submit.prevent="saveCss(plugin)">
            <h4 class="m-0 text-sm font-semibold text-gray-900 dark:text-gray-100">CSS</h4>
            <p class="m-0 text-sm text-gray-600 dark:text-gray-400">Applies to this plugin's sections on every page, after the plugin's own CSS. Leave it empty to use only the plugin's own.</p>
            <label class="block text-sm text-gray-800 dark:text-gray-200">
              CSS for {{ plugin.name }}
              <textarea
                :value="cssDrafts[plugin.id] ?? ''"
                data-testid="plugin-css"
                rows="6"
                spellcheck="false"
                class="mt-1 block w-full rounded-lg border border-gray-300 p-2 font-mono text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                @input="setCss(plugin.id, ($event.target as HTMLTextAreaElement).value)"
              />
            </label>
            <FwbButton type="submit" data-testid="plugin-css-save" :disabled="busy">Save CSS</FwbButton>
          </form>

          <div v-if="actions.install" class="mt-4 space-y-3 border-t border-gray-200 pt-4 dark:border-gray-700">
            <p class="m-0 text-sm text-gray-600 dark:text-gray-400">Uninstall removes the plugin files. Sections that use it stay on the page until you remove them.</p>
            <FwbButton color="light" type="button" :disabled="busy" @click="run(plugin.id, 'uninstall')">Uninstall</FwbButton>
            <p class="m-0 text-sm text-gray-600 dark:text-gray-400">This is not undone from this screen. The activity log keeps a copy of these settings. To put the database back, use <NuxtLink to="/global/backups" class="text-blue-700 underline dark:text-blue-300">Backups</NuxtLink>.</p>
            <FwbInput :model-value="confirmPhrase[plugin.pluginId] ?? ''" label="Type remove plugin data to confirm" @update:model-value="setPhrase(plugin.pluginId, $event)" />
            <FwbButton color="light" type="button" :disabled="busy || confirmPhrase[plugin.pluginId] !== 'remove plugin data'" @click="removeData(plugin.pluginId, plugin.id)">Remove plugin data</FwbButton>
          </div>
        </article>
      </section>

      <section v-if="actions.install && leftovers.length" class="space-y-4">
        <h2 class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">Saved settings left behind</h2>
        <article v-for="item in leftovers" :key="item.pluginId" class="rounded-lg border border-gray-200 p-4 dark:border-gray-700">
          <h3 class="m-0 text-base font-semibold text-gray-900 dark:text-gray-100">{{ item.pluginId }}</h3>
          <p class="mt-2 mb-0 text-sm text-gray-600 dark:text-gray-400">This is not undone from this screen. The activity log keeps a copy of these settings. To put the database back, use <NuxtLink to="/global/backups" class="text-blue-700 underline dark:text-blue-300">Backups</NuxtLink>.</p>
          <ul v-if="cardErrors[item.pluginId]?.length" class="mt-3 mb-0 list-none space-y-1 p-0">
            <li v-for="issue in cardErrors[item.pluginId]" :key="`${issue.path}-${issue.message}`" class="text-sm text-red-700 dark:text-red-400">{{ issue.path }}: {{ issue.message }}</li>
          </ul>
          <div class="mt-3 space-y-3">
            <FwbInput :model-value="confirmPhrase[item.pluginId] ?? ''" label="Type remove plugin data to confirm" @update:model-value="setPhrase(item.pluginId, $event)" />
            <FwbButton color="light" type="button" :disabled="busy || confirmPhrase[item.pluginId] !== 'remove plugin data'" @click="removeData(item.pluginId, item.pluginId)">Remove plugin data</FwbButton>
          </div>
        </article>
      </section>
    </div>
  </div>
</template>
