<script setup lang="ts">
import { richTextFromEditorText, richTextToEditorText, toggleEditorQuote, type RichTextDoc } from '#shared/richtext'

const props = withDefaults(defineProps<{ modelValue: RichTextDoc; label: string; rows?: number }>(), { rows: 6 })
const emit = defineEmits<{ 'update:modelValue': [RichTextDoc] }>()

const root = ref<HTMLElement | null>(null)
const text = ref('')
const caret = ref(0)

watch(
  () => props.modelValue,
  (doc) => {
    const next = richTextToEditorText(doc)
    if (next !== richTextToEditorText(richTextFromEditorText(text.value))) text.value = next
  },
  { immediate: true, deep: true },
)

const quoteOn = computed(() => {
  const at = Math.min(caret.value, text.value.length)
  const lineStart = text.value.lastIndexOf('\n', at - 1) + 1
  const breakAt = text.value.indexOf('\n', at)
  return text.value.slice(lineStart, breakAt === -1 ? text.value.length : breakAt).startsWith('>')
})

function area(): HTMLTextAreaElement | null {
  return root.value?.querySelector('textarea') ?? null
}

function remember() {
  caret.value = area()?.selectionStart ?? caret.value
}

function write(value: string, range?: { start: number; end: number }) {
  const doc = richTextFromEditorText(value)
  text.value = richTextToEditorText(doc)
  emit('update:modelValue', doc)
  if (!range) return
  void nextTick(() => {
    const el = area()
    if (!el) return
    el.focus()
    const end = Math.min(range.end, text.value.length)
    el.setSelectionRange(Math.min(range.start, end), end)
    caret.value = el.selectionStart ?? range.start
  })
}

function onQuote() {
  const el = area()
  const start = el?.selectionStart ?? caret.value
  const end = el?.selectionEnd ?? start
  const next = toggleEditorQuote(text.value, start, end)
  write(next.text, next)
}
</script>

<template>
  <div ref="root" @keyup="remember" @mouseup="remember">
    <div class="mb-1 flex justify-end" role="toolbar" aria-label="Formatting">
      <button
        type="button"
        class="rounded px-2 py-0.5 text-xs font-medium text-gray-700 hover:bg-gray-100 aria-pressed:bg-gray-200 dark:text-gray-200 dark:hover:bg-gray-700 dark:aria-pressed:bg-gray-600"
        :aria-pressed="quoteOn"
        @mousedown.prevent
        @click="onQuote"
      >
        Quote
      </button>
    </div>
    <FwbTextarea :model-value="text" :label="label" :rows="rows" @update:model-value="write(String($event))" />
  </div>
</template>
