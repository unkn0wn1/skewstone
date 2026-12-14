<script setup lang="ts">
// Setup wizard, step 1. On a single-site install this is the first step. It calls create_site, the same operation as Settings, Sites.
import NewSiteForm from '../components/sites/NewSiteForm.vue'

definePageMeta({ layout: 'builder' })
const { user, load } = useSession()
</script>

<template>
  <div class="sb-page">
    <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Setup</h1>
    <p class="mt-2 mb-6 max-w-2xl text-gray-600 dark:text-gray-400">Step 1 of 5. Start from a kit, or an empty site. On a single-site install this is the first step. It uses the same create site operation as Settings, Sites.</p>
    <p v-if="!user?.isOperator" class="text-gray-600 dark:text-gray-400">Only a platform operator can create sites.</p>
    <NewSiteForm v-else @created="load()" />
  </div>
</template>
