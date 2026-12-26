<script setup lang="ts">
import type { SessionSiteChoice, SessionUser } from '../../composables/useSession'
import type { PreviewMode, PublisherPageDetail, PublisherPageSummary } from '../../composables/usePublisherWorkspace'
import type { Device } from '../../utils/page-editor'
import { showSiteSwitcher } from '../../utils/site-switcher'

const props = defineProps<{
  siteName: string
  sites: SessionSiteChoice[]
  currentSiteId: string
  pages: PublisherPageSummary[]
  activePage: PublisherPageDetail | null
  activePageId: string | null
  previewMode: PreviewMode
  viewport: Device
  canEdit: boolean
  canUndo: boolean
  undoing: boolean
  canPublish: boolean
  publishing: boolean
  streaming: boolean
  user: SessionUser | null
}>()

const emit = defineEmits<{
  'switch-site': [siteId: string]
  'select-page': [pageId: string]
  'update:previewMode': [mode: PreviewMode]
  'update:viewport': [device: Device]
  undo: []
  publish: []
  'switch-classic': []
  logout: []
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

const initials = computed(() =>
  (props.user?.name ?? '?')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase(),
)

function onSiteChange(event: Event) {
  emit('switch-site', (event.target as HTMLSelectElement).value)
}

function onPageChange(event: Event) {
  emit('select-page', (event.target as HTMLSelectElement).value)
}
</script>

<template>
  <header class="z-20 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-builder-line bg-builder-paper/95 px-3 backdrop-blur">
    <div class="flex min-w-0 items-center gap-2.5">
      <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-blue-800 shadow-xs" :title="siteName">
        <svg width="18" height="18" viewBox="0 0 512 512" aria-hidden="true">
          <polygon points="154,132 374,132 332,248 112,248" fill="#ffffff" />
          <polygon points="180,264 400,264 358,380 138,380" fill="#93c5fd" />
        </svg>
      </span>

      <select
        v-if="showSiteSwitcher(sites.length)"
        :value="currentSiteId"
        aria-label="Switch site"
        class="max-w-36 truncate rounded-lg border border-builder-line bg-builder-paper px-2 py-1 text-xs font-semibold text-builder-ink focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        data-testid="publisher-site-select"
        @change="onSiteChange"
      >
        <option v-for="s in sites" :key="s.id" :value="s.id">{{ s.name }}</option>
      </select>

      <select
        v-if="pages.length > 0"
        :value="activePageId ?? ''"
        aria-label="Select page"
        class="max-w-44 truncate rounded-lg border border-builder-line bg-builder-paper px-2.5 py-1.5 text-sm font-medium text-builder-ink focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 sm:max-w-64"
        data-testid="publisher-page-select"
        @change="onPageChange"
      >
        <option v-for="p in pages" :key="p.id" :value="p.id">{{ p.title }} ({{ p.path }})</option>
      </select>
      <span v-else class="truncate text-sm font-semibold text-builder-ink">{{ siteName }}</span>

      <BuilderStatusBadge
        v-if="activePage"
        :state="activePage.workflowState"
        :has-unpublished-changes="activePage.hasUnpublishedChanges"
        class="hidden sm:inline-flex"
      />
    </div>

    <div class="hidden items-center gap-2 md:flex">
      <UiSegmented
        :model-value="previewMode"
        :options="modeOptions"
        label="Preview mode"
        data-testid="publisher-preview-mode"
        @update:model-value="emit('update:previewMode', $event)"
      />
      <UiSegmented
        :model-value="viewport"
        :options="viewportOptions"
        label="Preview viewport"
        compact
        data-testid="publisher-viewport"
        @update:model-value="emit('update:viewport', $event)"
      />
    </div>

    <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
      <button
        v-if="canEdit"
        type="button"
        class="inline-flex items-center gap-1.5 rounded-lg border border-builder-line bg-builder-paper px-2.5 py-1.5 text-xs font-medium text-builder-ink transition hover:bg-builder-wash disabled:cursor-not-allowed disabled:opacity-45"
        :disabled="!canUndo || undoing || streaming"
        :title="streaming ? 'Wait for the assistant to finish' : undefined"
        data-testid="publisher-undo"
        @click="emit('undo')"
      >
        <UiIcon name="back" :size="14" />
        <span class="hidden sm:inline">{{ undoing ? 'Undoing…' : 'Undo' }}</span>
      </button>

      <button
        v-if="canEdit"
        type="button"
        class="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45"
        :disabled="!canPublish || publishing || streaming"
        :title="streaming ? 'Wait for the assistant to finish' : undefined"
        data-testid="publisher-publish"
        @click="emit('publish')"
      >
        <span v-if="publishing" class="inline-block size-3 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
        <span>{{ publishing ? 'Publishing…' : 'Publish' }}</span>
      </button>

      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-lg border border-builder-line bg-builder-paper px-2.5 py-1.5 text-xs font-medium text-builder-ink transition hover:bg-builder-wash"
        data-testid="classic-admin-toggle"
        @click="emit('switch-classic')"
      >
        <UiIcon name="settings" :size="14" />
        <span class="hidden md:inline">Classic Admin</span>
      </button>

      <BuilderThemeToggle class="hidden xl:inline-flex" />

      <NuxtLink
        to="/account"
        class="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-[11px] font-semibold text-white no-underline"
        :title="user?.name ?? 'Account'"
      >
        {{ initials }}
      </NuxtLink>

      <button
        type="button"
        class="grid size-8 place-items-center rounded-lg text-builder-muted transition hover:bg-builder-wash hover:text-builder-ink"
        title="Sign out"
        aria-label="Sign out"
        @click="emit('logout')"
      >
        <UiIcon name="logout" :size="17" />
      </button>
    </div>
  </header>
</template>
