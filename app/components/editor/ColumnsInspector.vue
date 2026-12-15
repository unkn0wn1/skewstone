<script setup lang="ts">
import LayoutPicker from './LayoutPicker.vue'
import { alignList, columnCountOf, moveStack, ratiosKeepingCount, stackOf, type ColumnAlign } from '../../utils/columns-outline'

const props = defineProps<{ section: Record<string, unknown> }>()
const emit = defineEmits<{ patch: [props: Record<string, unknown>, unset?: string[]] }>()

const count = computed(() => columnCountOf(props.section))
const ratios = computed(() => ratiosKeepingCount(props.section))
const ratio = computed(() => (typeof props.section.ratio === 'string' ? props.section.ratio : '1:1'))
const gap = computed(() => (props.section.gap === 'medium' || props.section.gap === 'large' ? props.section.gap : 'small'))
const stack = computed(() => stackOf(props.section, count.value))
const aligns = computed(() => alignList(props.section, count.value))
const background = computed(() => (props.section.background === 'card' || props.section.background === 'warm' || props.section.background === 'dark' ? props.section.background : ''))

const gaps = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
] as const

const alignOptions: { value: ColumnAlign; label: string }[] = [
  { value: 'top', label: 'Top' },
  { value: 'middle', label: 'Middle' },
  { value: 'bottom', label: 'Bottom' },
]

function setAlign(index: number, value: string) {
  const next = aligns.value.slice()
  next[index] = value === 'middle' || value === 'bottom' ? value : 'top'
  emit('patch', { align: next })
}

function setBackground(value: string) {
  if (value === 'card' || value === 'warm' || value === 'dark') emit('patch', { background: value })
  else emit('patch', {}, ['background'])
}
</script>

<template>
  <div class="flex flex-col gap-4" data-testid="columns-inspector">
    <LayoutPicker label="Ratio" :model-value="ratio" :options="ratios" @update:model-value="emit('patch', { ratio: $event })" />
    <p class="m-0 text-xs text-gray-500 dark:text-gray-400">The number of columns does not change. Remove this section and add another to use a different number.</p>
    <fieldset class="m-0 border-0 p-0">
      <legend class="mb-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">Gap</legend>
      <div class="flex flex-wrap gap-2">
        <label v-for="step in gaps" :key="step.value" class="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-gray-300 px-3 text-sm has-[:checked]:border-blue-700 has-[:checked]:bg-blue-50 dark:border-gray-600 dark:has-[:checked]:border-blue-300 dark:has-[:checked]:bg-blue-950">
          <input type="radio" name="columns-gap" :value="step.value" :checked="gap === step.value" @change="emit('patch', { gap: step.value })">
          {{ step.label }}
        </label>
      </div>
    </fieldset>
    <fieldset class="m-0 border-0 p-0" data-testid="reading-order">
      <legend class="mb-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">Reading order</legend>
      <p class="mb-2 text-xs text-gray-600 dark:text-gray-400">Keyboard and screen readers follow this order on every screen size.</p>
      <ol class="m-0 list-none p-0">
        <li v-for="(column, index) in stack" :key="`${column}-${index}`" class="mb-1 flex items-center justify-between gap-2 text-sm text-gray-800 dark:text-gray-200">
          <span>Column {{ column + 1 }}</span>
          <span class="flex gap-1">
            <button type="button" class="text-xs text-gray-600 hover:underline disabled:opacity-40 dark:text-gray-400" :disabled="index === 0" @click="emit('patch', { stack: moveStack(stack, index, -1) })">Up</button>
            <button type="button" class="text-xs text-gray-600 hover:underline disabled:opacity-40 dark:text-gray-400" :disabled="index === stack.length - 1" @click="emit('patch', { stack: moveStack(stack, index, 1) })">Down</button>
          </span>
        </li>
      </ol>
    </fieldset>
    <label v-for="(align, index) in aligns" :key="index" class="block text-sm font-medium text-gray-900 dark:text-gray-100">
      Column {{ index + 1 }} alignment
      <select class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-2 text-sm font-normal dark:border-gray-600 dark:bg-gray-900" :value="align" @change="setAlign(index, ($event.target as HTMLSelectElement).value)">
        <option v-for="option in alignOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
    </label>
    <label class="block text-sm font-medium text-gray-900 dark:text-gray-100">
      Background
      <select class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-2 text-sm font-normal dark:border-gray-600 dark:bg-gray-900" :value="background" @change="setBackground(($event.target as HTMLSelectElement).value)">
        <option value="">None</option>
        <option value="card">Card</option>
        <option value="warm">Warm</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  </div>
</template>
