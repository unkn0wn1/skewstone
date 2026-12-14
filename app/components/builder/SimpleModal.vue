<script setup lang="ts">
// On document.body, not in place. backdrop-filter (the editor bar) and transform make an ancestor the
// containing block for position:fixed, which clips this dialog to that bar.
import { createFocusTrap, type FocusTrap } from 'focus-trap'

defineProps<{ title: string }>()
const emit = defineEmits<{ close: [] }>()

const root = ref<HTMLElement | null>(null)
const titleId = useId()
let trap: FocusTrap | null = null

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') emit('close')
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  const node = root.value
  if (!node) return
  const dialog = () => node.querySelector<HTMLElement>('[role="dialog"]') ?? node
  trap = createFocusTrap(node, {
    escapeDeactivates: false,
    initialFocus: dialog,
    fallbackFocus: dialog,
    returnFocusOnDeactivate: true,
  })
  trap.activate()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  trap?.deactivate()
  trap = null
})
</script>

<template>
  <Teleport to="body">
    <div ref="root" class="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-gray-900/50 p-6" role="presentation" data-testid="modal-backdrop" @click.self="emit('close')">
      <div role="dialog" aria-modal="true" :aria-labelledby="titleId" tabindex="-1" class="my-8 w-full max-w-3xl rounded-lg bg-white shadow-xl outline-none dark:bg-gray-800" @click.stop>
        <div class="flex items-center justify-between border-b border-gray-200 px-5 py-3 dark:border-gray-700">
          <h2 :id="titleId" class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">{{ title }}</h2>
          <button type="button" class="rounded p-1 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800" aria-label="Close" @click="emit('close')">×</button>
        </div>
        <div class="px-5 py-4">
          <slot />
        </div>
        <div class="border-t border-gray-200 px-5 py-3 dark:border-gray-700">
          <slot name="footer" />
        </div>
      </div>
    </div>
  </Teleport>
</template>
