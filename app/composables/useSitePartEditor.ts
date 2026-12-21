import type { PluginCatalogChrome } from '#shared/blocks/fields'
import { api, ApiError } from '../utils/api'
import { canPublish as stateAllowsSubmit } from '#shared/workflow'
import type { BannerDoc, SitePartDoc } from '#shared/site-parts'
import type { FieldIssue } from '#shared/issues'
import { sitePartSaveReason, type PageOption, type SitePartDetail, type SitePartListItem } from '../utils/site-parts'
import { cloneDraft } from '#shared/clone'
import { useCapabilities } from './useCapabilities'
import { noticeFromPublishReply, publishWatchTimeoutMs } from '#shared/publish-status'
import { usePublishWatch } from './usePublishWatch'

export type PartSaveStatus = 'saved' | 'saving' | 'error' | 'conflict'

export function useSitePartEditor(id: MaybeRefOrGetter<string>) {
  const capabilities = useCapabilities()
  const detail = ref<SitePartDetail | null>(null)
  const doc = ref<SitePartDoc | null>(null)
  const revision = ref(0)
  const saveStatus = ref<PartSaveStatus>('saved')
  const error = ref('')
  const warnings = ref<FieldIssue[]>([])
  const conflict = ref<{ message: string; current: { revision: number; doc: SitePartDoc } } | null>(null)
  const submitting = ref(false)
  const dirty = ref(false)
  const { notice: publishNotice, afterPublish } = usePublishWatch()
  let timer: ReturnType<typeof setTimeout> | null = null
  let inflight: Promise<void> | null = null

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

  async function load() {
    error.value = ''
    const data = await api<SitePartDetail>(`/site-parts/${toValue(id)}`)
    detail.value = data
    doc.value = cloneDraft(data.doc)
    revision.value = data.revision
    warnings.value = data.checks.warnings
    dirty.value = false
    conflict.value = null
    saveStatus.value = 'saved'
  }

  function scheduleSave() {
    if (!doc.value || conflict.value) return
    dirty.value = true
    saveStatus.value = 'saving'
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      void flush(true)
    }, 600)
  }

  async function flush(autosave = false) {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (inflight) await inflight
    if (!doc.value || conflict.value || !dirty.value) return
    const base = revision.value
    saveStatus.value = 'saving'
    error.value = ''
    inflight = (async () => {
      try {
        const sending = cloneDraft(doc.value)
        const result = await api<{ revision: number; doc: SitePartDoc; warnings: FieldIssue[]; reviewWithdrawn?: boolean }>(`/site-parts/${toValue(id)}/ops`, {
          method: 'POST',
          body: { base_revision: base, ops: [{ op: 'replace', doc: sending }], reason: sitePartSaveReason(part.value?.kind ?? 'part', part.value?.label, autosave) },
        })
        revision.value = result.revision
        warnings.value = result.warnings ?? []
        if (detail.value) {
          detail.value.part.draftRevision = result.revision
          if (result.reviewWithdrawn) detail.value.part.workflowState = detail.value.part.publishedVersionId ? 'published' : 'draft'
        }
        dirty.value = false
        saveStatus.value = 'saved'
      } catch (err) {
        if (err instanceof ApiError && err.code === 'conflict') {
          const current = (err.details as { current?: { revision: number; doc: SitePartDoc } }).current
          if (current) {
            conflict.value = { message: err.message, current }
            saveStatus.value = 'conflict'
            return
          }
        }
        error.value = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Could not save this change.'
        saveStatus.value = 'error'
      } finally {
        inflight = null
      }
    })()
    await inflight
  }

  function keepMine() {
    if (!conflict.value) return
    revision.value = conflict.value.current.revision
    conflict.value = null
    dirty.value = true
    void flush()
  }

  function useTheirs() {
    if (!conflict.value) return
    doc.value = cloneDraft(conflict.value.current.doc)
    revision.value = conflict.value.current.revision
    conflict.value = null
    dirty.value = false
    saveStatus.value = 'saved'
  }

  async function submit(note?: string) {
    await flush()
    if (conflict.value || saveStatus.value === 'error') return
    submitting.value = true
    error.value = ''
    publishNotice.value = ''
    try {
      const queued = await api(`/site-parts/${toValue(id)}/publish`, { method: 'POST', body: note ? { note } : {} })
      publishNotice.value = noticeFromPublishReply(queued)
      const result = await afterPublish(async () => {
        const data = await api<SitePartDetail>(`/site-parts/${toValue(id)}`)
        if (detail.value) {
          detail.value.part.workflowState = data.part.workflowState
          detail.value.part.publishedVersionId = data.part.publishedVersionId
          detail.value.part.draftVersionId = data.part.draftVersionId
        }
        return {
          workflowState: data.part.workflowState,
          hasUnpublishedChanges: !!data.part.publishedVersionId && data.part.publishedVersionId !== data.part.draftVersionId,
        }
      }, { timeoutMs: publishWatchTimeoutMs(queued) })
      // One full read once the job has left `approved`, so the draft matches what went live.
      if (!result.timedOut && result.workflowState !== 'approved') {
        publishNotice.value = result.workflowState === 'published' ? 'Live' : ''
        await load()
      }
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not publish this.'
    } finally {
      submitting.value = false
    }
  }

  function patch(next: SitePartDoc) {
    doc.value = next
    scheduleSave()
  }

  onBeforeUnmount(() => {
    if (timer) clearTimeout(timer)
    void flush()
  })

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
