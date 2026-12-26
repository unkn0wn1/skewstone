<script setup lang="ts">
import type { PageDoc } from '#shared/page'
import type { PreviewMode, PublisherPageDetail } from '../../composables/usePublisherWorkspace'
import type { Device } from '../../utils/page-editor'

const props = defineProps<{
  activePage: PublisherPageDetail | null
  activeDoc: PageDoc | null
  previewMode: PreviewMode
  viewport: Device
  liveHtml: string | null
  livePublished: boolean
  liveLoading: boolean
  liveError: string
  primaryDomain: string | null
}>()

const emit = defineEmits<{
  'update:previewMode': [mode: PreviewMode]
  'update:viewport': [device: Device]
}>()

const modeOptions: { value: PreviewMode; label: string }[] = [
  { value: 'draft', label: 'Draft' },
  { value: 'live', label: 'Live' },
]

const viewportOptions: { value: Device; label: string; icon: 'desktop' | 'tablet' | 'phone' }[] = [
  { value: 'desktop', label: 'Desktop', icon: 'desktop' },
  { value: 'tablet', label: 'Tablet', icon: 'tablet' },
  { value: 'mobile', label: 'Mobile', icon: 'phone' },
]

const liveUrl = computed(() => {
  if (!props.primaryDomain || !props.activePage?.publishedVersionId) return null
  const pagePath = props.activePage.path === '/' ? '' : props.activePage.path
  return `https://${props.primaryDomain}${pagePath}`
})

const liveFrame = ref<HTMLIFrameElement | null>(null)

function onLiveFrameLoad() {
  try {
    const doc = liveFrame.value?.contentDocument
    if (!doc?.body) return
    doc.addEventListener(
      'click',
      (e) => {
        if ((e.target as Element | null)?.closest('a[href]')) e.preventDefault()
      },
      true,
    )
    doc.addEventListener('submit', (e) => e.preventDefault(), true)
  } catch {
    /* cross-origin or detached frame */
  }
}

const liveFrameWidthClass = computed(() => {
  if (props.viewport === 'mobile') return 'max-w-[390px] rounded-xl border border-builder-line shadow-xl'
  if (props.viewport === 'tablet') return 'max-w-[768px] rounded-xl border border-builder-line shadow-xl'
  return 'max-w-full rounded-lg border border-builder-line/70 shadow-sm'
})
</script>

<template>
  <section
    class="flex min-h-0 min-w-0 flex-1 flex-col bg-slate-100/80 dark:bg-gray-900/70"
    aria-label="Page preview"
    data-testid="publisher-preview-stage"
    :data-viewport="viewport"
    :data-preview-mode="previewMode"
  >
    <div class="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-builder-line/80 bg-builder-paper/75 px-3 text-xs backdrop-blur sm:px-4">
      <div class="flex min-w-0 items-center gap-2">
        <span v-if="activePage" class="truncate font-mono text-builder-muted">{{ activePage.path }}</span>
        <span
          class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium"
          :class="previewMode === 'draft' ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'"
        >
          {{ previewMode === 'draft' ? 'Draft (live updates)' : 'Live published version' }}
        </span>
      </div>

      <div class="flex items-center gap-2">
        <div class="flex items-center gap-1.5 md:hidden">
          <UiSegmented
            :model-value="previewMode"
            :options="modeOptions"
            label="Preview mode"
            @update:model-value="emit('update:previewMode', $event)"
          />
          <UiSegmented
            :model-value="viewport"
            :options="viewportOptions"
            label="Preview viewport"
            compact
            @update:model-value="emit('update:viewport', $event)"
          />
        </div>

        <a
          v-if="liveUrl"
          :href="liveUrl"
          target="_blank"
          rel="noreferrer"
          class="inline-flex shrink-0 items-center gap-1 font-medium text-blue-700 no-underline hover:underline dark:text-blue-300"
        >
          <span>Open live</span>
          <UiIcon name="external" :size="12" />
        </a>
      </div>
    </div>

    <div v-if="previewMode === 'draft'" class="flex min-h-0 flex-1 flex-col">
      <PreviewRenderedPage
        v-if="activePage && activeDoc"
        :doc="activeDoc"
        :page-id="activePage.id"
        :path="activePage.path"
        :device="viewport"
        :selectable="false"
        :gutter="viewport === 'desktop' ? 24 : 48"
      />
      <div v-else class="grid flex-1 place-items-center p-6 text-sm text-builder-muted">
        Select a page to preview.
      </div>
    </div>

    <div v-else class="flex min-h-0 flex-1 flex-col overflow-auto p-4 sm:p-6">
      <p v-if="liveLoading" class="m-auto text-sm text-builder-muted">Loading live version…</p>
      <div v-else-if="liveError" class="m-auto max-w-md rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200" role="alert">
        {{ liveError }}
      </div>
      <div
        v-else-if="!livePublished || !liveHtml"
        class="m-auto max-w-sm rounded-2xl border border-builder-line bg-builder-paper p-6 text-center shadow-xs"
        data-testid="live-unpublished-state"
      >
        <p class="m-0 text-sm font-semibold text-builder-ink">This page isn't live yet.</p>
        <p class="mt-1.5 mb-0 text-xs text-builder-muted">Click Publish when you're ready.</p>
      </div>
      <div
        v-else
        class="mx-auto flex h-full w-full flex-1 overflow-hidden bg-white transition-[max-width] duration-200"
        :class="liveFrameWidthClass"
      >
        <iframe
          ref="liveFrame"
          :srcdoc="liveHtml"
          sandbox="allow-same-origin"
          title="Live published page preview"
          class="block h-full w-full border-0 bg-white"
          data-testid="live-preview-iframe"
          @load="onLiveFrameLoad"
        />
      </div>
    </div>
  </section>
</template>
