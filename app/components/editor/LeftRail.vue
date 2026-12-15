<script setup lang="ts">
import { blockCatalog, groupCatalog } from '../../utils/block-fields'
import { addInColumn } from '../../composables/useColumnsEditor'
import { typesForColumn } from '../../utils/columns-outline'
import AssistantPanel from './AssistantPanel.vue'
import OutlineList from './OutlineList.vue'
import type { LeftTab, PageEditor } from '../../utils/page-editor'
import type { useAssistant } from '../../composables/useAssistant'

const props = defineProps<{ editor: PageEditor; assistant: ReturnType<typeof useAssistant>; overlay?: boolean }>()
const emit = defineEmits<{ close: [] }>()

const tabs: { id: LeftTab; label: string }[] = [
  { id: 'assistant', label: 'Assistant' },
  { id: 'add', label: 'Add' },
  { id: 'outline', label: 'Outline' },
]

const columnAdd = computed(() => {
  const target = props.editor.columnTarget
  if (!target) return null
  const parent = props.editor.doc.blocks.find((block) => block.id === target.parentId && block.type === 'Columns')
  return parent ? target : null
})

const catalog = computed(() => {
  const allowed = new Set(columnAdd.value ? typesForColumn(props.editor.allowedTypes) : props.editor.allowedTypes)
  return groupCatalog(blockCatalog().filter((block) => allowed.has(block.type)))
})

function onAdd(type: string) {
  const target = columnAdd.value
  if (target) {
    addInColumn(props.editor, type, target.parentId, target.column)
    if (props.overlay) emit('close')
    return
  }
  const after = props.editor.doc.blocks.some((block) => block.id === props.editor.selectedId) ? props.editor.selectedId : null
  props.editor.addSection(type, after)
}

// Collapsed Add-panel headings, remembered in this browser.
const COLLAPSED_KEY = 'sb-add-collapsed'
const collapsed = ref<Set<string>>(new Set())
onMounted(() => {
  try {
    collapsed.value = new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[])
  } catch {
    collapsed.value = new Set()
  }
})
function onToggle(group: string, event: Event) {
  const next = new Set(collapsed.value)
  if ((event.target as HTMLDetailsElement).open) next.delete(group)
  else next.add(group)
  collapsed.value = next
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]))
  } catch {}
}


</script>

<template>
  <aside
    class="h-full min-h-0 flex-col border-r border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800"
    :class="[
      overlay ? 'fixed inset-y-0 left-0 z-40 flex w-72 max-w-[85vw] shadow-xl' : 'hidden md:flex',
      !overlay && (editor.railCollapsed ? 'w-14' : 'w-72'),
    ]"
  >
    <div class="flex items-center gap-1 border-b border-gray-200 dark:border-gray-700 p-1">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        class="flex-1 rounded-md px-2 py-2 text-sm"
        :class="editor.leftTab === tab.id ? 'bg-gray-100 dark:bg-gray-800 font-semibold text-gray-900 dark:text-gray-100' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'"
        :title="tab.label"
        :aria-current="editor.leftTab === tab.id ? 'page' : undefined"
        @click="editor.setLeftTab(tab.id)"
      >
        <span :class="{ 'sr-only': editor.railCollapsed }">{{ tab.label }}</span>
        <span v-if="editor.railCollapsed" aria-hidden="true">{{ tab.label[0] }}</span>
      </button>
    </div>

    <div v-if="!editor.railCollapsed" class="min-h-0 flex-1 overflow-y-auto p-3">
      <div v-if="editor.leftTab === 'assistant'" class="flex h-full min-h-0 flex-col">
        <AssistantPanel :assistant="assistant" />
      </div>

      <div v-else-if="editor.leftTab === 'add'">
        <p v-if="columnAdd" class="mb-3 text-sm text-gray-600 dark:text-gray-400">
          Adding inside column {{ columnAdd.column + 1 }}.
          <button type="button" class="text-blue-700 hover:underline dark:text-blue-400" @click="editor.setColumnTarget(null)">Add to the page</button>
        </p>
        <p v-else class="mb-3 text-sm text-gray-600 dark:text-gray-400">Add a section to this {{ editor.templateLabel.toLowerCase() }} page.</p>
        <details v-for="[category, items] in catalog" :key="category" class="mb-3" :open="!collapsed.has(category)" data-testid="add-group" @toggle="onToggle(category, $event)">
          <summary class="mb-1 cursor-pointer select-none rounded px-1 py-1 text-xs font-semibold uppercase tracking-wide text-gray-500 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-gray-800">{{ category }} <span class="font-normal normal-case">({{ items.length }})</span></summary>
          <button
            v-for="item in items"
            :key="item.type"
            type="button"
            class="mb-1 block w-full rounded-md px-3 py-2 text-left text-sm text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
            @click="onAdd(item.type)"
          >
            <span class="flex flex-wrap items-center gap-2">
              <span>{{ item.label }}</span>
              <span v-if="item.plugin" class="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600 dark:bg-gray-700 dark:text-gray-300">Plugin</span>
              <span v-if="item.trust" class="text-xs text-gray-500 dark:text-gray-400">{{ item.trust }}</span>
            </span>
          </button>
        </details>
      </div>

      <div v-else>
        <p v-if="!editor.doc.blocks.length" class="text-sm text-gray-500 dark:text-gray-400">No sections yet. Add one from the Add tab.</p>
        <OutlineList v-else :editor="editor" @close="overlay && emit('close')" />
      </div>
    </div>

    <button
      v-if="overlay"
      type="button"
      class="border-t border-gray-200 dark:border-gray-700 px-3 py-2 text-xs text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800"
      @click="emit('close')"
    >
      Close
    </button>
    <button v-else type="button" class="border-t border-gray-200 dark:border-gray-700 px-3 py-2 text-xs text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800" @click="editor.toggleRail()">
      {{ editor.railCollapsed ? '»' : '« Hide' }}
    </button>
  </aside>
</template>
