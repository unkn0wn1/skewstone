<script setup lang="ts">
import { DOCUMENT_MB_CEILING, DOCUMENT_MB_DEFAULT, VIDEO_MB_CEILING, VIDEO_MB_DEFAULT } from '#shared/choices-media'
import SettingsNav from '../../components/settings/SettingsNav.vue'

definePageMeta({ layout: 'builder' })

const { status: demoStatus, load: loadDemo } = useDemoStatus()
const {
  loading,
  saving,
  error,
  saved,
  name,
  primaryDomain,
  titlePattern,
  timezone,
  maxVideoMb,
  maxDocumentMb,
  load,
  save,
} = useGeneralSettings(() => !!demoStatus.value?.demo)

onMounted(() => {
  void loadDemo()
  void load()
})
</script>

<template>
  <div class="sb-page">
    <SettingsNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">General</h1>
      </template>
    </SettingsNav>
    <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">The site name and domain appear in page titles, emails and the public site. A favicon is taken from Brand and Design when a logo is set.</p>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading settings…</p>
    <form v-else class="max-w-xl" @submit.prevent="save">
      <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
      <FwbAlert v-else-if="saved" type="success" class="mb-4">{{ saved }}</FwbAlert>
      <div class="mb-4">
        <FwbInput v-model="name" label="Site name" />
      </div>
      <div class="mb-4">
        <FwbInput v-model="primaryDomain" label="Primary domain" placeholder="Not set yet" disabled />
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">{{ demoStatus?.demo ? 'The public demo cannot change its hostname.' : "Set this site's address on the Domains screen." }}</p>
      </div>
      <div class="mb-4">
        <FwbInput v-model="titlePattern" label="Page title pattern" />
        <FwbInput v-model="timezone" label="Site time zone" placeholder="UTC" />
        <p class="mb-4 text-sm text-gray-500 dark:text-gray-400">An IANA name, such as Europe/London. Scheduled publish uses it. The default is UTC.</p>
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">Use {page} for the page title and {site} for the site name. For example, {page} | {site}.</p>
      </div>
      <div class="mb-4">
        <FwbInput v-model="maxVideoMb" label="Largest video upload (MB)" type="number" />
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">Default {{ VIDEO_MB_DEFAULT }}. The most you can set is {{ VIDEO_MB_CEILING }}.</p>
      </div>
      <div class="mb-6">
        <FwbInput v-model="maxDocumentMb" label="Largest document or font upload (MB)" type="number" />
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">PDF, Word, Excel, PowerPoint, OpenDocument, csv, txt and WOFF2. Default {{ DOCUMENT_MB_DEFAULT }}. The most you can set is {{ DOCUMENT_MB_CEILING }}. The library and an agent use this limit. The builder also stops any upload over {{ VIDEO_MB_CEILING }} MB.</p>
      </div>
      <FwbButton type="submit" :disabled="saving">{{ saving ? 'Saving…' : 'Save' }}</FwbButton>
    </form>
  </div>
</template>
