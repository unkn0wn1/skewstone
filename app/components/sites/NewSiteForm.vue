<script setup lang="ts">
// New site. The same create_site operation as Settings, Sites.
// Kit cards are read from SITE_KITS. list_site_kits is a separate change and is not used here.
import { SITE_KITS } from '#shared/kits'
import { api, ApiError } from '../../utils/api'
import { suggestSlug } from '../../utils/site-slug'
import KitPicker from './KitPicker.vue'

const emit = defineEmits<{ created: [] }>()

const name = ref('')
const slug = ref('')
const slugTouched = ref(false)
const kit = ref('')
const includePages = ref(true)
const busy = ref(false)
interface CreatedSite {
  siteId: string
  slug: string
  drafts?: { path: string; title: string; checks: { message: string }[] }[]
}

const error = ref('')
const created = ref<CreatedSite | null>(null)

watch(name, (n) => { if (!slugTouched.value) slug.value = suggestSlug(n) })
watch(kit, (key, prev) => {
  const label = key ? SITE_KITS[key as keyof typeof SITE_KITS]?.label ?? '' : ''
  const previous = prev ? SITE_KITS[prev as keyof typeof SITE_KITS]?.label ?? '' : ''
  if (!name.value || name.value === previous) name.value = label
})

async function create() {
  busy.value = true
  error.value = ''
  try {
    created.value = await api<CreatedSite>('/sites', {
      method: 'POST',
      body: {
        name: name.value,
        slug: slug.value || undefined,
        ...(kit.value ? { kit: kit.value, content: includePages.value } : {}),
      },
    })
    name.value = ''
    slug.value = ''
    slugTouched.value = false
    kit.value = ''
    includePages.value = true
    emit('created')
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Could not create the site.'
  } finally {
    busy.value = false
  }
}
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
