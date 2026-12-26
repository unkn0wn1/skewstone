<script setup lang="ts">
import { currentSiteSlug } from '../utils/site-scope'
import { showSiteSwitcher, siteHomePath } from '../utils/site-switcher'
import { writeWorkspaceMode } from '../utils/workspace-mode'

definePageMeta({ layout: 'publisher' })

const route = useRoute()
const router = useRouter()
const { user, site, sites, alias, landing, logout } = useSession()
const capabilities = useCapabilities()
const workspace = usePublisherWorkspace({ canEdit: () => capabilities.can('page.edit') })
const mobileTab = ref<'chat' | 'preview'>('chat')

const chat = usePublisherChat({
  pageId: workspace.activePageId,
  onPageMutated: async () => {
    await workspace.reloadActivePage()
  },
  onTurnCompleted: async (label, opIds) => {
    workspace.recordAiTurn(label, opIds)
    await workspace.reloadActivePage()
    await workspace.refreshPagesList()
  },
})

const currentSlug = computed(() => currentSiteSlug(route.path))
const currentSiteId = computed(() => {
  if (currentSlug.value) return sites.value.find((s) => s.slug === currentSlug.value)?.id ?? ''
  if (!showSiteSwitcher(sites.value.length)) return sites.value[0]?.id ?? ''
  const slug = alias.value ?? landing.value
  return sites.value.find((s) => s.slug === slug)?.id ?? sites.value.find((s) => s.legacy)?.id ?? ''
})

function switchSite(siteId: string) {
  const next = sites.value.find((s) => s.id === siteId)
  if (next) window.location.assign(siteHomePath(sites.value.length, next, 'publisher'))
}

async function onSelectPage(pageId: string) {
  await workspace.selectPage(pageId)
  await router.replace({ query: { ...route.query, page: pageId } })
}

function switchToClassicAdmin() {
  writeWorkspaceMode('classic')
  const pageId = workspace.activePageId.value
  void navigateTo(pageId ? `/pages/${pageId}` : '/pages')
}

onMounted(async () => {
  const preferredId = typeof route.query.page === 'string' ? route.query.page : null
  await chat.refreshStatus()
  await workspace.loadPages(preferredId)
})
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <PublisherTopBar
      :site-name="site?.name ?? 'Skewstone'"
      :sites="sites"
      :current-site-id="currentSiteId"
      :pages="workspace.pages.value"
      :active-page="workspace.activePage.value"
      :active-page-id="workspace.activePageId.value"
      :preview-mode="workspace.previewMode.value"
      :viewport="workspace.viewport.value"
      :can-edit="capabilities.can('page.edit')"
      :can-undo="workspace.canUndo.value"
      :undoing="workspace.undoing.value"
      :can-publish="workspace.canPublishPage.value"
      :publishing="workspace.publishing.value"
      :streaming="chat.streaming.value"
      :user="user"
      @switch-site="switchSite"
      @select-page="onSelectPage"
      @update:preview-mode="workspace.setPreviewMode"
      @update:viewport="workspace.viewport.value = $event"
      @undo="workspace.undoLastChange"
      @publish="workspace.publishPage(false)"
      @switch-classic="switchToClassicAdmin"
      @logout="logout"
    />

    <div
      v-if="workspace.publishNotice.value || workspace.undoError.value || workspace.workspaceError.value || (workspace.publishError.value && !workspace.showPublishModal.value)"
      class="flex items-center justify-between gap-3 border-b px-4 py-2 text-xs font-medium"
      :class="workspace.undoError.value || workspace.workspaceError.value || workspace.publishError.value ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/70 dark:text-red-200' : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200'"
      role="status"
    >
      <span>{{ workspace.undoError.value || workspace.workspaceError.value || workspace.publishError.value || workspace.publishNotice.value }}</span>
    </div>

    <div v-if="workspace.pagesLoading.value" class="grid flex-1 place-items-center p-6 text-sm text-builder-muted">
      Loading workspace…
    </div>

    <div v-else-if="workspace.pages.value.length === 0" class="grid flex-1 place-items-center p-6">
      <div class="max-w-sm rounded-2xl border border-builder-line bg-builder-paper p-6 text-center shadow-xs">
        <h1 class="m-0 text-lg font-semibold text-builder-ink">No pages yet</h1>
        <p class="mt-2 mb-4 text-sm text-builder-muted">Create your first page to start editing and publishing with AI.</p>
        <button
          v-if="capabilities.can('page.edit')"
          type="button"
          class="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
          :disabled="workspace.creatingPage.value"
          @click="workspace.createFirstPage('Home')"
        >
          {{ workspace.creatingPage.value ? 'Creating…' : 'Create a page' }}
        </button>
      </div>
    </div>

    <template v-else>
      <div class="flex shrink-0 border-b border-builder-line bg-builder-paper lg:hidden" role="tablist" aria-label="Workspace view" data-testid="publisher-mobile-tabs">
        <button
          type="button"
          role="tab"
          :aria-selected="mobileTab === 'chat'"
          class="flex-1 py-2.5 text-center text-xs font-semibold transition"
          :class="mobileTab === 'chat' ? 'border-b-2 border-blue-600 text-blue-700 dark:text-blue-300' : 'text-builder-muted'"
          @click="mobileTab = 'chat'"
        >
          Chat
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="mobileTab === 'preview'"
          class="flex-1 py-2.5 text-center text-xs font-semibold transition"
          :class="mobileTab === 'preview' ? 'border-b-2 border-blue-600 text-blue-700 dark:text-blue-300' : 'text-builder-muted'"
          @click="mobileTab = 'preview'"
        >
          Preview
        </button>
      </div>

      <div class="flex min-h-0 flex-1 overflow-hidden">
        <PublisherChatPane
          :class="mobileTab === 'chat' ? 'flex' : 'hidden lg:flex'"
          :active-page="workspace.activePage.value"
          :ai-available="chat.available.value"
          :ai-message="chat.status.value?.message ?? null"
          :state="chat.state.value"
          :streaming="chat.streaming.value"
          :lines="chat.lines.value"
          :needs-you="chat.needsYou.value"
          :draft="chat.draft.value"
          :error="chat.error.value"
          :can-manage-settings="capabilities.can('settings.manage')"
          @update:draft="chat.draft.value = $event"
          @send="chat.send"
          @stop="chat.stop"
        />

        <PublisherPreviewPane
          :class="mobileTab === 'preview' ? 'flex' : 'hidden lg:flex'"
          :active-page="workspace.activePage.value"
          :active-doc="workspace.activeDoc.value"
          :preview-mode="workspace.previewMode.value"
          :viewport="workspace.viewport.value"
          :live-html="workspace.liveHtml.value"
          :live-published="workspace.livePublished.value"
          :live-loading="workspace.liveLoading.value"
          :live-error="workspace.liveError.value"
          :primary-domain="site?.primaryDomain ?? null"
          @update:preview-mode="workspace.setPreviewMode"
          @update:viewport="workspace.viewport.value = $event"
        />
      </div>
    </template>

    <PublisherPublishModal
      v-if="workspace.showPublishModal.value"
      :issues="workspace.publishIssues.value"
      :error="workspace.publishError.value"
      :override-reason="workspace.overrideReason.value"
      :publishing="workspace.publishing.value"
      @update:override-reason="workspace.overrideReason.value = $event"
      @confirm="workspace.publishPage(true)"
      @close="workspace.closePublishModal"
    />
  </div>
</template>
