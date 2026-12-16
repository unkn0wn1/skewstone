import { reactive, ref, shallowRef, type Ref, type ShallowRef } from 'vue'
import { api, ApiError } from '../utils/api'
import { PageEditor, type EditorSnapshot, type OpsResult } from '../utils/page-editor'
import type { PageDoc } from '#shared/page'
import type { WorkflowState } from '#shared/workflow'
import type { TemplateRules } from '#shared/templates'
import type { FieldIssue } from '#shared/issues'
import type { PageMeta } from '#shared/ops'
import type { PluginCatalogBlock } from '#shared/blocks/fields'
import type { PageAffordances } from '#shared/capabilities'
import { setComponentDefaults, setPluginCatalog } from '../utils/block-fields'

export interface PageEditorPagePayload {
  page: {
    id: string
    title: string
    path: string
    slug: string
    parentId: string | null
    template: string
    workflowState: WorkflowState
    publishedVersionId: string | null
    draftVersionId: string | null
    isSystem: boolean
  }
  doc: PageDoc
  revision: number
  template: { key: string; label: string; rules: TemplateRules | null }
  sampleContent: FieldIssue[]
  affordances: PageAffordances
}

const editorApi = {
  applyOps: (pageId: string, baseRevision: number, ops: Parameters<PageEditor['queue']>[0]) =>
    api<OpsResult>('/gui/pages/ops', { method: 'POST', body: { page_id: pageId, base_revision: baseRevision, ops, reason: 'Autosaved in the page editor' } }),
  undo: (pageId: string, opId: string) => api<OpsResult>('/gui/pages/undo', { method: 'POST', body: { page_id: pageId, op_id: opId, reason: 'Undone in the page editor' } }),
}

function snapshotOf(data: PageEditorPagePayload): EditorSnapshot {
  return {
    pageId: data.page.id,
    title: data.page.title,
    path: data.page.path,
    templateKey: data.template.key,
    templateLabel: data.template.label,
    state: data.page.workflowState,
    hasUnpublishedChanges: Boolean(data.page.publishedVersionId && data.page.draftVersionId !== data.page.publishedVersionId),
    doc: data.doc,
    revision: data.revision,
    meta: { slug: data.page.slug, parentId: data.page.parentId } satisfies PageMeta,
    rules: data.template.rules,
  }
}

interface Screen {
  id: () => string
  editor: ShallowRef<PageEditor | null>
  error: Ref<string>
  catalogWarning: Ref<string>
  loading: Ref<boolean>
  affordances: Ref<PageAffordances | null>
  sampleContent: Ref<FieldIssue[]>
}

async function loadPage(screen: Screen, opts?: { quiet?: boolean }) {
  const { editor, error, catalogWarning, loading, affordances, sampleContent } = screen
  const quiet = opts?.quiet === true && editor.value != null
  if (!quiet) {
    loading.value = true
    error.value = ''
    editor.value?.dispose()
    editor.value = null
  }
  try {
    const data = await api<PageEditorPagePayload>(`/pages/${screen.id()}`)
    if (!quiet) {
      const catalog = await api<{ blocks: PluginCatalogBlock[]; defaults?: Record<string, Record<string, unknown>> }>('/plugins/catalog').catch(() => null)
      if (catalog) {
        setPluginCatalog(catalog.blocks)
        setComponentDefaults(catalog.defaults)
        catalogWarning.value = ''
      } else catalogWarning.value = 'Plugin sections could not be loaded.'
    }
    affordances.value = data.affordances
    sampleContent.value = data.sampleContent ?? []
    if (quiet && editor.value) {
      const snap = snapshotOf(data)
      editor.value.replaceFromServer({ doc: snap.doc, revision: snap.revision, meta: snap.meta, path: snap.path, title: snap.title, state: snap.state })
      editor.value.hasUnpublishedChanges = snap.hasUnpublishedChanges
      editor.value.undoStack = []
      editor.value.redoStack = []
      editor.value.pending = []
      error.value = ''
      return
    }
    const instance = new PageEditor(editorApi, snapshotOf(data), { storage: window.localStorage })
    // On a phone, show the page as a phone sees it rather than a desktop page scaled to a quarter.
    if (window.innerWidth < 768) instance.setDevice('mobile')
    editor.value = reactive(instance) as PageEditor
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "That page couldn't be opened."
  } finally {
    if (!quiet) loading.value = false
  }
}

export function usePageEditorPage(id: () => string) {
  const editor = shallowRef<PageEditor | null>(null)
  const error = ref('')
  const catalogWarning = ref('')
  const loading = ref(true)
  const affordances = ref<PageAffordances | null>(null)
  const sampleContent = ref<FieldIssue[]>([])
  const screen: Screen = { id, editor, error, catalogWarning, loading, affordances, sampleContent }
  return { editor, error, catalogWarning, loading, affordances, sampleContent, load: (opts?: { quiet?: boolean }) => loadPage(screen, opts) }
}
