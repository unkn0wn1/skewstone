<script setup lang="ts">
import type { MediaItem } from '../../utils/media'
import { canvasImageUrl } from '../../utils/media'
import type { PluginDraftValue, PluginImageDraft, PluginItemDraft, PluginLinkDraft } from '../../composables/plugin-settings-draft'
import type { PluginsSetting, PluginsSettingItem } from '../../composables/usePlugins'
import MediaPickerModal from '../media/MediaPickerModal.vue'

const props = defineProps<{
  pluginId: string
  fields: PluginsSetting[]
  draft: Record<string, PluginDraftValue>
  busy: boolean
  endpointNotes: Record<string, string>
}>()

const emit = defineEmits<{
  update: [key: string, value: PluginDraftValue]
  test: [field: PluginsSetting]
}>()

const picking = ref<null | { key: string; index?: number; child?: string }>(null)

function textOf(key: string): string {
  const value = props.draft[key]
  return typeof value === 'string' ? value : ''
}

function checkedOf(key: string): boolean {
  return props.draft[key] === true
}

function imageOf(value: PluginDraftValue | undefined): PluginImageDraft {
  if (value && typeof value === 'object' && !Array.isArray(value) && typeof (value as PluginImageDraft).media === 'string' && 'alt' in value) return value as PluginImageDraft
  return { media: '', alt: '' }
}

function linkOf(value: PluginDraftValue | undefined): PluginLinkDraft {
  if (value && typeof value === 'object' && !Array.isArray(value) && typeof (value as PluginLinkDraft).label === 'string' && typeof (value as PluginLinkDraft).href === 'string') return value as PluginLinkDraft
  return { label: '', href: '' }
}

function rowsOf(field: PluginsSetting): PluginItemDraft[] {
  const value = props.draft[field.key]
  return Array.isArray(value) ? value : []
}

function childText(row: PluginItemDraft, child: PluginsSettingItem): string {
  const value = row[child.key]
  return typeof value === 'string' ? value : ''
}

function childChecked(row: PluginItemDraft, child: PluginsSettingItem): boolean {
  return row[child.key] === true
}

function childImage(row: PluginItemDraft, child: PluginsSettingItem): PluginImageDraft {
  return imageOf(row[child.key] as PluginDraftValue | undefined)
}

function childLink(row: PluginItemDraft, child: PluginsSettingItem): PluginLinkDraft {
  return linkOf(row[child.key] as PluginDraftValue | undefined)
}

function blankItem(field: PluginsSetting): PluginItemDraft {
  const row: PluginItemDraft = {}
  for (const child of field.item ?? []) {
    if (child.type === 'boolean') row[child.key] = false
    else if (child.type === 'image') row[child.key] = { media: '', alt: '' }
    else if (child.type === 'link') row[child.key] = { label: '', href: '' }
    else row[child.key] = ''
  }
  return row
}

function setText(key: string, value: unknown) {
  emit('update', key, typeof value === 'string' ? value : String(value ?? ''))
}

function setCheck(key: string, event: Event) {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  emit('update', key, target.checked)
}

function setImage(key: string, image: PluginImageDraft) {
  emit('update', key, image)
}

function setLink(key: string, link: PluginLinkDraft) {
  emit('update', key, link)
}

function patchRows(field: PluginsSetting, rows: PluginItemDraft[]) {
  emit('update', field.key, rows)
}

function addRow(field: PluginsSetting) {
  const max = field.max ?? 20
  const rows = rowsOf(field)
  if (rows.length >= max) return
  patchRows(field, [...rows, blankItem(field)])
}

function removeRow(field: PluginsSetting, index: number) {
  patchRows(field, rowsOf(field).filter((_, rowIndex) => rowIndex !== index))
}

function patchRow(field: PluginsSetting, index: number, child: string, value: PluginItemDraft[string]) {
  const rows = rowsOf(field).map((row, rowIndex) => rowIndex === index ? { ...row, [child]: value } : row)
  patchRows(field, rows)
}

function openPicker(key: string, index?: number, child?: string) {
  picking.value = { key, index, child }
}

function pickingImageId(): string | null {
  const at = picking.value
  if (!at) return null
  if (at.child !== undefined && at.index !== undefined) {
    const field = props.fields.find((item) => item.key === at.key)
    const row = field ? rowsOf(field)[at.index] : undefined
    const image = row ? childImage(row, { key: at.child, type: 'image' }) : { media: '', alt: '' }
    return image.media || null
  }
  return imageOf(props.draft[at.key]).media || null
}

function onPick(item: MediaItem) {
  const at = picking.value
  picking.value = null
  if (!at) return
  const image: PluginImageDraft = { media: item.id, alt: '' }
  if (item.decorative) image.decorative = true
  else image.alt = item.alt?.trim() ?? ''
  if (at.child !== undefined && at.index !== undefined) {
    const field = props.fields.find((entry) => entry.key === at.key)
    if (field) patchRow(field, at.index, at.child, image)
    return
  }
  setImage(at.key, image)
}

function clearImage(key: string) {
  setImage(key, { media: '', alt: '' })
}

function setImageAlt(key: string, alt: string) {
  const current = imageOf(props.draft[key])
  const next: PluginImageDraft = { ...current, alt }
  if (alt.trim()) delete next.decorative
  setImage(key, next)
}
</script>

<template>
  <template v-for="field in fields" :key="field.key">
    <FwbSelect
      v-if="field.type === 'enum'"
      :model-value="textOf(field.key)"
      :label="field.key"
      :options="(field.options ?? []).map((option) => ({ name: option, value: option }))"
      @update:model-value="setText(field.key, $event)"
    />
    <label v-else-if="field.type === 'boolean'" class="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
      <input :checked="checkedOf(field.key)" type="checkbox" class="rounded border-gray-300 dark:border-gray-600" @change="setCheck(field.key, $event)" />
      {{ field.key }}
    </label>
    <div v-else-if="field.type === 'image'" class="space-y-2" :data-testid="`plugin-setting-${field.key}`">
      <p class="m-0 text-sm font-medium text-gray-900 dark:text-gray-100">{{ field.key }}</p>
      <div class="flex flex-wrap items-center gap-3">
        <img v-if="imageOf(draft[field.key]).media" :src="canvasImageUrl(imageOf(draft[field.key]).media, 160)" alt="" class="h-12 w-auto rounded border border-gray-200 dark:border-gray-700" />
        <FwbButton type="button" color="light" :disabled="busy" @click="openPicker(field.key)">{{ imageOf(draft[field.key]).media ? 'Change logo' : 'Choose a logo' }}</FwbButton>
        <FwbButton v-if="imageOf(draft[field.key]).media" type="button" color="light" :disabled="busy" @click="clearImage(field.key)">Remove</FwbButton>
      </div>
      <FwbInput
        v-if="imageOf(draft[field.key]).media && !imageOf(draft[field.key]).decorative"
        :model-value="imageOf(draft[field.key]).alt"
        label="Alt text"
        @update:model-value="setImageAlt(field.key, String($event ?? ''))"
      />
      <p v-else-if="imageOf(draft[field.key]).decorative" class="m-0 text-sm text-gray-600 dark:text-gray-400">Marked as decorative.</p>
    </div>
    <div v-else-if="field.type === 'link'" class="space-y-2" :data-testid="`plugin-setting-${field.key}`">
      <FwbInput :model-value="linkOf(draft[field.key]).label" :label="`${field.key} text`" @update:model-value="setLink(field.key, { ...linkOf(draft[field.key]), label: String($event ?? '') })" />
      <FwbInput :model-value="linkOf(draft[field.key]).href" :label="`${field.key} address`" @update:model-value="setLink(field.key, { ...linkOf(draft[field.key]), href: String($event ?? '') })" />
    </div>
    <div v-else-if="field.type === 'list'" class="space-y-2" :data-testid="`plugin-setting-${field.key}`">
      <p class="m-0 text-sm font-medium text-gray-900 dark:text-gray-100">{{ field.key }}</p>
      <div v-for="(row, index) in rowsOf(field)" :key="index" class="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
        <template v-for="child in field.item ?? []" :key="child.key">
          <FwbSelect
            v-if="child.type === 'enum'"
            :model-value="childText(row, child)"
            :label="child.key"
            :options="(child.options ?? []).map((option) => ({ name: option, value: option }))"
            @update:model-value="patchRow(field, index, child.key, String($event ?? ''))"
          />
          <label v-else-if="child.type === 'boolean'" class="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
            <input :checked="childChecked(row, child)" type="checkbox" class="rounded border-gray-300 dark:border-gray-600" @change="patchRow(field, index, child.key, ($event.target as HTMLInputElement).checked)" />
            {{ child.key }}
          </label>
          <div v-else-if="child.type === 'image'" class="space-y-2">
            <p class="m-0 text-sm text-gray-800 dark:text-gray-200">{{ child.key }}</p>
            <div class="flex flex-wrap items-center gap-3">
              <img v-if="childImage(row, child).media" :src="canvasImageUrl(childImage(row, child).media, 160)" alt="" class="h-10 w-auto rounded border border-gray-200 dark:border-gray-700" />
              <FwbButton type="button" color="light" :disabled="busy" @click="openPicker(field.key, index, child.key)">{{ childImage(row, child).media ? 'Change logo' : 'Choose a logo' }}</FwbButton>
              <FwbButton v-if="childImage(row, child).media" type="button" color="light" :disabled="busy" @click="patchRow(field, index, child.key, { media: '', alt: '' })">Remove</FwbButton>
            </div>
            <FwbInput
              v-if="childImage(row, child).media && !childImage(row, child).decorative"
              :model-value="childImage(row, child).alt"
              label="Alt text"
              @update:model-value="patchRow(field, index, child.key, { media: childImage(row, child).media, alt: String($event ?? '') })"
            />
          </div>
          <div v-else-if="child.type === 'link'" class="space-y-2">
            <FwbInput :model-value="childLink(row, child).label" :label="`${child.key} text`" @update:model-value="patchRow(field, index, child.key, { ...childLink(row, child), label: String($event ?? '') })" />
            <FwbInput :model-value="childLink(row, child).href" :label="`${child.key} address`" @update:model-value="patchRow(field, index, child.key, { ...childLink(row, child), href: String($event ?? '') })" />
          </div>
          <FwbInput
            v-else
            :model-value="childText(row, child)"
            :type="child.type === 'number' ? 'number' : 'text'"
            :label="child.key"
            @update:model-value="patchRow(field, index, child.key, String($event ?? ''))"
          />
        </template>
        <FwbButton type="button" color="light" :disabled="busy" @click="removeRow(field, index)">Remove</FwbButton>
      </div>
      <FwbButton type="button" color="light" :disabled="busy || rowsOf(field).length >= (field.max ?? 20)" @click="addRow(field)">Add</FwbButton>
    </div>
    <div v-else class="space-y-2">
      <FwbInput
        :model-value="textOf(field.key)"
        :type="field.type === 'number' ? 'number' : 'text'"
        :label="field.type === 'endpoint' ? `${field.key} (https or a path on this site)` : field.key"
        @update:model-value="setText(field.key, $event)"
      />
      <div v-if="field.type === 'endpoint'" class="flex flex-wrap items-center gap-2">
        <FwbButton type="button" color="light" :disabled="busy" @click="emit('test', field)">Test connection</FwbButton>
        <p v-if="endpointNotes[`${pluginId}:${field.key}`]" class="m-0 text-sm text-gray-700 dark:text-gray-300">{{ endpointNotes[`${pluginId}:${field.key}`] }}</p>
      </div>
    </div>
  </template>
  <MediaPickerModal v-if="picking" :selected-id="pickingImageId()" kind="image" title="Choose a logo" @close="picking = null" @pick="onPick" />
</template>
