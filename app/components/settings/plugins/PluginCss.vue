<script setup lang="ts">
const props = defineProps<{
  pluginName: string
  css: string
  savedCss: string
  busy: boolean
}>()

const emit = defineEmits<{
  'update:css': [string]
  save: []
}>()

const lineSummary = computed(() => {
  const trimmed = props.savedCss.trim()
  if (!trimmed) return '(none)'
  const lines = trimmed.split(/\r?\n/).length
  return lines === 1 ? '(1 line)' : `(${lines} lines)`
})
</script>

<template>
  <section id="section-css" class="rounded-xl border border-gray-200/90 bg-white dark:border-gray-800 dark:bg-gray-900" data-testid="plugin-css-section">
    <details class="group">
      <summary class="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-sm font-semibold text-gray-900 select-none dark:text-white">
        <span class="flex items-center gap-3">
          <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300">
            <UiIcon name="pencil" :size="18" />
          </span>
          <span>
            Custom CSS
            <span class="ml-1.5 font-normal text-gray-500 dark:text-gray-400">{{ lineSummary }}</span>
          </span>
        </span>
        <UiIcon name="down" :size="16" class="text-gray-400 transition group-open:rotate-180" />
      </summary>

      <form class="space-y-3 border-t border-gray-100 px-4 py-4 dark:border-gray-800" @submit.prevent="emit('save')">
        <p class="m-0 text-xs leading-5 text-gray-600 dark:text-gray-400">
          Applies to this plugin across the site, after the plugin's own CSS. Leave it empty to use only the plugin's own styles.
        </p>
        <label class="block text-sm font-medium text-gray-800 dark:text-gray-200">
          CSS for {{ pluginName }}
          <textarea
            :value="css"
            data-testid="plugin-css"
            rows="12"
            spellcheck="false"
            class="mt-1.5 block w-full rounded-lg border border-gray-300 bg-white p-2.5 font-mono text-xs leading-5 text-gray-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100"
            @input="emit('update:css', ($event.target as HTMLTextAreaElement).value)"
          />
        </label>
        <div>
          <FwbButton type="submit" data-testid="plugin-css-save" :disabled="busy">Save CSS</FwbButton>
        </div>
      </form>
    </details>
  </section>
</template>
