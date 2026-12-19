<script setup lang="ts">
import GlobalNav from '../../components/global/GlobalNav.vue'
import NewSiteForm from '../../components/sites/NewSiteForm.vue'
import { timeAgo } from '../../utils/format'

definePageMeta({ layout: 'builder' })
const { load: reloadSession } = useSession()
const capabilities = useCapabilities()
const { loading, busy, error, sites, load, setStatus } = useGlobalSites()

async function created() {
  await reloadSession()
  await load()
}

onMounted(() => {
  if (capabilities.can('site.create')) void load()
})
</script>

<template>
  <div class="sb-page">
    <GlobalNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Sites</h1>
      </template>
    </GlobalNav>
    <p v-if="!capabilities.can('site.create')" class="text-gray-600 dark:text-gray-400">Only an operator can do that.</p>
    <template v-else>
      <h2 class="m-0 mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">New site</h2>
      <p class="mb-4 max-w-2xl text-gray-600 dark:text-gray-400">A new site gets its own pages, media, people and address. You become its first admin and can invite others from its Users screen. Pick a kit, or start empty.</p>
      <NewSiteForm @created="created()" />
      <h2 class="m-0 mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">Every site</h2>
      <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
      <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading…</p>
      <ul v-else class="m-0 list-none space-y-3 p-0 text-sm">
        <li v-for="s in sites" :key="s.id" class="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
          <p class="m-0 font-medium text-gray-900 dark:text-gray-100">{{ s.name }} <code class="text-xs font-normal text-gray-500">{{ s.slug }}</code></p>
          <p class="mt-1 mb-0 text-gray-600 dark:text-gray-400">{{ s.status }} · {{ s.primaryHost ?? 'No primary host' }} · {{ s.lastPublishedAt ? `Last publish ${timeAgo(s.lastPublishedAt)}` : 'Never published' }}</p>
          <div class="mt-2 flex flex-wrap gap-2">
            <a v-if="s.status === 'active'" :href="`/s/${s.slug}/pages`" class="text-sm text-blue-700 underline dark:text-blue-300">Open</a>
            <FwbButton v-if="s.status === 'active'" size="sm" color="alternative" :disabled="busy" @click="setStatus(s, 'archived')">Archive</FwbButton>
            <FwbButton v-if="s.status === 'archived'" size="sm" :disabled="busy" @click="setStatus(s, 'active')">Restore</FwbButton>
          </div>
        </li>
        <li v-if="!sites.length" class="text-gray-500">No sites yet.</li>
      </ul>
    </template>
  </div>
</template>
