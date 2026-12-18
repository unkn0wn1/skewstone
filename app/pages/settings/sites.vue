<script setup lang="ts">
// Create a site (multisite, platform operators only). The API is POST /api/v1/sites, the create_site operation.
import SettingsNav from '../../components/settings/SettingsNav.vue'
import NewSiteForm from '../../components/sites/NewSiteForm.vue'
import { siteHomePath } from '../../utils/site-switcher'

definePageMeta({ layout: 'builder' })
const { sites, load } = useSession()
const capabilities = useCapabilities()
</script>

<template>
  <div class="sb-page">
    <SettingsNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Sites</h1>
      </template>
    </SettingsNav>
    <p v-if="!capabilities.can('site.create')" class="text-gray-600 dark:text-gray-400">Only a platform operator can create sites.</p>
    <template v-else>
      <h2 class="m-0 mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">New site</h2>
      <p class="mb-4 max-w-2xl text-gray-600 dark:text-gray-400">A new site gets its own pages, media, people and address. You become its first admin and can invite others from its Users screen. Pick a kit, or start empty.</p>
      <NewSiteForm @created="load()" />
      <h2 class="m-0 mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">Your sites</h2>
      <ul class="m-0 list-none space-y-1 p-0 text-sm">
        <li v-for="s in sites" :key="s.id"><a :href="siteHomePath(sites.length, s)">{{ s.name }}</a> <code class="text-xs text-gray-500">{{ s.slug }}</code></li>
        <li v-if="!sites.length" class="text-gray-500">No sites yet.</li>
      </ul>
    </template>
  </div>
</template>
