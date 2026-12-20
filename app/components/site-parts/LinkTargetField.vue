<script setup lang="ts">
import type { LinkTarget } from '#shared/site-parts'
import { mediaPublicPath } from '#shared/media-files'
import type { MediaItem } from '../../utils/media'
import type { PageOption } from '../../utils/site-parts'
import MediaPickerModal from '../media/MediaPickerModal.vue'

const props = defineProps<{
  modelValue: LinkTarget | null
  pages: PageOption[]
  label?: string
  /** Top-level menu items with sub-items may have no target. */
  allowNone?: boolean
}>()

const emit = defineEmits<{ 'update:modelValue': [LinkTarget | null] }>()

const mode = computed(() => (props.allowNone && props.modelValue == null ? 'none' : (props.modelValue?.type ?? 'page')))

function setMode(type: 'page' | 'url' | 'none') {
  if (type === mode.value) return
  if (type === 'none') {
    emit('update:modelValue', null)
    return
  }
  if (type === 'page') emit('update:modelValue', { type: 'page', pageId: props.pages[0]?.id ?? '' })
  else emit('update:modelValue', { type: 'url', url: 'https://' })
}

function setPage(pageId: string) {
  emit('update:modelValue', { type: 'page', pageId })
}

function setUrl(url: string) {
  emit('update:modelValue', { type: 'url', url })
}

const pickingFile = ref(false)

function onFile(item: MediaItem) {
  pickingFile.value = false
  const href = mediaPublicPath(item.id, item.mime)
  if (href) setUrl(href)
}

const selectedPage = computed(() => {
  const target = props.modelValue
  if (!target || target.type !== 'page') return undefined
  return props.pages.find((p) => p.id === target.pageId)
})
const draftWarning = computed(() => selectedPage.value && selectedPage.value.state !== 'published')
</script>

<template>
  <div class="space-y-2">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p v-if="label" class="m-0 text-sm font-medium text-gray-900 dark:text-white">{{ label }}</p>
      <UiSegmented
        v-if="mode !== 'none'"
        :model-value="mode"
        :options="[
          { value: 'page', label: 'Page on this site' },
          { value: 'url', label: 'Web address' },
        ]"
        label="Link to"
        @update:model-value="setMode"
      />
    </div>
    <label v-if="allowNone" class="inline-flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
      <input type="checkbox" class="rounded border-gray-300 text-blue-600 dark:border-gray-600" :checked="modelValue == null" @change="setMode(($event.target as HTMLInputElement).checked ? 'none' : 'page')" />
      No link (dropdown only)
    </label>
    <p v-if="mode === 'none'" class="m-0 text-xs text-gray-600 dark:text-gray-300">This item opens its sub-items and does not go anywhere itself.</p>
    <FwbSelect
      v-else-if="mode === 'page'"
      :model-value="modelValue?.type === 'page' ? modelValue.pageId : ''"
      :options="pages.map((p) => ({ name: p.path ? `${p.title} (${p.path})` : p.title, value: p.id }))"
      @update:model-value="setPage(String($event))"
    />
    <div v-else class="space-y-2">
      <FwbInput :model-value="modelValue?.type === 'url' ? modelValue.url : ''" placeholder="https://" @update:model-value="setUrl(String($event))" />
      <button type="button" class="text-sm text-blue-700 hover:underline dark:text-blue-400" @click="pickingFile = true">Choose a file</button>
    </div>
    <p v-if="draftWarning" class="m-0 text-xs text-amber-700 dark:text-amber-400">This page isn’t live yet. The link will be a warning until it is published.</p>
    <MediaPickerModal v-if="pickingFile" kind="document" title="Choose a file" @close="pickingFile = false" @pick="onFile" />
  </div>
</template>
