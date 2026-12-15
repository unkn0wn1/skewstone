<script setup lang="ts">
import { blockLabel, pluginTrust } from '../../utils/block-fields'
import { moveInColumn, moveToColumn } from '../../composables/useColumnsEditor'
import { pageOutline } from '../../utils/columns-outline'
import type { OutlineBlock, OutlineColumn, OutlineEntry } from '../../utils/columns-outline'
import type { PageEditor } from '../../utils/page-editor'

const props = defineProps<{ editor: PageEditor }>()
const emit = defineEmits<{ close: [] }>()

const outline = computed(() => pageOutline(props.editor.doc.blocks))

function choose(id: string) {
  props.editor.select(id)
  emit('close')
}

function onSectionKey(event: KeyboardEvent, index: number, id: string) {
  if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
  event.preventDefault()
  props.editor.moveSection(id, index + (event.key === 'ArrowUp' ? -1 : 1))
}

function moveChild(block: OutlineBlock, toIndex: number) {
  moveInColumn(props.editor, block.id, toIndex, block.column, block.parentId)
}

function otherColumns(entry: OutlineEntry, column: OutlineColumn): number[] {
  return (entry.columns ?? []).map((item) => item.index).filter((index) => index !== column.index)
}
</script>

<template>
  <ol class="m-0 list-none p-0" data-testid="outline">
    <li v-for="entry in outline" :key="entry.id">
      <button
        type="button"
        class="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm"
        :class="editor.selectedId === entry.id ? 'bg-blue-50 font-medium text-blue-900 dark:bg-blue-950' : 'text-gray-800 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800'"
        @click="choose(entry.id)"
        @keydown="onSectionKey($event, entry.index, entry.id)"
      >
        <span class="flex min-w-0 items-center gap-2">
          <span class="min-w-0 truncate">{{ entry.index + 1 }}. {{ blockLabel(entry.type) }}</span>
          <span v-if="entry.type.includes('/')" class="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600 dark:bg-gray-700 dark:text-gray-300">Plugin</span>
        </span>
        <span class="flex shrink-0 items-center gap-2">
          <span v-if="pluginTrust(entry.type)" class="text-xs text-gray-500 dark:text-gray-400">{{ pluginTrust(entry.type) }}</span>
          <span v-if="editor.doc.blocks[entry.index]?.css?.trim()" class="font-mono text-xs text-gray-500 dark:text-gray-400">
            <span aria-hidden="true">{ }</span>
            <span class="sr-only">Has custom CSS</span>
          </span>
        </span>
      </button>
      <div v-if="editor.selectedId === entry.id" class="mb-1 flex justify-end gap-1 px-2">
        <button type="button" class="text-xs text-gray-600 hover:underline disabled:opacity-40 dark:text-gray-400" :disabled="entry.index === 0" @click="editor.moveSection(entry.id, entry.index - 1)">Up</button>
        <button type="button" class="text-xs text-gray-600 hover:underline disabled:opacity-40 dark:text-gray-400" :disabled="entry.index === editor.doc.blocks.length - 1" @click="editor.moveSection(entry.id, entry.index + 1)">Down</button>
      </div>
      <ol v-if="entry.columns" class="m-0 list-none py-1 pl-4">
        <li v-for="column in entry.columns" :key="column.index" class="mb-1" :data-testid="`outline-column-${column.index + 1}`">
          <p class="m-0 px-2 text-xs font-medium text-gray-500 dark:text-gray-400">Column {{ column.index + 1 }}</p>
          <p v-if="!column.blocks.length" class="m-0 px-2 py-1 text-xs text-gray-500 dark:text-gray-400">Empty</p>
          <ol class="m-0 list-none p-0">
            <li v-for="block in column.blocks" :key="block.id">
              <button
                type="button"
                class="flex w-full rounded-md px-2 py-1.5 text-left text-sm"
                :class="editor.selectedId === block.id ? 'bg-blue-50 font-medium text-blue-900 dark:bg-blue-950' : 'text-gray-800 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800'"
                @click="choose(block.id)"
              >
                {{ blockLabel(block.type) }}
              </button>
              <div v-if="editor.selectedId === block.id" class="mb-1 flex flex-wrap justify-end gap-1 px-2">
                <button type="button" class="text-xs text-gray-600 hover:underline disabled:opacity-40 dark:text-gray-400" :disabled="block.index === 0" @click="moveChild(block, block.index - 1)">Up</button>
                <button type="button" class="text-xs text-gray-600 hover:underline disabled:opacity-40 dark:text-gray-400" :disabled="block.index === column.blocks.length - 1" @click="moveChild(block, block.index + 1)">Down</button>
                <button
                  v-for="target in otherColumns(entry, column)"
                  :key="target"
                  type="button"
                  class="text-xs text-gray-600 hover:underline dark:text-gray-400"
                  @click="moveToColumn(editor, block.id, target, entry.id)"
                >
                  Move to column {{ target + 1 }}
                </button>
              </div>
            </li>
          </ol>
          <button type="button" class="px-2 py-1 text-xs text-blue-700 hover:underline dark:text-blue-400" :data-testid="`column-add-${column.index + 1}`" @click="editor.setColumnTarget({ parentId: entry.id, column: column.index })">
            Add to column {{ column.index + 1 }}
          </button>
        </li>
      </ol>
    </li>
  </ol>
</template>
