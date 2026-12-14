<script setup lang="ts">
import { computed, useId } from 'vue'
import { LAYOUT_SCHEMATIC_HEIGHT, LAYOUT_SCHEMATIC_WIDTH, layoutPickerSegments, type LayoutMark } from '../../utils/layout-picker'

const props = defineProps<{
  label: string
  modelValue: string
  options: string[]
  nameFor?: (value: string) => string
}>()

const emit = defineEmits<{ 'update:modelValue': [string] }>()

const segments = computed(() => layoutPickerSegments(props.options, props.nameFor))
const groupName = `layout-${useId()}`

function isRect(mark: LayoutMark): mark is Extract<LayoutMark, { k: 'rect' }> {
  return mark.k === 'rect'
}

function isLine(mark: LayoutMark): mark is Extract<LayoutMark, { k: 'line' }> {
  return mark.k === 'line'
}

function isCircle(mark: LayoutMark): mark is Extract<LayoutMark, { k: 'circle' }> {
  return mark.k === 'circle'
}
</script>

<template>
  <fieldset class="m-0 w-full min-w-0 max-w-full border-0 p-0" data-testid="layout-picker">
    <legend class="mb-1.5 block w-full px-0 text-sm font-medium text-gray-900 dark:text-gray-100">{{ label }}</legend>
    <div class="grid min-w-0 gap-1.5" style="grid-template-columns: repeat(auto-fit, minmax(6.75rem, 1fr))">
      <label
        v-for="segment in segments"
        :key="segment.value"
        class="relative flex min-h-11 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-gray-300 px-1.5 py-1.5 text-center text-xs leading-tight text-gray-800 has-[:checked]:border-blue-700 has-[:checked]:bg-blue-50 has-[:checked]:text-blue-950 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-blue-700 dark:border-gray-600 dark:text-gray-200 dark:has-[:checked]:border-blue-300 dark:has-[:checked]:bg-blue-950 dark:has-[:checked]:text-blue-50 dark:has-[:focus-visible]:outline-blue-300"
      >
        <input
          class="absolute inset-0 m-0 cursor-pointer opacity-0"
          type="radio"
          :name="groupName"
          :value="segment.value"
          :checked="modelValue === segment.value"
          @change="emit('update:modelValue', segment.value)"
        >
        <svg
          v-if="segment.schematic"
          class="pointer-events-none h-5 w-8 shrink-0"
          :viewBox="`0 0 ${LAYOUT_SCHEMATIC_WIDTH} ${LAYOUT_SCHEMATIC_HEIGHT}`"
          aria-hidden="true"
          focusable="false"
        >
          <template v-for="(mark, index) in segment.schematic" :key="index">
            <rect
              v-if="isRect(mark)"
              :x="mark.x"
              :y="mark.y"
              :width="mark.w"
              :height="mark.h"
              rx="0.5"
              :fill="mark.fill ? 'currentColor' : 'none'"
              :stroke="mark.fill ? 'none' : 'currentColor'"
              stroke-width="1.25"
            />
            <line
              v-else-if="isLine(mark)"
              :x1="mark.x1"
              :y1="mark.y1"
              :x2="mark.x2"
              :y2="mark.y2"
              stroke="currentColor"
              stroke-width="1.25"
              stroke-linecap="round"
            />
            <circle
              v-else-if="isCircle(mark)"
              :cx="mark.cx"
              :cy="mark.cy"
              :r="mark.r"
              :fill="mark.fill ? 'currentColor' : 'none'"
              :stroke="mark.fill ? 'none' : 'currentColor'"
              stroke-width="1.25"
            />
          </template>
        </svg>
        <span class="pointer-events-none max-w-full">{{ segment.label }}</span>
      </label>
    </div>
  </fieldset>
</template>
