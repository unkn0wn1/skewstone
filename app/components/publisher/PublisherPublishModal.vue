<script setup lang="ts">
import type { FieldIssue } from '#shared/issues'

defineProps<{
  issues: FieldIssue[]
  error: string
  overrideReason: string
  publishing: boolean
}>()

const emit = defineEmits<{
  'update:overrideReason': [value: string]
  confirm: []
  close: []
}>()
</script>

<template>
  <BuilderSimpleModal title="Checks found issues before publishing" @close="emit('close')">
    <p v-if="error" class="mt-0 mb-3 text-sm text-red-700 dark:text-red-300" role="alert">{{ error }}</p>
    <ul class="m-0 mb-4 list-disc space-y-1.5 pl-5 text-sm text-gray-700 dark:text-gray-200">
      <li v-for="(issue, index) in issues" :key="`${issue.path}-${index}`">
        <span v-if="issue.path" class="font-mono text-xs text-gray-500 dark:text-gray-400">{{ issue.path }}: </span>
        <span>{{ issue.message }}</span>
      </li>
    </ul>

    <label class="block">
      <span class="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Reason to publish anyway (at least 5 characters)</span>
      <input
        :value="overrideReason"
        type="text"
        minlength="5"
        placeholder="Explain why these checks can be overridden"
        class="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
        @input="emit('update:overrideReason', ($event.target as HTMLInputElement).value)"
      >
    </label>

    <template #footer>
      <div class="flex items-center justify-end gap-2">
        <button
          type="button"
          class="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          type="button"
          class="rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="publishing || overrideReason.trim().length < 5"
          @click="emit('confirm')"
        >
          {{ publishing ? 'Publishing…' : 'Publish anyway' }}
        </button>
      </div>
    </template>
  </BuilderSimpleModal>
</template>
