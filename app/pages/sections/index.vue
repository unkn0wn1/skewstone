<script setup lang="ts">
// Section types (Spencer, 3 Dec 2026 16:29): types on the left, live preview in the middle, CSS and defaults on the
// right. CSS goes live for every section of the type on save; defaults only fill sections added later.
import { can } from '#shared/roles'
import TypeList from '../../components/sections/TypeList.vue'
import PreviewPane from '../../components/sections/PreviewPane.vue'
import StyleForm from '../../components/sections/StyleForm.vue'

definePageMeta({ layout: 'builder' })

// Liquid Glass per type (ADR 0027): on/off and a tint. Only admins may change it.
const { user } = useSession()
const canGlass = computed(() => !!user.value && can(user.value, 'glass.manage'))
const {
  items,
  loading,
  loadError,
  notice,
  errors,
  busy,
  selected,
  css,
  defaultsText,
  payload,
  expanded,
  glassOn,
  glassTint,
  current,
  refreshPreview,
  select,
  load,
  save,
} = useSections(() => canGlass.value)

onMounted(load)
</script>

<template>
  <div class="sb-full flex min-h-0 flex-col">
    <header v-if="!expanded" class="border-b border-gray-200 bg-white px-4 py-2 dark:border-gray-800 dark:bg-gray-900">
      <h1 class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">Sections</h1>
      <p class="m-0 text-sm text-gray-600 dark:text-gray-400">Style every section of a type at once, and choose what new sections of that type start with.</p>
    </header>
    <FwbAlert v-if="loadError" type="danger" class="m-4">{{ loadError }}</FwbAlert>
    <p v-else-if="loading" class="m-4 text-gray-500 dark:text-gray-400">Loading section types...</p>
    <div v-else class="flex min-h-0 flex-1 flex-col lg:flex-row" data-testid="sections-panes">
      <aside v-if="!expanded" class="max-h-64 shrink-0 overflow-y-auto border-gray-200 bg-white lg:max-h-none lg:w-56 lg:border-r dark:border-gray-800 dark:bg-gray-900">
        <TypeList :items="items" :selected="selected" @select="select" />
      </aside>
      <PreviewPane v-model:expanded="expanded" :payload="payload" />
      <aside v-if="current && !expanded" class="shrink-0 overflow-y-auto border-gray-200 bg-white lg:w-96 lg:border-l dark:border-gray-800 dark:bg-gray-900">
        <StyleForm v-model:css="css" v-model:defaults="defaultsText" v-model:glass-on="glassOn" v-model:glass-tint="glassTint" :can-glass="canGlass" :item="current" :busy="busy" :notice="notice" :errors="errors" @save="save" @edit="refreshPreview()" />
      </aside>
    </div>
  </div>
</template>
