import { computed, onScopeDispose, ref, type Ref } from 'vue'
import type { FieldIssue } from '#shared/issues'
import type { PageDoc } from '#shared/page'
import { noticeFromPublishReply, publishWatchTimeoutMs } from '#shared/publish-status'
import { canPublish, type WorkflowState } from '#shared/workflow'
import { api, ApiError } from '../utils/api'
import type { Device } from '../utils/page-editor'
import { usePublishWatch } from './usePublishWatch'

export type PreviewMode = 'draft' | 'live'

export interface PublisherPageSummary {
  id: string
  title: string
  path: string
  template: string
  state: WorkflowState
  hasUnpublishedChanges: boolean
  updatedAt: string
}

export interface PublisherPageDetail {
  id: string
  title: string
  path: string
  slug: string
  parentId: string | null
  workflowState: WorkflowState
  draftVersionId: string | null
  publishedVersionId: string | null
  hasUnpublishedChanges: boolean
}

export interface PublisherUndoTurn {
  label: string
  opIds: string[]
}

export interface PublisherWorkspaceOptions {
  canEdit?: () => boolean
}

interface GetPagePayload {
  doc: PageDoc
  revision: number
  template?: { key?: string }
  page: Omit<PublisherPageDetail, 'hasUnpublishedChanges'>
}

interface WorkspaceState {
  disposed: { value: boolean }
  pages: Ref<PublisherPageSummary[]>
  pagesLoading: Ref<boolean>
  pageLoading: Ref<boolean>
  activePageId: Ref<string | null>
  activePage: Ref<PublisherPageDetail | null>
  activeDoc: Ref<PageDoc | null>
  workspaceError: Ref<string>
  previewMode: Ref<PreviewMode>
  liveHtml: Ref<string | null>
  livePublished: Ref<boolean>
  liveLoading: Ref<boolean>
  liveError: Ref<string>
  turnUndoStack: Ref<PublisherUndoTurn[]>
  undoing: Ref<boolean>
  undoError: Ref<string>
  publishing: Ref<boolean>
  publishNotice: Ref<string>
  publishError: Ref<string>
  publishIssues: Ref<FieldIssue[]>
  canPublishAnyway: Ref<boolean>
  overrideReason: Ref<string>
  creatingPage: Ref<boolean>
}

function toPageDetail(page: Omit<PublisherPageDetail, 'hasUnpublishedChanges'>): PublisherPageDetail {
  return {
    ...page,
    hasUnpublishedChanges: Boolean(page.publishedVersionId && page.draftVersionId !== page.publishedVersionId),
  }
}

function toPageSummary(detail: PublisherPageDetail, templateKey = 'standard'): PublisherPageSummary {
  return {
    id: detail.id,
    title: detail.title,
    path: detail.path,
    template: templateKey,
    state: detail.workflowState,
    hasUnpublishedChanges: detail.hasUnpublishedChanges,
    updatedAt: '',
  }
}

function chooseInitialPageId(items: PublisherPageSummary[], preferredId?: string | null): string | null {
  if (preferredId && preferredId.trim()) return preferredId.trim()
  const home = items.find((item) => item.path === '/')
  return home?.id ?? items[0]?.id ?? null
}

function ensurePageInSelector(ws: WorkspaceState, detail: PublisherPageDetail, templateKey?: string) {
  const index = ws.pages.value.findIndex((p) => p.id === detail.id)
  if (index === -1) {
    ws.pages.value = [...ws.pages.value, toPageSummary(detail, templateKey)]
    return
  }
  const existing = ws.pages.value[index]!
  ws.pages.value[index] = {
    ...existing,
    title: detail.title,
    path: detail.path,
    state: detail.workflowState,
    hasUnpublishedChanges: detail.hasUnpublishedChanges,
  }
}

async function fetchLivePreview(ws: WorkspaceState, pageId: string) {
  ws.liveLoading.value = true
  ws.liveError.value = ''
  try {
    const data = await api<{ html: string | null; published: boolean }>('/preview/render', {
      method: 'POST',
      body: { mode: 'live', pageId },
    })
    if (ws.disposed.value || ws.activePageId.value !== pageId) return
    ws.liveHtml.value = data.html
    ws.livePublished.value = data.published
  } catch (err) {
    if (ws.disposed.value) return
    ws.liveError.value = err instanceof ApiError ? err.message : 'Could not load the live preview.'
  } finally {
    if (!ws.disposed.value) ws.liveLoading.value = false
  }
}

async function fetchActivePage(ws: WorkspaceState, pageId: string): Promise<'ok' | 'not_found' | 'error'> {
  ws.pageLoading.value = true
  ws.workspaceError.value = ''
  try {
    const data = await api<GetPagePayload>(`/pages/${pageId}`)
    if (ws.disposed.value || ws.activePageId.value !== pageId) return 'ok'
    const detail = toPageDetail(data.page)
    ws.activePage.value = detail
    ws.activeDoc.value = data.doc
    ensurePageInSelector(ws, detail, data.template?.key)
    if (ws.previewMode.value === 'live') void fetchLivePreview(ws, pageId)
    return 'ok'
  } catch (err) {
    if (ws.disposed.value) return 'error'
    if (err instanceof ApiError && err.status === 404) {
      ws.workspaceError.value = err.message
      return 'not_found'
    }
    ws.workspaceError.value = err instanceof ApiError ? err.message : 'Could not load that page.'
    return 'error'
  } finally {
    if (!ws.disposed.value) ws.pageLoading.value = false
  }
}

async function fetchPagesList(ws: WorkspaceState): Promise<PublisherPageSummary[]> {
  const data = await api<{ items: PublisherPageSummary[] }>('/pages?pageSize=100')
  if (!ws.disposed.value) {
    const active = ws.activePage.value
    const items = data.items
    if (active && !items.some((item) => item.id === active.id)) {
      ws.pages.value = [...items, toPageSummary(active)]
    } else {
      ws.pages.value = items
    }
  }
  return data.items
}

async function selectWorkspacePage(ws: WorkspaceState, pageId: string): Promise<'ok' | 'not_found' | 'error'> {
  if (!pageId) return 'error'
  ws.turnUndoStack.value = []
  ws.undoError.value = ''
  ws.publishNotice.value = ''
  ws.publishError.value = ''
  ws.publishIssues.value = []
  ws.canPublishAnyway.value = false
  ws.liveHtml.value = null
  ws.livePublished.value = false
  ws.liveError.value = ''
  ws.activePageId.value = pageId
  return await fetchActivePage(ws, pageId)
}

async function loadWorkspacePages(ws: WorkspaceState, preferredId?: string | null) {
  ws.pagesLoading.value = true
  ws.workspaceError.value = ''
  try {
    const items = await fetchPagesList(ws)
    const chosen = chooseInitialPageId(items, preferredId)
    if (!chosen) {
      ws.activePageId.value = null
      ws.activePage.value = null
      ws.activeDoc.value = null
      return
    }
    const status = await selectWorkspacePage(ws, chosen)
    if (status === 'not_found' && preferredId && !items.some((item) => item.id === chosen)) {
      const fallback = chooseInitialPageId(items, null)
      if (fallback) {
        ws.workspaceError.value = ''
        await selectWorkspacePage(ws, fallback)
      } else {
        ws.activePageId.value = null
        ws.activePage.value = null
        ws.activeDoc.value = null
      }
    }
  } catch (err) {
    ws.workspaceError.value = err instanceof ApiError ? err.message : 'Could not load pages.'
  } finally {
    ws.pagesLoading.value = false
  }
}

async function runUndo(ws: WorkspaceState) {
  const pageId = ws.activePageId.value
  const stack = ws.turnUndoStack.value
  if (!pageId || ws.undoing.value || stack.length === 0) return
  ws.undoing.value = true
  ws.undoError.value = ''
  let anyUndone = false
  try {
    const topIndex = stack.length - 1
    const turn = stack[topIndex]
    if (!turn || turn.opIds.length === 0) {
      stack.pop()
      return
    }
    for (let i = turn.opIds.length - 1; i >= 0; i--) {
      const opId = turn.opIds[i]!
      await api('/gui/pages/undo', {
        method: 'POST',
        body: { page_id: pageId, op_id: opId, reason: 'Undone in Publisher Mode' },
      })
      anyUndone = true
      stack[topIndex] = { ...turn, opIds: turn.opIds.slice(0, i) }
    }
    stack.pop()
    await fetchActivePage(ws, pageId)
    await fetchPagesList(ws)
  } catch (err) {
    ws.undoError.value = err instanceof ApiError ? err.message : 'Could not undo the last change.'
    await fetchActivePage(ws, pageId)
    if (anyUndone) await fetchPagesList(ws)
  } finally {
    if (!ws.disposed.value) ws.undoing.value = false
  }
}

async function runPublish(
  ws: WorkspaceState,
  afterPublish: ReturnType<typeof usePublishWatch>['afterPublish'],
  anyway: boolean,
) {
  const pageId = ws.activePageId.value
  if (!pageId || ws.publishing.value) return
  if (anyway && ws.overrideReason.value.trim().length < 5) {
    ws.publishError.value = 'Say briefly why you are publishing anyway (at least 5 characters).'
    return
  }
  ws.publishError.value = ''
  ws.publishIssues.value = []
  ws.canPublishAnyway.value = false
  ws.publishNotice.value = ''
  ws.publishing.value = true
  try {
    const body = anyway ? { overrideReason: ws.overrideReason.value.trim() } : {}
    const queued = await api(`/pages/${pageId}/publish`, { method: 'POST', body })
    ws.publishNotice.value = noticeFromPublishReply(queued)
    ws.overrideReason.value = ''
    const result = await afterPublish(
      async () => {
        const data = await api<GetPagePayload>(`/pages/${pageId}`)
        const detail = toPageDetail(data.page)
        if (!ws.disposed.value && ws.activePageId.value === pageId) {
          ws.activePage.value = detail
          ws.activeDoc.value = data.doc
        }
        return { workflowState: detail.workflowState, hasUnpublishedChanges: detail.hasUnpublishedChanges }
      },
      { timeoutMs: publishWatchTimeoutMs(queued) },
    )
    if (!ws.disposed.value && !result.timedOut && result.workflowState !== 'approved') {
      ws.publishNotice.value = result.workflowState === 'published' ? 'Published live' : ''
      await fetchPagesList(ws)
      await fetchLivePreview(ws, pageId)
    }
  } catch (err) {
    if (err instanceof ApiError) {
      ws.publishError.value = err.message
      const fields = err.details.fields
      ws.publishIssues.value = Array.isArray(fields) ? (fields as FieldIssue[]) : []
      ws.canPublishAnyway.value = err.code === 'validation_failed' && ws.publishIssues.value.length > 0
    } else {
      ws.publishError.value = 'Could not publish this page.'
    }
  } finally {
    if (!ws.disposed.value) ws.publishing.value = false
  }
}

async function createInitialPage(ws: WorkspaceState, title: string) {
  if (ws.creatingPage.value) return
  ws.creatingPage.value = true
  ws.workspaceError.value = ''
  try {
    const made = await api<{ page: { id: string } }>('/pages', {
      method: 'POST',
      body: { title, template: 'standard' },
    })
    await loadWorkspacePages(ws, made.page.id)
  } catch (err) {
    ws.workspaceError.value = err instanceof ApiError ? err.message : 'Could not create a page.'
  } finally {
    ws.creatingPage.value = false
  }
}

function createWorkspaceState(publishNotice: Ref<string>): WorkspaceState {
  return {
    disposed: { value: false },
    pages: ref<PublisherPageSummary[]>([]),
    pagesLoading: ref(true),
    pageLoading: ref(false),
    activePageId: ref<string | null>(null),
    activePage: ref<PublisherPageDetail | null>(null),
    activeDoc: ref<PageDoc | null>(null),
    workspaceError: ref(''),
    previewMode: ref<PreviewMode>('draft'),
    liveHtml: ref<string | null>(null),
    livePublished: ref(false),
    liveLoading: ref(false),
    liveError: ref(''),
    turnUndoStack: ref<PublisherUndoTurn[]>([]),
    undoing: ref(false),
    undoError: ref(''),
    publishing: ref(false),
    publishNotice,
    publishError: ref(''),
    publishIssues: ref<FieldIssue[]>([]),
    canPublishAnyway: ref(false),
    overrideReason: ref(''),
    creatingPage: ref(false),
  }
}

export function usePublisherWorkspace(opts: PublisherWorkspaceOptions = {}) {
  const { notice: publishNotice, afterPublish } = usePublishWatch()
  const ws = createWorkspaceState(publishNotice)
  const viewport = ref<Device>('desktop')

  onScopeDispose(() => {
    ws.disposed.value = true
  })

  const canUndo = computed(() => (opts.canEdit ? opts.canEdit() : true) && !ws.undoing.value && ws.turnUndoStack.value.length > 0)
  const canPublishPage = computed(() => {
    const page = ws.activePage.value
    if (!page || ws.publishing.value || !canPublish(page.workflowState)) return false
    return page.workflowState !== 'published' || page.hasUnpublishedChanges
  })
  const showPublishModal = computed(() => ws.canPublishAnyway.value && ws.publishIssues.value.length > 0)

  const recordAiTurn = (label: string, opIds: string[]) => {
    if (opIds.length > 0) ws.turnUndoStack.value.push({ label, opIds: [...opIds] })
  }

  return {
    ...ws,
    viewport,
    canUndo,
    canPublishPage,
    showPublishModal,
    loadPages: (preferredId?: string | null) => loadWorkspacePages(ws, preferredId),
    selectPage: (pageId: string) => selectWorkspacePage(ws, pageId).then(() => undefined),
    reloadActivePage: () => (ws.activePageId.value ? fetchActivePage(ws, ws.activePageId.value).then(() => undefined) : Promise.resolve()),
    refreshPagesList: () => fetchPagesList(ws).then(() => undefined, () => undefined),
    setPreviewMode: (mode: PreviewMode) => {
      ws.previewMode.value = mode
      if (mode === 'live' && ws.activePageId.value) void fetchLivePreview(ws, ws.activePageId.value)
    },
    recordAiTurn,
    recordTurnUndo: recordAiTurn,
    undoLastChange: () => runUndo(ws),
    publishPage: (anyway = false) => runPublish(ws, afterPublish, anyway),
    closePublishModal: () => {
      ws.publishIssues.value = []
      ws.canPublishAnyway.value = false
      ws.publishError.value = ''
      ws.overrideReason.value = ''
    },
    createFirstPage: (title = 'Home') => createInitialPage(ws, title),
  }
}
