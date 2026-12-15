<script setup lang="ts">
// The editor's middle area: the page as the publish renderer draws it (RenderedPage), with the selected section's
// actions in a bar above it. Click a section in the page to select it; edit it in the panel on the right.
import type { PageEditor } from '../../utils/page-editor'
import type { FieldIssue } from '#shared/issues'
import { issuesUnder } from '#shared/field-issues'
import { blockLabel } from '../../utils/block-fields'
import { columnChildLists } from '#shared/blocks/columns'
import { eachBlock, type BlockVisit } from '#shared/blocks/walk'
import { moveInColumn, moveToColumn } from '../../composables/useColumnsEditor'
import RenderedPage, { type BlockMark } from '../preview/RenderedPage.vue'

const props = withDefaults(defineProps<{ editor: PageEditor; issues?: FieldIssue[] }>(), { issues: () => [] })

const marks = computed(() => {
  const out: Record<string, BlockMark> = {}
  for (const visit of eachBlock(props.editor.doc.blocks)) {
    if (issuesUnder(props.issues, visit.path).length) out[visit.block.id] = 'issue'
  }
  return out
})
const visit = computed(() => {
  const id = props.editor.selectedId
  if (!id) return undefined
  for (const item of eachBlock(props.editor.doc.blocks)) {
    if (item.block.id === id) return item
  }
  return undefined
})
const selected = computed(() => visit.value?.block)
const selectedIssues = computed(() => (visit.value ? issuesUnder(props.issues, visit.value.path) : []))
const withIssues = computed(() => Object.keys(marks.value).length)
const nested = computed(() => visit.value?.parentId !== undefined)
const columnTargets = computed(() => {
  const item = visit.value
  if (!item?.parentId || item.column === undefined) return []
  const parent = props.editor.doc.blocks.find((block) => block.id === item.parentId)
  const count = parent ? (columnChildLists(parent)?.length ?? 0) : 0
  return Array.from({ length: count }, (_, index) => index).filter((index) => index !== item.column)
})

function move(delta: -1 | 1) {
  const item = visit.value
  if (!item) return
  if (item.parentId !== undefined && item.column !== undefined) {
    moveInColumn(props.editor, item.block.id, item.index + delta, item.column, item.parentId)
    return
  }
  props.editor.moveSection(item.block.id, item.index + delta)
}

function atEdge(item: BlockVisit, edge: 'start' | 'end'): boolean {
  if (item.parentId === undefined) {
    return edge === 'start' ? item.index === 0 : item.index === props.editor.doc.blocks.length - 1
  }
  const parent = props.editor.doc.blocks.find((block) => block.id === item.parentId)
  const length = parent && item.column !== undefined ? (columnChildLists(parent)?.[item.column]?.length ?? 0) : 0
  return edge === 'start' ? item.index === 0 : item.index >= length - 1
}
</script>

<template>
  <div class="sb-canvas-frame relative flex min-h-0 min-w-0 flex-1 flex-col">
    <div v-if="selected" class="z-20 flex flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-3 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-800" data-section-bar>
      <span class="min-w-0 truncate font-medium text-gray-900 dark:text-gray-100">{{ blockLabel(selected.type) }}</span>
      <span v-if="nested && visit" class="text-xs text-gray-500 dark:text-gray-400">Column {{ (visit.column ?? 0) + 1 }}</span>
      <span v-else-if="visit" class="text-xs text-gray-500 dark:text-gray-400">Section {{ visit.index + 1 }} of {{ editor.doc.blocks.length }}</span>
      <div class="ml-auto flex flex-wrap gap-1">
        <button type="button" class="rounded px-2 py-1 text-xs text-gray-700 hover:bg-gray-100 disabled:opacity-40 dark:text-gray-300 dark:hover:bg-gray-700" :disabled="!visit || atEdge(visit, 'start')" @click="move(-1)">Up</button>
        <button type="button" class="rounded px-2 py-1 text-xs text-gray-700 hover:bg-gray-100 disabled:opacity-40 dark:text-gray-300 dark:hover:bg-gray-700" :disabled="!visit || atEdge(visit, 'end')" @click="move(1)">Down</button>
        <button v-for="target in columnTargets" :key="target" type="button" class="rounded px-2 py-1 text-xs text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700" @click="moveToColumn(editor, selected.id, target, visit?.parentId ?? '')">Move to column {{ target + 1 }}</button>
        <button type="button" class="rounded px-2 py-1 text-xs text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700" @click="editor.duplicateSection(selected.id)">Duplicate</button>
        <button type="button" class="rounded px-2 py-1 text-xs text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950" @click="editor.removeSection(selected.id)">Remove</button>
        <button type="button" class="rounded px-2 py-1 text-xs text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700" aria-label="Deselect section" @click="editor.select(null)">✕</button>
      </div>
      <div v-if="selectedIssues.length" class="w-full border-l-4 border-red-500 bg-red-50 px-3 py-1 text-xs text-red-900" :data-field-path="visit?.path">
        <p v-for="(issue, i) in selectedIssues" :key="i" class="m-0">{{ issue.message }}</p>
      </div>
    </div>
    <p v-else-if="withIssues" class="z-20 m-0 border-b border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-900">
      {{ withIssues === 1 ? 'One section has a problem' : `${withIssues} sections have problems` }} (outlined in red). Click it to see what to fix.
    </p>
    <div class="flex min-h-0 flex-1 bg-gray-100 dark:bg-gray-900">
      <p v-if="!editor.doc.blocks.length" class="m-auto p-16 text-center text-gray-500 dark:text-gray-400">This page has no sections yet. Add one from the left.</p>
      <RenderedPage
        v-else
        :doc="editor.doc"
        :device="editor.device"
        :page-id="editor.pageId"
        :path="editor.path"
        :selected-id="editor.selectedId"
        :marks="marks"
        :live-css="editor.cssPreview"
        @select="(id) => editor.select(id)"
      />
    </div>
  </div>
</template>
