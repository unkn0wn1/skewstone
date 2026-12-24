import { computed, ref, type Ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { cloneDraft } from '#shared/clone'
import type { PluginCatalogBlock } from '#shared/blocks/fields'
import type { TemplateRules } from '#shared/templates'
import type { WorkflowState } from '#shared/workflow'
import { setPluginCatalog } from '../utils/block-fields'
import { noticeFromPublishReply, publishWatchTimeoutMs } from '#shared/publish-status'
import { usePublishWatch, type PublishSnapshot, type PublishWatchResult } from './usePublishWatch'
import { useAutosave, type UseAutosaveReturn } from './useAutosave'

export interface TemplateRow {
  id: string
  key: string
  label: string
  workflowState: WorkflowState
  draftVersionId: string | null
  publishedVersionId: string | null
}

interface TemplateDetail {
  template: TemplateRow
  doc: TemplateRules
  revision: number
  review: { id: string } | null
}

interface TemplateSave {
  revision: number
  doc: TemplateRules
  reviewWithdrawn?: boolean
}

interface State {
  id: () => string
  canEdit: () => unknown
  askOverride: (message: string) => string | null
  loading: Ref<boolean>
  error: Ref<string>
  pack: Ref<TemplateRow | null>
  doc: Ref<TemplateRules | null>
  revision: Ref<number>
  review: Ref<{ id: string } | null>
  saveStatus: Ref<'saved' | 'saving' | 'error' | ''>
  edited: Ref<boolean>
  autosave: UseAutosaveReturn
  submitting: Ref<boolean>
  showSubmit: Ref<boolean>
  submitNote: Ref<string>
  publishNotice: Ref<string>
  afterPublish: (read: () => Promise<PublishSnapshot>, opts?: { timeoutMs?: number }) => Promise<PublishWatchResult>
}

async function loadTemplate(state: State, opts?: { quiet?: boolean }) {
  const { loading, error, pack, doc, revision, review, edited, id } = state
  if (!opts?.quiet) {
    loading.value = true
    error.value = ''
  }
  try {
    const [data, catalogRes] = await Promise.all([
      api<TemplateDetail>(`/templates/${id()}`),
      opts?.quiet ? Promise.resolve(null) : api<{ blocks: PluginCatalogBlock[] }>('/plugins/catalog').catch(() => null),
    ])
    if (!opts?.quiet) {
      if (catalogRes) setPluginCatalog(catalogRes.blocks)
      else error.value = 'Plugin sections could not be loaded.'
    }
    pack.value = data.template
    doc.value = data.doc
    revision.value = data.revision
    review.value = data.review
    edited.value = data.template.draftVersionId !== data.template.publishedVersionId
    state.autosave.reset()
  } catch (err) {
    if (opts?.quiet) throw err
    error.value = err instanceof ApiError ? err.message : 'Could not load this page type.'
  } finally {
    if (!opts?.quiet) loading.value = false
  }
}

function createTemplateAutosave(state: State): UseAutosaveReturn {
  const { doc, canEdit, saveStatus, error, revision, edited, pack, review, id } = state
  return useAutosave<TemplateSave>({
    delayMs: 400,
    canSave: () => Boolean(doc.value && canEdit()),
    save() {
      const sending = cloneDraft(doc.value!)
      saveStatus.value = 'saving'
      error.value = ''
      return api<TemplateSave>(`/templates/${id()}/ops`, {
        method: 'POST',
        body: { baseRevision: revision.value, ops: [{ op: 'replace', doc: sending }] },
      })
    },
    onSaved(result, { superseded }) {
      revision.value = result.revision
      edited.value = true
      if (pack.value) {
        pack.value.label = result.doc.label
        if (result.reviewWithdrawn) {
          pack.value.workflowState = pack.value.publishedVersionId ? 'published' : 'draft'
          review.value = null
        }
      }
      if (!superseded) {
        doc.value = result.doc
        saveStatus.value = 'saved'
      }
    },
    async onError(err) {
      saveStatus.value = 'error'
      error.value = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Could not save this page type.'
      if (err instanceof ApiError && err.code === 'conflict') await loadTemplate(state)
    },
  })
}

async function publishTemplate(state: State) {
  const { submitting, error, publishNotice, submitNote, showSubmit, pack, edited, afterPublish, askOverride, id } = state
  submitting.value = true
  error.value = ''
  publishNotice.value = ''
  try {
    await state.autosave.flush()
    const note = submitNote.value.trim() ? { note: submitNote.value.trim() } : {}
    let queued: unknown
    try {
      queued = await api(`/templates/${id()}/publish`, { method: 'POST', body: note })
    } catch (err) {
      // Checks stopped it. The owner may publish anyway with a reason (no-nanny, 7 Dec 2026).
      if (!(err instanceof ApiError) || err.code !== 'validation_failed') throw err
      const reason = askOverride(err.message)
      if (!reason || reason.trim().length < 5) throw err
      queued = await api(`/templates/${id()}/publish`, { method: 'POST', body: { ...note, overrideReason: reason.trim() } })
    }
    publishNotice.value = noticeFromPublishReply(queued)
    showSubmit.value = false
    submitNote.value = ''
    const result = await afterPublish(async () => {
      const data = await api<{ template: TemplateRow }>(`/templates/${id()}`)
      if (pack.value) {
        pack.value.workflowState = data.template.workflowState
        pack.value.publishedVersionId = data.template.publishedVersionId
        pack.value.draftVersionId = data.template.draftVersionId
        edited.value = data.template.draftVersionId !== data.template.publishedVersionId
      }
      return {
        workflowState: data.template.workflowState,
        hasUnpublishedChanges: data.template.draftVersionId !== data.template.publishedVersionId,
      }
    }, { timeoutMs: publishWatchTimeoutMs(queued) })
    if (!result.timedOut && result.workflowState !== 'approved') {
      publishNotice.value = result.workflowState === 'published' ? 'Live' : ''
      await loadTemplate(state, { quiet: true })
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Could not publish this.'
  } finally {
    submitting.value = false
  }
}

export function useTemplateEditor(id: () => string, canEdit: () => unknown, askOverride: (message: string) => string | null) {
  const loading = ref(true)
  const error = ref('')
  const pack = ref<TemplateRow | null>(null)
  const doc = ref<TemplateRules | null>(null)
  const revision = ref(0)
  const review = ref<{ id: string } | null>(null)
  const saveStatus = ref<'saved' | 'saving' | 'error' | ''>('')
  const edited = ref(false)
  const submitting = ref(false)
  const showSubmit = ref(false)
  const submitNote = ref('')
  const { notice: publishNotice, afterPublish } = usePublishWatch()
  const state: State = {
    id, canEdit, askOverride, loading, error, pack, doc, revision, review, saveStatus, edited,
    autosave: null as unknown as UseAutosaveReturn,
    submitting, showSubmit, submitNote, publishNotice, afterPublish,
  }
  state.autosave = createTemplateAutosave(state)
  const hasChanges = computed(() => edited.value || (!!pack.value && pack.value.draftVersionId !== pack.value.publishedVersionId))

  function queueSave() {
    if (!canEdit()) return
    state.autosave.schedule()
  }

  return {
    loading, error, pack, doc, review, saveStatus, submitting, showSubmit, submitNote, publishNotice, hasChanges, queueSave,
    load: (opts?: { quiet?: boolean }) => loadTemplate(state, opts),
    onSubmit: () => publishTemplate(state),
  }
}
