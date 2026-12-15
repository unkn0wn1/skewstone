<script setup lang="ts">
// New site. The same create_site operation as Settings, Sites.
// Kit cards are read from SITE_KITS. list_site_kits is a separate change and is not used here.
import KitPicker from './KitPicker.vue'

const emit = defineEmits<{ created: [] }>()
const { name, slug, slugTouched, kit, includePages, busy, error, created, create } = useNewSite(() => emit('created'))
</script>

<template>
  <form class="mb-6 grid max-w-3xl gap-4" data-testid="create-site" @submit.prevent="create">
    <KitPicker v-model="kit" />
    <label v-if="kit" class="flex items-start gap-2 text-sm text-gray-900 dark:text-gray-100">
      <input v-model="includePages" type="checkbox" class="mt-0.5 size-4" data-testid="kit-content">
      <span>
        <span class="font-medium">Include the starter pages</span>
        <span class="mt-0.5 block font-normal text-gray-600 dark:text-gray-400">Leave this off to take only the look: colours, header, footer and section defaults. Menus that would point at pages are left out.</span>
      </span>
    </label>
    <label class="grid max-w-xl gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">Site name
      <input v-model="name" required maxlength="120" class="rounded-lg border border-gray-300 bg-white px-3 py-2 font-normal dark:border-gray-600 dark:bg-gray-800" placeholder="Harbour Food Bank">
    </label>
    <label class="grid max-w-xl gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">Address name
      <input v-model="slug" maxlength="48" pattern="[a-z0-9][a-z0-9-]*" class="rounded-lg border border-gray-300 bg-white px-3 py-2 font-mono font-normal dark:border-gray-600 dark:bg-gray-800" placeholder="harbour" @input="slugTouched = true">
      <span class="font-normal text-gray-500 dark:text-gray-400">Lower-case letters, digits and hyphens. Used in the builder (/s/{{ slug || 'name' }}) and the site's built-in address.</span>
    </label>
    <p v-if="error" class="m-0 text-sm text-red-700 dark:text-red-400" data-testid="create-site-error">{{ error }}</p>
    <div><FwbButton type="submit" :disabled="busy || !name.trim()">{{ busy ? 'Creating…' : 'Create site' }}</FwbButton></div>
    <div v-if="created" class="max-w-xl rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm dark:border-emerald-700 dark:bg-emerald-950" data-testid="site-created">
      <p class="m-0">Site created. <a :href="`/s/${created.slug}/pages`">Open it in the builder</a>.</p>
      <div v-if="created.drafts?.length" class="mt-2" data-testid="site-created-drafts">
        <p class="m-0">These pages are drafts. A check stopped them being published. Open each one, fix the check, and publish.</p>
        <ul class="mt-1 list-disc pl-5">
          <li v-for="page in created.drafts" :key="page.path">{{ page.title }} ({{ page.path }}): {{ page.checks.map((check) => check.message).join(' ') }}</li>
        </ul>
      </div>
    </div>
  </form>
</template>
