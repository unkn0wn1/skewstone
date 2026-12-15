<script setup lang="ts">
import type { SoulView } from '../../composables/useAiPersonality'
import { SOUL_RAW_MAX } from '#shared/soul'
import SettingsNav from '../../components/settings/SettingsNav.vue'
import SoulProposals from '../../components/settings/SoulProposals.vue'

definePageMeta({ layout: 'builder' })

const fullscreen = ref(false)
const box = ref<HTMLTextAreaElement | null>(null)
const proposals = ref<{ load: () => Promise<void> } | null>(null)
const {
  loading,
  saving,
  error,
  saved,
  text,
  savedText,
  defaultText,
  counterText,
  apply: applyView,
  load: loadView,
  save: saveView,
} = useAiPersonality()

function grow() {
  const el = box.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

function apply(view: SoulView) {
  applyView(view)
  void nextTick(grow)
}

async function load() {
  await loadView()
  void nextTick(grow)
}

const save = () => saveView(() => proposals.value?.load())

function reset() {
  text.value = defaultText.value
  saved.value = ''
  error.value = ''
  void nextTick(grow)
}

onMounted(load)
watch(text, () => void nextTick(grow))
</script>

<template>
  <div class="sb-page">
    <SettingsNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">AI personality</h1>
      </template>
    </SettingsNav>
    <p class="mb-6 max-w-3xl text-gray-600 dark:text-gray-400">
      This is how the built-in assistant talks to you. Comments in the text are notes for people. The assistant does not see them. It does not change who can publish, and outside agents do not read it. How published words should sound is Site voice.
    </p>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading personality…</p>
    <template v-else>
      <SoulProposals ref="proposals" :draft="text" :saved="savedText" @applied="apply" />
      <form class="max-w-3xl" @submit.prevent="save">
        <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
        <FwbAlert v-else-if="saved" type="success" class="mb-4">{{ saved }}</FwbAlert>
        <label for="ai-personality" class="mb-1 block text-sm font-medium text-gray-900 dark:text-gray-100">Personality</label>
        <textarea
          id="ai-personality"
          ref="box"
          v-model="text"
          class="block w-full min-h-[70vh] resize-none overflow-hidden rounded-lg border border-gray-300 bg-white p-3 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          @input="grow"
        />
        <p class="mt-2 mb-4 text-sm text-gray-600 dark:text-gray-400">{{ counterText }}</p>
        <div class="flex flex-wrap gap-2">
          <FwbButton type="submit" :disabled="saving">{{ saving ? 'Saving…' : 'Save' }}</FwbButton>
          <FwbButton type="button" color="light" :disabled="saving" @click="reset">Reset to default</FwbButton>
          <FwbButton type="button" color="light" :disabled="saving" @click="fullscreen = true">Full screen</FwbButton>
        </div>
      </form>
    </template>
    <FullscreenEditor
      v-model="text"
      v-model:open="fullscreen"
      title="AI personality"
      language="markdown"
      :max-length="SOUL_RAW_MAX"
      :counter-text="counterText"
    />
  </div>
</template>
