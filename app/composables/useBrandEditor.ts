import { ref, type Ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { importKitPictures } from '../utils/kit-import'
import { cloneDraft } from '#shared/clone'
import { defaultBrandDoc, type BrandDoc } from '#shared/brand'
import type { FieldIssue } from '#shared/issues'
import type { WorkflowState } from '#shared/workflow'
import { mediaFileUrl, type MediaItem } from '../utils/media'
import { noticeFromPublishReply, publishWatchTimeoutMs } from '#shared/publish-status'
import { usePublishWatch, type PublishSnapshot, type PublishWatchResult } from './usePublishWatch'
import { useAutosave, type UseAutosaveReturn } from './useAutosave'

export interface BrandEditorPack {
  id: string
  workflowState: WorkflowState
  publishedVersionId: string | null
  draftVersionId: string | null
}

export interface BrandEditorKit {
  key: string
  label: string
  summary: string
  preview: { ink: string; paper: string; accent: string; accentInk: string }
}

export interface BrandEditorKitStyle {
  type: string
  defaults: Record<string, unknown>
}

interface BrandPayload {
  pack: BrandEditorPack
  doc: BrandDoc
  revision: number
  review: { id: string } | null
  checks: { warnings: FieldIssue[] }
}

interface BrandSave {
  revision: number
  doc: BrandDoc
  warnings?: FieldIssue[]
  reviewWithdrawn?: boolean
}

interface BrandRefresh {
  pack: BrandEditorPack | null
  review: { id: string } | null
  checks?: { warnings?: FieldIssue[] }
}

interface BrandKitLook {
  ready: boolean
  uploads: { key: string }[]
  edit_brand: { set: Record<string, unknown>; unset?: string[] }
  component_styles: BrandEditorKitStyle[]
}

interface State {
  canEdit: () => unknown
  pack: Ref<BrandEditorPack | null>
  doc: Ref<BrandDoc>
  revision: Ref<number>
  warnings: Ref<FieldIssue[]>
  saveStatus: Ref<'saved' | 'saving' | 'error'>
  error: Ref<string>
  loading: Ref<boolean>
  submitting: Ref<boolean>
  showSubmit: Ref<boolean>
  submitNote: Ref<string>
  logoPreview: Ref<string | null>
  logoDarkPreview: Ref<string | null>
  showKits: Ref<boolean>
  kits: Ref<BrandEditorKit[]>
  kitKey: Ref<string>
  kitApplying: Ref<boolean>
  kitUndo: Ref<BrandDoc | null>
  kitUndoLogo: Ref<string | null>
  kitDefaults: Ref<BrandEditorKitStyle[]>
  kitDefaultsNote: Ref<string>
  review: Ref<{ id: string } | null>
  withdrawnNotice: Ref<string>
  publishNotice: Ref<string>
  afterPublish: (read: () => Promise<PublishSnapshot>, opts?: { timeoutMs?: number }) => Promise<PublishWatchResult>
  autosave: UseAutosaveReturn
  pendingReason: string | null
  lastSaved: string
}

const REPLACE_BRAND = '/manage/brand/replace'
const AUTOSAVE_REASON = 'Autosaved the brand in Brand and Design'

function brandSnapshot(value: BrandDoc) {
  return JSON.stringify(cloneDraft(value))
}

function markClean(state: State, value: BrandDoc) {
  state.lastSaved = brandSnapshot(value)
  state.autosave.reset()
}

async function previewBrandMedia(id: string): Promise<string | null> {
  try {
    const item = await api<MediaItem & { preview?: string | null; renditions?: string[] }>(`/media/${id}`)
    const name = item.preview ?? item.renditions?.find((n) => n.endsWith('.svg') || n.endsWith('.webp')) ?? item.renditions?.[0]
    return name ? mediaFileUrl(id, name) : null
  } catch {
    return null
  }
}

async function loadBrandLogo(state: State, id: string) {
  state.logoPreview.value = await previewBrandMedia(id)
}

async function loadBrandLogoDark(state: State, id: string) {
  state.logoDarkPreview.value = await previewBrandMedia(id)
}

async function loadBrand(state: State, opts?: { quiet?: boolean }) {
  const { loading, error, doc, pack, revision, review, warnings, logoPreview, logoDarkPreview } = state
  if (!opts?.quiet) {
    loading.value = true
    error.value = ''
  }
  const prevLogo = doc.value.logoMediaId
  const prevLogoDark = doc.value.logoDarkMediaId
  try {
    const data = await api<BrandPayload>('/brand')
    pack.value = data.pack
    doc.value = data.doc
    revision.value = data.revision
    review.value = data.review
    warnings.value = data.checks.warnings
    markClean(state, data.doc)
    if (!opts?.quiet || data.doc.logoMediaId !== prevLogo) {
      if (data.doc.logoMediaId) await loadBrandLogo(state, data.doc.logoMediaId)
      else logoPreview.value = null
    }
    if (!opts?.quiet || data.doc.logoDarkMediaId !== prevLogoDark) {
      if (data.doc.logoDarkMediaId) await loadBrandLogoDark(state, data.doc.logoDarkMediaId)
      else logoDarkPreview.value = null
    }
  } catch (err) {
    if (opts?.quiet) throw err
    error.value = err instanceof ApiError ? err.message : 'Could not load the brand pack.'
  } finally {
    if (!opts?.quiet) loading.value = false
  }
}

function scheduleBrandSave(state: State) {
  if (!state.canEdit()) return
  state.saveStatus.value = 'saving'
  state.autosave.schedule()
}

function createBrandAutosave(state: State): UseAutosaveReturn {
  return useAutosave<{ result: BrandSave; sent: BrandDoc }>({
    delayMs: 600,
    canSave: () => {
      if (!state.canEdit()) {
        if (state.saveStatus.value === 'saving') state.saveStatus.value = 'saved'
        return false
      }
      return true
    },
    async save() {
      const reason = state.pendingReason ?? AUTOSAVE_REASON
      state.pendingReason = null
      const sent = cloneDraft(state.doc.value)
      state.saveStatus.value = 'saving'
      state.error.value = ''
      const result = await api<BrandSave>(REPLACE_BRAND, {
        method: 'POST',
        body: { base_revision: state.revision.value, doc: sent, reason },
      })
      return { result, sent }
    },
    async onSaved({ result, sent }, { superseded }) {
      state.revision.value = result.revision
      state.warnings.value = result.warnings ?? []
      state.lastSaved = brandSnapshot(sent)
      if (!superseded) state.saveStatus.value = 'saved'
      // Reload pack pointers so Submit knows there are changes, and so a
      // withdrawn review is reflected before we leave the page.
      const fresh = await api<BrandRefresh>('/brand')
      state.pack.value = fresh.pack
      state.review.value = fresh.review
      state.warnings.value = fresh.checks?.warnings ?? state.warnings.value
      if (result.reviewWithdrawn) {
        state.withdrawnNotice.value = 'The draft changed after a publish was started. Publish it again when you are ready.'
      }
    },
    onError(err) {
      state.error.value = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Could not save the brand pack.'
      state.saveStatus.value = 'error'
    },
  })
}

async function flushBrand(state: State, reason?: string) {
  if (reason) state.pendingReason = reason
  if (!state.autosave.dirty.value && state.lastSaved && brandSnapshot(state.doc.value) !== state.lastSaved) {
    state.autosave.markDirty()
  }
  await state.autosave.flush()
}

async function openBrandKits(state: State) {
  state.showKits.value = true
  state.error.value = ''
  if (state.kits.value.length) return
  try {
    const data = await api<{ kits: BrandEditorKit[] }>('/kits')
    state.kits.value = data.kits
    state.kitKey.value = data.kits[0]?.key ?? ''
  } catch (err) {
    state.error.value = err instanceof ApiError ? err.message : 'Could not load the kits.'
  }
}

async function applyBrandKit(state: State) {
  const { doc, logoPreview, error, kitKey, kitApplying, kitUndo, kitUndoLogo, kitDefaults, kitDefaultsNote, showKits, saveStatus } = state
  if (!kitKey.value || kitApplying.value) return
  kitApplying.value = true
  error.value = ''
  const previous = cloneDraft(doc.value)
  const previousLogo = logoPreview.value
  try {
    const first = await api<BrandKitLook>('/kits/get', { method: 'POST', body: { key: kitKey.value, part: 'look' } })
    const mediaIds = first.uploads.length ? await importKitPictures(kitKey.value, first.uploads.map((file) => file.key)) : {}
    const look = Object.keys(mediaIds).length
      ? await api<BrandKitLook>('/kits/get', { method: 'POST', body: { key: kitKey.value, part: 'look', media_ids: mediaIds } })
      : first
    if (!look.ready) {
      error.value = 'The kit still names a picture that is not in the library.'
      return
    }
    const next = cloneDraft(previous) as BrandDoc & Record<string, unknown>
    for (const field of look.edit_brand.unset ?? []) delete next[field]
    Object.assign(next, look.edit_brand.set)
    doc.value = next
    const logoId = typeof next.logoMediaId === 'string' ? next.logoMediaId : null
    logoPreview.value = logoId ? await previewBrandMedia(logoId) : previousLogo
    state.autosave.markDirty()
    await flushBrand(state, 'Applied a site kit in Brand and Design')
    if (saveStatus.value === 'error') {
      doc.value = previous
      logoPreview.value = previousLogo
      if (brandSnapshot(doc.value) === state.lastSaved) state.autosave.reset()
      return
    }
    kitUndo.value = previous
    kitUndoLogo.value = previousLogo
    kitDefaults.value = look.component_styles
    kitDefaultsNote.value = look.component_styles.length
      ? 'This kit sets layouts for new sections. Sections already on the site stay as they are.'
      : 'This kit does not set layouts for new sections.'
    showKits.value = false
  } catch (err) {
    doc.value = previous
    logoPreview.value = previousLogo
    error.value = err instanceof ApiError ? err.message : 'Could not load that kit.'
  } finally {
    kitApplying.value = false
  }
}

async function undoBrandKit(state: State) {
  if (!state.kitUndo.value) return
  const back = cloneDraft(state.kitUndo.value)
  const backLogo = state.kitUndoLogo.value
  const current = cloneDraft(state.doc.value)
  const currentLogo = state.logoPreview.value
  state.doc.value = back
  state.logoPreview.value = backLogo
  state.autosave.markDirty()
  await flushBrand(state, 'Undid a site kit in Brand and Design')
  if (state.saveStatus.value === 'error') {
    state.doc.value = current
    state.logoPreview.value = currentLogo
    if (brandSnapshot(state.doc.value) === state.lastSaved) state.autosave.reset()
    return
  }
  state.kitUndo.value = null
  state.kitDefaults.value = []
  state.kitDefaultsNote.value = ''
}

async function applyBrandKitDefaults(state: State) {
  state.error.value = ''
  try {
    for (const style of state.kitDefaults.value) {
      await api('/components', { method: 'PUT', body: { type: style.type, defaults: style.defaults } })
    }
    state.kitDefaults.value = []
    state.kitDefaultsNote.value = 'New sections will start with these layouts. Undo is in Agents, Changes.'
  } catch (err) {
    state.error.value = err instanceof ApiError ? err.message : 'Could not save those layouts.'
  }
}

async function publishBrand(state: State) {
  const { saveStatus, submitting, error, withdrawnNotice, publishNotice, submitNote, showSubmit, pack, afterPublish } = state
  await flushBrand(state)
  if (saveStatus.value === 'error') return
  submitting.value = true
  error.value = ''
  withdrawnNotice.value = ''
  publishNotice.value = ''
  try {
    const queued = await api('/brand/publish', { method: 'POST', body: submitNote.value.trim() ? { note: submitNote.value.trim() } : {} })
    publishNotice.value = noticeFromPublishReply(queued)
    showSubmit.value = false
    submitNote.value = ''
    const result = await afterPublish(async () => {
      const data = await api<BrandPayload>('/brand')
      if (pack.value) {
        pack.value.workflowState = data.pack.workflowState
        pack.value.publishedVersionId = data.pack.publishedVersionId
        pack.value.draftVersionId = data.pack.draftVersionId
      }
      return {
        workflowState: data.pack.workflowState,
        hasUnpublishedChanges: data.pack.draftVersionId !== data.pack.publishedVersionId,
      }
    }, { timeoutMs: publishWatchTimeoutMs(queued) })
    if (!result.timedOut && result.workflowState !== 'approved') {
      publishNotice.value = result.workflowState === 'published' ? 'Live' : ''
      await loadBrand(state, { quiet: true })
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Could not publish this.'
  } finally {
    submitting.value = false
  }
}

export function useBrandEditor(canEdit: () => unknown) {
  const pack = ref<BrandEditorPack | null>(null)
  const doc = ref<BrandDoc>(defaultBrandDoc())
  const revision = ref(0)
  const warnings = ref<FieldIssue[]>([])
  const saveStatus = ref<'saved' | 'saving' | 'error'>('saved')
  const error = ref('')
  const loading = ref(true)
  const submitting = ref(false)
  const showSubmit = ref(false)
  const submitNote = ref('')
  const logoPreview = ref<string | null>(null)
  const logoDarkPreview = ref<string | null>(null)
  const showKits = ref(false)
  const kits = ref<BrandEditorKit[]>([])
  const kitKey = ref('')
  const kitApplying = ref(false)
  const kitUndo = ref<BrandDoc | null>(null)
  const kitUndoLogo = ref<string | null>(null)
  const kitDefaults = ref<BrandEditorKitStyle[]>([])
  const kitDefaultsNote = ref('')
  const review = ref<{ id: string } | null>(null)
  const withdrawnNotice = ref('')
  const { notice: publishNotice, afterPublish } = usePublishWatch()
  const state: State = {
    canEdit, pack, doc, revision, warnings, saveStatus, error, loading, submitting, showSubmit, submitNote,
    logoPreview, logoDarkPreview, showKits, kits, kitKey, kitApplying, kitUndo, kitUndoLogo, kitDefaults, kitDefaultsNote,
    review, withdrawnNotice, publishNotice, afterPublish, autosave: null as unknown as UseAutosaveReturn, pendingReason: null, lastSaved: '',
  }
  // A flush of an unchanged draft used to withdraw a just-submitted review
  // as soon as the admin left the page for Approvals; useAutosave only flushes when dirty.
  state.autosave = createBrandAutosave(state)

  return {
    pack, doc, warnings, saveStatus, error, loading, submitting, showSubmit, submitNote,
    logoPreview, logoDarkPreview, showKits, kits, kitKey, kitApplying, kitUndo, kitDefaults, kitDefaultsNote,
    withdrawnNotice, publishNotice, snapshot: brandSnapshot,
    scheduleSave: () => scheduleBrandSave(state),
    loadLogo: (id: string) => loadBrandLogo(state, id),
    loadLogoDark: (id: string) => loadBrandLogoDark(state, id),
    openKits: () => openBrandKits(state),
    useKit: () => applyBrandKit(state),
    undoKitLook: () => undoBrandKit(state),
    applyKitDefaults: () => applyBrandKitDefaults(state),
    onSubmit: () => publishBrand(state),
    load: (opts?: { quiet?: boolean }) => loadBrand(state, opts),
  }
}
