<script setup lang="ts">
// Kit cards are read from SITE_KITS. list_site_kits is a separate change and is not used here.
import { useId } from 'vue'
import { kitPreviews } from '../../utils/kit-cards'

defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [string] }>()

const cards = kitPreviews()
const groupName = `kit-${useId()}`
</script>

<template>
  <fieldset class="m-0 border-0 p-0" data-testid="kit-picker">
    <legend class="mb-2 text-sm font-medium text-gray-900 dark:text-gray-100">Kit</legend>
    <div class="grid gap-3 sm:grid-cols-3">
      <label
        class="relative flex min-h-11 cursor-pointer flex-col gap-2 rounded-lg border border-gray-300 bg-white p-3 text-gray-900 has-[:checked]:border-blue-700 has-[:checked]:ring-2 has-[:checked]:ring-blue-700 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-blue-700 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100 dark:has-[:checked]:border-blue-300 dark:has-[:checked]:ring-blue-300"
        data-testid="kit-card-empty"
      >
        <input
          class="absolute inset-0 m-0 cursor-pointer opacity-0"
          type="radio"
          :name="groupName"
          value=""
          :checked="modelValue === ''"
          @change="emit('update:modelValue', '')"
        >
        <span class="text-sm font-medium">Empty site</span>
        <span class="text-sm font-normal text-gray-600 dark:text-gray-400">Pages, media and brand start blank.</span>
      </label>
      <label
        v-for="card in cards"
        :key="card.key"
        class="relative flex min-h-11 cursor-pointer flex-col gap-2 rounded-lg border border-gray-300 bg-white p-3 text-gray-900 has-[:checked]:border-blue-700 has-[:checked]:ring-2 has-[:checked]:ring-blue-700 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-blue-700 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100 dark:has-[:checked]:border-blue-300 dark:has-[:checked]:ring-blue-300"
        :data-testid="`kit-card-${card.key}`"
      >
        <input
          class="absolute inset-0 m-0 cursor-pointer opacity-0"
          type="radio"
          :name="groupName"
          :value="card.key"
          :checked="modelValue === card.key"
          @change="emit('update:modelValue', card.key)"
        >
        <span class="overflow-hidden rounded-md border border-black/10" data-testid="kit-preview" aria-hidden="true" :style="{ background: card.paper }">
          <span class="block h-2" data-testid="kit-swatch-accent" :style="{ background: card.accent }" />
          <span class="flex items-end gap-1 px-2 py-2">
            <span class="text-sm font-semibold leading-none" :style="{ color: card.ink, fontFamily: card.font ?? 'inherit' }">Aa</span>
            <span class="mb-0.5 h-1.5 flex-1 rounded-sm opacity-40" :style="{ background: card.ink }" />
            <span class="size-3 shrink-0 rounded-sm" data-testid="kit-swatch-highlight" :style="{ background: card.highlight }" />
          </span>
        </span>
        <span class="text-sm font-medium">{{ card.label }}</span>
        <span class="text-sm font-normal text-gray-600 dark:text-gray-400">{{ card.summary }}</span>
        <span v-if="card.font" class="text-xs text-gray-500 dark:text-gray-400">{{ card.font }}</span>
      </label>
    </div>
  </fieldset>
</template>
