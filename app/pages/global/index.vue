<script setup lang="ts">
import { GLOBAL_AREAS } from '../../utils/global-areas'

definePageMeta({ layout: 'builder' })
const capabilities = useCapabilities()
</script>

<template>
  <div class="sb-page">
        <UiPageHeader title="Global" description="Install-wide screens for operators. Sites, System, Backups, People, Tokens, Mail and Sign-in live here." />
    <p v-if="!capabilities.can('system.read')" class="text-gray-600 dark:text-gray-400">Only an operator can do that.</p>
    <UiCardGrid v-else>
      <UiCard v-for="section in GLOBAL_AREAS" :key="section.to" :to="section.to">
        <span class="grid size-10 place-items-center rounded-lg bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300"><UiIcon :name="section.icon" /></span>
        <h2 class="mt-4 mb-0 text-base font-semibold text-gray-900 group-hover:text-blue-700 dark:text-white dark:group-hover:text-blue-300">{{ section.label }}</h2>
        <p class="mt-1 mb-0 text-sm text-gray-600 dark:text-gray-400">{{ section.note }}</p>
      </UiCard>
    </UiCardGrid>
  </div>
</template>
