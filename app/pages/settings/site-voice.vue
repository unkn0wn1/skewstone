<script setup lang="ts">
import { api, ApiError } from '../../utils/api'
import { SITE_VOICE_MAX_CHARS, SITE_VOICE_UNSET } from '#shared/site-voice'
import SettingsNav from '../../components/settings/SettingsNav.vue'

definePageMeta({ layout: 'builder' })

interface SiteVoiceView {
  text: string
  limit: number
  length: number
  isUnset: boolean
}

const loading = ref(true)
const saving = ref(false)
const error = ref('')
const saved = ref('')
const text = ref('')
const limit = ref(SITE_VOICE_MAX_CHARS)

const counterText = computed(() => `${text.value.trim().length.toLocaleString('en-GB')} of ${limit.value.toLocaleString('en-GB')} characters`)

async function load() {
  loading.value = true
  error.value = ''
  try {
    const view = await api<SiteVoiceView>('/settings/site-voice')
    text.value = view.text
    limit.value = view.limit
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Could not load site voice.'
  } finally {
    loading.value = false
  }
}

async function save() {
  saving.value = true
  error.value = ''
  saved.value = ''
  try {
    const view = await api<SiteVoiceView>('/settings/site-voice', { method: 'PUT', body: { text: text.value } })
    text.value = view.text
    limit.value = view.limit
    saved.value = view.isUnset ? 'Cleared. Agents use the short unset sentence until you write a house style.' : 'Saved.'
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Could not save site voice.'
  } finally {
    saving.value = false
  }
}

function clear() {
  text.value = ''
  saved.value = ''
  error.value = ''
}

onMounted(load)
</script>

<template>
  <div class="sb-page">
    <SettingsNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Site voice</h1>
      </template>
    </SettingsNav>
    <p class="mb-6 max-w-3xl text-gray-600 dark:text-gray-400">
      How published words should sound: spelling, plain English, and words to use or avoid. Every agent reads this when it writes the site. It does not change how the built-in assistant talks to you. That is AI personality, and it was not copied here.
    </p>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading site voice…</p>
    <form v-else class="max-w-3xl" @submit.prevent="save">
      <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
      <FwbAlert v-else-if="saved" type="success" class="mb-4">{{ saved }}</FwbAlert>
      <label for="site-voice" class="mb-1 block text-sm font-medium text-gray-900 dark:text-gray-100">House style</label>
      <textarea
        id="site-voice"
        v-model="text"
        rows="8"
        class="block w-full rounded-lg border border-gray-300 bg-white p-3 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
        :maxlength="limit"
      />
      <p class="mt-2 mb-2 text-sm text-gray-600 dark:text-gray-400">{{ counterText }}</p>
      <p v-if="!text.trim()" class="mb-4 text-sm text-gray-600 dark:text-gray-400">Until you save a house style, agents are told: {{ SITE_VOICE_UNSET }}</p>
      <div class="flex flex-wrap gap-2">
        <FwbButton type="submit" :disabled="saving">{{ saving ? 'Saving…' : 'Save' }}</FwbButton>
        <FwbButton type="button" color="light" :disabled="saving" @click="clear">Clear</FwbButton>
      </div>
    </form>
  </div>
</template>
