import { computed, ref, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue'
import type { PluginCatalogChrome } from '#shared/blocks/fields'
import { api, ApiError } from '../utils/api'
import { canPublish as stateAllowsSubmit } from '#shared/workflow'
import type { BannerDoc, SitePartDoc } from '#shared/site-parts'
import type { FieldIssue } from '#shared/issues'
import { sitePartSaveReason, type PageOption, type SitePartDetail, type SitePartListItem } from '../utils/site-parts'
import { cloneDraft } from '#shared/clone'
import { useCapabilities } from './useCapabilities'
import { noticeFromPublishReply, publishWatchTimeoutMs } from '#shared/publish-status'
import { usePublishWatch, type PublishSnapshot, type PublishWatchResult } from './usePublishWatch'
import { useAutosave } from './useAutosave'

export type PartSaveStatus = 'saved' | 'saving' | 'error' | 'conflict'

interface SitePartSaveReply {
  revision: number
  doc: SitePartDoc
  warnings: FieldIssue[]
  reviewWithdrawn?: boolean
}

interface SitePartConflict {
  message: string
  current: { revision: number; doc: SitePartDoc }
}

interface SitePartSubmitDeps {
  id: MaybeRefOrGetter<string>
  detail: Ref<SitePartDetail | null>
  conflict: Ref<SitePartConflict | null>
  saveStatus: Ref<PartSaveStatus>
  submitting: Ref<boolean>
  error: Ref<string>
  publishNotice: Ref<string>
  afterPublish: (read: () => Promise<PublishSnapshot>, opts?: { timeoutMs?: number }) => Promise<PublishWatchResult>
  flush: () => Promise<void>
  load: () => Promise<void>
}

async function submitSitePart(deps: SitePartSubmitDeps, note?: string) {
  await deps.flush()
  if (deps.conflict.value || deps.saveStatus.value === 'error') return
  deps.submitting.value = true
  deps.error.value = ''
  deps.publishNotice.value = ''
  try {
    const queued = await api(`/site-parts/${toValue(deps.id)}/publish`, { method: 'POST', body: note ? { note } : {} })
    deps.publishNotice.value = noticeFromPublishReply(queued)
    const result = await deps.afterPublish(async () => {
      const data = await api<SitePartDetail>(`/site-parts/${toValue(deps.id)}`)
      if (deps.detail.value) {
        deps.detail.value.part.workflowState = data.part.workflowState
        deps.detail.value.part.publishedVersionId = data.part.publishedVersionId
        deps.detail.value.part.draftVersionId = data.part.draftVersionId
      }
      return {
        workflowState: data.part.workflowState,
        hasUnpublishedChanges: !!data.part.publishedVersionId && data.part.publishedVersionId !== data.part.draftVersionId,
      }
    }, { timeoutMs: publishWatchTimeoutMs(queued) })
    // One full read once the job has left `approved`, so the draft matches what went live.
    if (!result.timedOut && result.workflowState !== 'approved') {
      deps.publishNotice.value = result.workflowState === 'published' ? 'Live' : ''
      await deps.load()
    }
  } catch (err) {
    deps.error.value = err instanceof ApiError ? err.message : 'Could not publish this.'
  } finally {
    deps.submitting.value = false
  }
}

interface SitePartAutosaveDeps {
  id: MaybeRefOrGetter<string>
  detail: Ref<SitePartDetail | null>
  part: Ref<SitePartDetail['part'] | null>
  doc: Ref<SitePartDoc | null>
  revision: Ref<number>
  warnings: Ref<FieldIssue[]>
  conflict: Ref<SitePartConflict | null>
  saveStatus: Ref<PartSaveStatus>
  error: Ref<string>
}

function createSitePartAutosave(deps: SitePartAutosaveDeps) {
  return useAutosave<SitePartSaveReply>({
    delayMs: 600,
    canSave: () => Boolean(deps.doc.value && !deps.conflict.value),
    save({ autosave: isAutosave }) {
      const sending = cloneDraft(deps.doc.value!)
      const base = deps.revision.value
      deps.saveStatus.value = 'saving'
      deps.error.value = ''
      return api<SitePartSaveReply>(`/site-parts/${toValue(deps.id)}/ops`, {
        method: 'POST',
        body: { base_revision: base, ops: [{ op: 'replace', doc: sending }], reason: sitePartSaveReason(deps.part.value?.kind ?? 'part', deps.part.value?.label, isAutosave) },
      })
    },
    onSaved(result, { superseded }) {
      deps.revision.value = result.revision
      deps.warnings.value = result.warnings ?? []
      if (deps.detail.value) {
        deps.detail.value.part.draftRevision = result.revision
        if (result.reviewWithdrawn) deps.detail.value.part.workflowState = deps.detail.value.part.publishedVersionId ? 'published' : 'draft'
      }
      if (!superseded) deps.saveStatus.value = 'saved'
    },
    onError(err) {
      if (err instanceof ApiError && err.code === 'conflict') {
        const current = (err.details as { current?: { revision: number; doc: SitePartDoc } }).current
        if (current) {
          deps.conflict.value = { message: err.message, current }
          deps.saveStatus.value = 'conflict'
          return
        }
      }
      deps.error.value = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Could not save this change.'
      deps.saveStatus.value = 'error'
    },
  })
}

export function useSitePartEditor(id: MaybeRefOrGetter<string>) {
  const capabilities = useCapabilities()
  const detail = ref<SitePartDetail | null>(null)
  const doc = ref<SitePartDoc | null>(null)
  const revision = ref(0)
  const saveStatus = ref<PartSaveStatus>('saved')
  const error = ref('')
  const warnings = ref<FieldIssue[]>([])
  const conflict = ref<SitePartConflict | null>(null)
  const submitting = ref(false)
  const { notice: publishNotice, afterPublish } = usePublishWatch()

  const part = computed(() => detail.value?.part ?? null)
  const hasUnpublishedChanges = computed(() => {
    const p = part.value
    return !!p && !!p.publishedVersionId && p.publishedVersionId !== p.draftVersionId
  })
  const canSubmitNow = computed(() => {
    const p = part.value
    if (!p || !doc.value) return false
    if (!stateAllowsSubmit(p.workflowState)) return false
    return p.draftVersionId !== p.publishedVersionId
  })
  const autosave = createSitePartAutosave({ id, detail, part, doc, revision, warnings, conflict, saveStatus, error })

  async function load() {
    error.value = ''
    const data = await api<SitePartDetail>(`/site-parts/${toValue(id)}`)
    detail.value = data
    doc.value = cloneDraft(data.doc)
    revision.value = data.revision
    warnings.value = data.checks.warnings
    autosave.reset()
    conflict.value = null
    saveStatus.value = 'saved'
  }

  const flush = (isAutosave = false) => autosave.flush({ autosave: isAutosave })
  const keepMine = () => {
    if (!conflict.value) return
    revision.value = conflict.value.current.revision
    conflict.value = null
    autosave.markDirty()
    void flush()
  }
  const useTheirs = () => {
    if (!conflict.value) return
    doc.value = cloneDraft(conflict.value.current.doc)
    revision.value = conflict.value.current.revision
    conflict.value = null
    autosave.reset()
    saveStatus.value = 'saved'
  }
  const patch = (next: SitePartDoc) => {
    doc.value = next
    if (!doc.value || conflict.value) return
    saveStatus.value = 'saving'
    autosave.schedule()
  }
  const submit = (note?: string) => submitSitePart({ id, detail, conflict, saveStatus, submitting, error, publishNotice, afterPublish, flush, load }, note)
  const canDesign = computed(() => capabilities.can('sitePart.edit'))
  const canContent = computed(() => capabilities.can('sitePart.content'))

  return { detail, part, doc, revision, saveStatus, error, warnings, conflict, submitting, publishNotice, hasUnpublishedChanges, canSubmitNow, canEdit: canDesign, canDesign, canContent, load, flush, patch, keepMine, useTheirs, submit }
}

/** The site-part screen: the draft being edited, the header's top strip, and the page list the fields link to. */
export function useSitePartScreen() {
  const route = useRoute()
  const id = computed(() => String(route.params.id))
  const editor = useSitePartEditor(id)
  const stripId = ref('')
  const strip = useSitePartEditor(stripId)
  const loading = ref(true)
  const loadError = ref('')
  const pages = ref<PageOption[]>([])
  const parts = ref<SitePartListItem[]>([])
  const chromePlugins = ref<PluginCatalogChrome[]>([])
  const addingStrip = ref(false)

  async function load() {
    loading.value = true
    loadError.value = ''
    try {
      const [pageData, partData, catalog] = await Promise.all([
        api<{ items: PageOption[] }>('/pages?page=1&pageSize=100'),
        api<{ items: SitePartListItem[] }>('/site-parts'),
        api<{ chrome?: PluginCatalogChrome[] }>('/plugins/catalog'),
      ])
      pages.value = pageData.items
      parts.value = partData.items
      chromePlugins.value = catalog.chrome ?? []
      const me = partData.items.find((part) => part.id === id.value)
      const header = partData.items.find((part) => part.kind === 'header')
      if (me?.kind === 'banner' && header) {
        await navigateTo(`/site-parts/${header.id}?focus=strip`, { replace: true })
        return
      }
      await editor.load()
      const banner = partData.items.find((part) => part.kind === 'banner')
      if (editor.part.value?.kind === 'header' && banner) {
        stripId.value = banner.id
        await strip.load()
      } else stripId.value = ''
    } catch (err) {
      loadError.value = err instanceof ApiError ? err.message : 'Could not open this site part.'
    } finally {
      loading.value = false
    }
  }

  async function addStrip() {
    addingStrip.value = true
    try {
      const made = await api<{ id: string }>('/site-parts', { method: 'POST', body: { kind: 'banner', label: 'Top strip' } })
      parts.value = (await api<{ items: SitePartListItem[] }>('/site-parts')).items
      stripId.value = made.id
      await strip.load()
      if (strip.doc.value) strip.patch({ ...(strip.doc.value as BannerDoc), enabled: true, message: '' })
    } catch (err) {
      editor.error.value = err instanceof ApiError ? err.message : 'Could not add a top strip.'
    } finally {
      addingStrip.value = false
    }
  }

  watch(id, () => void load(), { immediate: true })

  return { id, editor, strip, stripId, loading, loadError, pages, parts, chromePlugins, addingStrip, canEdit: editor.canDesign, canDesign: editor.canDesign, canContent: editor.canContent, addStrip, load }
}
