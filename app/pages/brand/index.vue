<script setup lang="ts">
import { api, ApiError } from '../../utils/api'
import { can } from '#shared/roles'
import { defaultBrandDoc, type BrandDoc, type BrandTokens } from '#shared/brand'
import { HOSTED_FONT_KEYS, HOSTED_FONT_LIMIT, HOSTED_FONTS, type HostedFontKey } from '#shared/fonts'
import { DEFAULT_BRAND_SHAPE, logoPillColour, themeCssFromTokens, type BrandShape } from '#shared/theme-css'
import { showcaseLook } from '#shared/showcase-look'
import { THEMES, THEME_KEYS } from '#shared/themes'
import { scopeThemeCss } from '../../utils/theme-css'
import { mediaFileUrl, type MediaItem } from '../../utils/media'
import { statusLabel, type WorkflowState } from '#shared/workflow'
import type { FieldIssue } from '#shared/issues'
import { usePublishWatch } from '../../composables/usePublishWatch'
import MediaPickerModal from '../../components/media/MediaPickerModal.vue'
import CssEditor from '../../components/css/CssEditor.vue'
import { cloneDraft } from '#shared/clone'

definePageMeta({ layout: 'builder' })

const { user } = useSession()
const canEdit = computed(() => !!user.value && can(user.value, 'brand.edit'))

const pack = ref<{ id: string; workflowState: WorkflowState; publishedVersionId: string | null; draftVersionId: string | null } | null>(null)
const doc = ref<BrandDoc>(defaultBrandDoc())
const revision = ref(0)
const warnings = ref<FieldIssue[]>([])
const saveStatus = ref<'saved' | 'saving' | 'error'>('saved')
const error = ref('')
const loading = ref(true)
const submitting = ref(false)
const showSubmit = ref(false)
const submitNote = ref('')
const showLogo = ref(false)
const logoPreview = ref<string | null>(null)
const showKits = ref(false)
const kits = ref<{ key: string; label: string; summary: string; preview: { ink: string; paper: string; accent: string; accentInk: string } }[]>([])
const kitKey = ref('')
const kitApplying = ref(false)
const kitUndo = ref<BrandDoc | null>(null)
const kitUndoLogo = ref<string | null>(null)
const kitDefaults = ref<{ type: string; defaults: Record<string, unknown> }[]>([])
const kitDefaultsNote = ref('')
const showLogoDark = ref(false)
const logoDarkPreview = ref<string | null>(null)
const review = ref<{ id: string } | null>(null)
const withdrawnNotice = ref('')
const { notice: publishNotice, afterPublish } = usePublishWatch()
let timer: ReturnType<typeof setTimeout> | null = null
let lastSaved = ''
let dirty = false

type ColourToken = Exclude<keyof BrandTokens, 'logoPill'>

const TOKEN_FIELDS: { key: ColourToken; label: string }[] = [
  { key: 'ink', label: 'Body text' },
  { key: 'paper', label: 'Page background' },
  { key: 'muted', label: 'Muted text' },
  { key: 'accent', label: 'Accent' },
  { key: 'accentInk', label: 'Text on accent' },
  { key: 'line', label: 'Lines' },
  { key: 'band', label: 'Bands' },
  { key: 'urgent', label: 'Urgent' },
  { key: 'celebrate', label: 'Celebrate' },
  { key: 'highlight', label: 'Highlight colour' },
]

const cssWarnings = computed(() => warnings.value.filter((issue) => issue.path === 'customCss'))
const fontWarnings = computed(() => warnings.value.filter((issue) => issue.path === 'fonts.hosted'))
const contrastWarnings = computed(() => warnings.value.filter((issue) => issue.path !== 'customCss' && issue.path !== 'fonts.hosted'))

const hasUnpublishedChanges = computed(() => {
  const p = pack.value
  return !!p && p.draftVersionId !== p.publishedVersionId
})

const canSubmitNow = computed(() => {
  const p = pack.value
  if (!p || !canEdit.value) return false
  if (p.workflowState !== 'draft' && p.workflowState !== 'published' && p.workflowState !== 'unpublished') return false
  return hasUnpublishedChanges.value
})

const previewCss = computed(() => scopeThemeCss(themeCssFromTokens(doc.value.tokens, doc.value.fonts, doc.value.shape), '.sb-brand-preview'))
const shape = computed(() => ({ ...DEFAULT_BRAND_SHAPE, ...doc.value.shape }))
const logoPillPicker = computed(() => {
  const colour = logoPillColour(doc.value.tokens.logoPill)
  if (!colour) return '#ffffff'
  if (colour.length === 4) return `#${colour[1]}${colour[1]}${colour[2]}${colour[2]}${colour[3]}${colour[3]}`
  return colour
})
const status = computed(() => (pack.value ? statusLabel(pack.value.workflowState, hasUnpublishedChanges.value) : 'Draft'))
const statusClass = computed(() => {
  const state = pack.value?.workflowState
  if (state === 'in_review' || state === 'approved') return 'sb-status-in_review'
  if (state === 'published' && !hasUnpublishedChanges.value) return 'sb-status-published'
  return 'sb-status-draft'
})

function snapshot(value: BrandDoc) {
  return JSON.stringify(cloneDraft(value))
}

function markClean(value: BrandDoc) {
  lastSaved = snapshot(value)
  dirty = false
}

type BrandPayload = { pack: { id: string; workflowState: WorkflowState; publishedVersionId: string | null; draftVersionId: string | null }; doc: BrandDoc; revision: number; review: { id: string } | null; checks: { warnings: FieldIssue[] } }

async function load(opts?: { quiet?: boolean }) {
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
    markClean(data.doc)
    if (!opts?.quiet || data.doc.logoMediaId !== prevLogo) {
      if (data.doc.logoMediaId) await loadLogo(data.doc.logoMediaId)
      else logoPreview.value = null
    }
    if (!opts?.quiet || data.doc.logoDarkMediaId !== prevLogoDark) {
      if (data.doc.logoDarkMediaId) await loadLogoDark(data.doc.logoDarkMediaId)
      else logoDarkPreview.value = null
    }
  } catch (err) {
    if (opts?.quiet) throw err
    error.value = err instanceof ApiError ? err.message : 'Could not load the brand pack.'
  } finally {
    if (!opts?.quiet) loading.value = false
  }
}

async function previewFor(id: string): Promise<string | null> {
  try {
    const item = await api<MediaItem & { preview?: string | null; renditions?: string[] }>(`/media/${id}`)
    const name = item.preview ?? item.renditions?.find((n) => n.endsWith('.svg') || n.endsWith('.webp')) ?? item.renditions?.[0]
    return name ? mediaFileUrl(id, name) : null
  } catch {
    return null
  }
}

async function loadLogo(id: string) {
  logoPreview.value = await previewFor(id)
}

async function loadLogoDark(id: string) {
  logoDarkPreview.value = await previewFor(id)
}

function scheduleSave() {
  if (!canEdit.value) return
  dirty = true
  saveStatus.value = 'saving'
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void flush(), 600)
}

async function flush() {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  if (!canEdit.value) {
    if (saveStatus.value === 'saving') saveStatus.value = 'saved'
    return
  }
  if (!dirty && snapshot(doc.value) === lastSaved) {
    if (saveStatus.value === 'saving') saveStatus.value = 'saved'
    return
  }
  saveStatus.value = 'saving'
  error.value = ''
  try {
    const result = await api<{ revision: number; doc: BrandDoc; warnings: FieldIssue[]; reviewWithdrawn?: boolean }>('/brand/ops', {
      method: 'POST',
      body: { baseRevision: revision.value, ops: [{ op: 'replace', doc: cloneDraft(doc.value) }] },
    })
    revision.value = result.revision
    warnings.value = result.warnings ?? []
    markClean(doc.value)
    saveStatus.value = 'saved'
    // Reload pack pointers so Submit knows there are changes, and so a
    // withdrawn review is reflected before we leave the page.
    const fresh = await api<{ pack: typeof pack.value; review: { id: string } | null; checks: { warnings: FieldIssue[] } }>('/brand')
    pack.value = fresh.pack
    review.value = fresh.review
    warnings.value = fresh.checks?.warnings ?? warnings.value
    if (result.reviewWithdrawn) {
      withdrawnNotice.value = 'The draft changed after a publish was started. Publish it again when you are ready.'
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Could not save the brand pack.'
    saveStatus.value = 'error'
  }
}

interface KitLook {
  ready: boolean
  uploads: { key: string }[]
  edit_brand: { set: Record<string, unknown>; unset?: string[] }
  component_styles: { type: string; defaults: Record<string, unknown> }[]
}

async function importKitPictures(key: string, pictureKeys: string[]): Promise<Record<string, string>> {
  const mediaIds: Record<string, string> = {}
  for (let i = 0; i < pictureKeys.length; i += 20) {
    const data = await api<{ media_ids: Record<string, string> }>('/kits/import', { method: 'POST', body: { key, media: pictureKeys.slice(i, i + 20) } })
    Object.assign(mediaIds, data.media_ids)
  }
  return mediaIds
}

async function openKits() {
  showKits.value = true
  error.value = ''
  if (kits.value.length) return
  try {
    const data = await api<{ kits: typeof kits.value }>('/kits')
    kits.value = data.kits
    kitKey.value = data.kits[0]?.key ?? ''
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Could not load the kits.'
  }
}

async function useKit() {
  if (!kitKey.value || kitApplying.value) return
  kitApplying.value = true
  error.value = ''
  const previous = cloneDraft(doc.value)
  const previousLogo = logoPreview.value
  try {
    const first = await api<KitLook>('/kits/get', { method: 'POST', body: { key: kitKey.value, part: 'look' } })
    const mediaIds = first.uploads.length ? await importKitPictures(kitKey.value, first.uploads.map((file) => file.key)) : {}
    const look = Object.keys(mediaIds).length
      ? await api<KitLook>('/kits/get', { method: 'POST', body: { key: kitKey.value, part: 'look', media_ids: mediaIds } })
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
    logoPreview.value = logoId ? await previewFor(logoId) : previousLogo
    dirty = true
    await flush()
    if (saveStatus.value === 'error') {
      doc.value = previous
      logoPreview.value = previousLogo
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

async function undoKitLook() {
  if (!kitUndo.value) return
  const back = cloneDraft(kitUndo.value)
  const backLogo = kitUndoLogo.value
  const current = cloneDraft(doc.value)
  const currentLogo = logoPreview.value
  doc.value = back
  logoPreview.value = backLogo
  dirty = true
  await flush()
  if (saveStatus.value === 'error') {
    doc.value = current
    logoPreview.value = currentLogo
    return
  }
  kitUndo.value = null
  kitDefaults.value = []
  kitDefaultsNote.value = ''
}

async function applyKitDefaults() {
  error.value = ''
  try {
    for (const style of kitDefaults.value) {
      await api('/components', { method: 'PUT', body: { type: style.type, defaults: style.defaults } })
    }
    kitDefaults.value = []
    kitDefaultsNote.value = 'New sections will start with these layouts. Undo is in Agents, Changes.'
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Could not save those layouts.'
  }
}

function patch(update: Partial<BrandDoc>) {
  doc.value = { ...doc.value, ...update }
  scheduleSave()
}

function chooseTheme(key: string) {
  if (!canEdit.value || key === doc.value.theme) return
  if (key !== 'showcase') {
    patch({ theme: key as BrandDoc['theme'] })
    return
  }
  const look = showcaseLook()
  patch({ theme: 'showcase', shape: look.edit_brand.set.shape })
  kitDefaults.value = look.component_styles
  kitDefaultsNote.value = 'Showcase sets a medium hero and plain numbers for new sections. Sections already on the site stay as they are.'
}

function onCssSave(css: string) {
  const next: BrandDoc = { ...doc.value }
  if (css.trim()) next.customCss = css
  else delete next.customCss
  if (snapshot(next) === snapshot(doc.value)) return
  doc.value = next
  scheduleSave()
}

function setToken(key: ColourToken, value: string) {
  doc.value = { ...doc.value, tokens: { ...doc.value.tokens, [key]: value } }
  scheduleSave()
}

function setShape(key: keyof BrandShape, value: string) {
  const current = doc.value.shape?.[key] ?? DEFAULT_BRAND_SHAPE[key]
  if (value === current) return
  const next = { ...DEFAULT_BRAND_SHAPE, ...doc.value.shape, [key]: value } as BrandShape
  doc.value = { ...doc.value, shape: next }
  scheduleSave()
}

const hostedChoices = HOSTED_FONT_KEYS.map((key) => ({ key, ...HOSTED_FONTS[key] }))

function hostedOn(key: HostedFontKey): boolean {
  return (doc.value.fonts.hosted ?? []).includes(key)
}

function hostedFull(key: HostedFontKey): boolean {
  return !hostedOn(key) && (doc.value.fonts.hosted ?? []).length >= HOSTED_FONT_LIMIT
}

function setHosted(key: HostedFontKey, on: boolean) {
  const current = doc.value.fonts.hosted ?? []
  if (on && hostedFull(key)) return
  const hosted = on ? (current.includes(key) ? current : [...current, key]) : current.filter((item) => item !== key)
  patch({ fonts: { ...doc.value.fonts, hosted: hosted.length ? hosted : undefined } })
}

function useHostedFont(key: HostedFontKey, role: 'body' | 'heading') {
  if (hostedFull(key)) return
  const current = doc.value.fonts.hosted ?? []
  const hosted = current.includes(key) ? current : [...current, key]
  const fonts = {
    ...doc.value.fonts,
    hosted,
    ...(role === 'body' ? { body: HOSTED_FONTS[key].stack } : { heading: HOSTED_FONTS[key].stack }),
  }
  patch({ fonts })
}

function setLogoPill(value: string) {
  const trimmed = value.trim()
  const white = !trimmed || /^#f{3}$|^#f{6}$/i.test(trimmed)
  const tokens = { ...doc.value.tokens }
  if (white) delete tokens.logoPill
  else tokens.logoPill = trimmed
  const next = { ...doc.value, tokens }
  if (snapshot(next) === snapshot(doc.value)) return
  doc.value = next
  scheduleSave()
}

function onLogo(item: MediaItem) {
  showLogo.value = false
  patch({ logoMediaId: item.id })
  void loadLogo(item.id)

}

function onLogoDark(item: MediaItem) {
  showLogoDark.value = false
  patch({ logoDarkMediaId: item.id })
  void loadLogoDark(item.id)
}

async function onSubmit() {
  await flush()
  if (saveStatus.value === 'error') return
  submitting.value = true
  error.value = ''
  withdrawnNotice.value = ''
  publishNotice.value = ''
  try {
    await api('/brand/publish', { method: 'POST', body: submitNote.value.trim() ? { note: submitNote.value.trim() } : {} })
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
    })
    if (!result.timedOut && result.workflowState !== 'approved') await load({ quiet: true })
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Could not publish this.'
  } finally {
    submitting.value = false
  }
}

onMounted(load)
onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
  // A flush of an unchanged draft used to withdraw a just-submitted review
  // as soon as the admin left the page for Approvals.
  if (dirty) void flush()
})
</script>

<template>
  <div class="sb-page">
    <UiPageHeader title="Brand and Design" description="Colours, type and logos for the whole site. The menu look is set on the Header.">
      <span class="sb-status" data-testid="brand-status" :class="statusClass">{{ status }}</span>
      <span class="text-sm text-gray-500 dark:text-gray-400" data-testid="save-status">{{ saveStatus === 'saving' ? 'Saving…' : saveStatus === 'error' ? 'Not saved' : 'Saved' }}</span>
      <FwbButton v-if="canSubmitNow" :disabled="submitting || saveStatus === 'saving'" @click="showSubmit = true">Publish</FwbButton>
    </UiPageHeader>
    <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
    <FwbAlert v-else-if="withdrawnNotice" type="warning" class="mb-4">{{ withdrawnNotice }}</FwbAlert>
    <p v-if="publishNotice" class="mb-4 text-sm text-gray-700 dark:text-gray-300" data-testid="publish-notice">{{ publishNotice }}</p>
    <p v-else-if="!loading && pack?.workflowState === 'approved'" class="mb-4 text-sm text-gray-700 dark:text-gray-300">Publishing. Every live page is being updated.</p>
    <p v-else-if="!loading && hasUnpublishedChanges" class="mb-4 text-sm text-gray-700 dark:text-gray-300">The live site still has the last published look. Publish these changes when you are ready.</p>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading brand and design…</p>
    <div v-else class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div class="space-y-8">
        <section v-if="canEdit" class="rounded-xl border border-gray-200/90 bg-white p-5 dark:border-gray-800 dark:bg-gray-900" data-testid="start-from-kit">
          <h2 class="mt-0 mb-2 text-base font-semibold text-gray-900 dark:text-white">Start from a kit</h2>
          <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">Load a kit's colours, type and shape into this draft. Pages stay as they are.</p>
          <div class="flex flex-wrap gap-2">
            <FwbButton color="light" @click="openKits">Start from a kit</FwbButton>
            <FwbButton v-if="kitUndo" color="light" data-testid="undo-kit-look" @click="undoKitLook">Undo kit look</FwbButton>
          </div>
          <p v-if="kitDefaultsNote" class="mt-3 mb-0 text-sm text-gray-600 dark:text-gray-300">{{ kitDefaultsNote }}</p>
          <FwbButton v-if="kitDefaults.length" class="mt-3" color="light" @click="applyKitDefaults">Use these layouts for new sections</FwbButton>
        </section>
        <section class="rounded-xl border border-gray-200/90 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
          <h2 class="mt-0 mb-3 text-base font-semibold text-gray-900 dark:text-white">Colours</h2>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label v-for="field in TOKEN_FIELDS" :key="field.key" class="flex items-center gap-3 text-sm">
              <input type="color" class="h-9 w-12 cursor-pointer rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800" :value="doc.tokens[field.key]" :disabled="!canEdit" @input="setToken(field.key, ($event.target as HTMLInputElement).value)" />
              <span class="flex-1">
                <span class="block font-medium text-gray-800 dark:text-gray-200">{{ field.label }}</span>
                <input class="mt-1 w-full rounded border border-gray-300 dark:border-gray-600 px-2 py-1 font-mono text-xs" :value="doc.tokens[field.key]" :disabled="!canEdit" @change="setToken(field.key, ($event.target as HTMLInputElement).value)" />
              </span>
            </label>
          </div>
          <label class="mt-3 flex items-center gap-3 text-sm">
            <input type="color" class="h-9 w-12 cursor-pointer rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800" :value="logoPillPicker" :disabled="!canEdit" @input="setLogoPill(($event.target as HTMLInputElement).value)" />
            <span class="flex-1">
              <span class="block font-medium text-gray-800 dark:text-gray-200">Logo background</span>
              <input class="mt-1 w-full rounded border border-gray-300 dark:border-gray-600 px-2 py-1 font-mono text-xs" :value="doc.tokens.logoPill ?? ''" :disabled="!canEdit" @change="setLogoPill(($event.target as HTMLInputElement).value)" />
              <button type="button" class="mt-2 rounded border border-gray-300 px-2 py-1 text-xs text-gray-700 dark:border-gray-600 dark:text-gray-200" :disabled="!canEdit" @click="setLogoPill('')">Use white</button>
            </span>
          </label>
          <p class="mt-2 mb-0 text-sm text-gray-500 dark:text-gray-400">White unless you choose a colour. Used behind the logo in the footer and the see-through header.</p>
        </section>
        <section class="rounded-xl border border-gray-200/90 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
          <h2 class="mt-0 mb-3 text-base font-semibold text-gray-900 dark:text-white">Type</h2>
          <FwbInput :model-value="doc.fonts.body" label="Body font" :disabled="!canEdit" @update:model-value="patch({ fonts: { ...doc.fonts, body: String($event) } })" />
          <div class="mt-3">
            <FwbInput :model-value="doc.fonts.heading ?? ''" label="Heading font (optional)" :disabled="!canEdit" @update:model-value="patch({ fonts: { ...doc.fonts, heading: String($event).trim() || null } })" />
          </div>
          <fieldset class="mt-4 border-0 p-0" data-testid="hosted-fonts">
            <legend class="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">Hosted fonts</legend>
            <p class="mt-0 mb-3 text-sm text-gray-600 dark:text-gray-400">These files load from this site. Choose at most three. More than two slows the first page. Atkinson Hyperlegible is the clearest body face.</p>
            <ul class="m-0 list-none space-y-2 p-0">
              <li v-for="font in hostedChoices" :key="font.key" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <label class="inline-flex items-center gap-2 text-gray-800 dark:text-gray-200">
                  <input type="checkbox" :checked="hostedOn(font.key)" :disabled="!canEdit || hostedFull(font.key)" :title="hostedFull(font.key) ? 'A site can load three hosted fonts.' : undefined" @change="setHosted(font.key, ($event.target as HTMLInputElement).checked)" />
                  <span>{{ font.family }}</span>
                  <span class="text-gray-500 dark:text-gray-400">{{ font.kind === 'serif' ? 'serif' : 'sans' }}</span>
                </label>
                <button type="button" class="rounded border border-gray-300 px-2 py-1 text-xs text-gray-700 dark:border-gray-600 dark:text-gray-200" :disabled="!canEdit || hostedFull(font.key)" :aria-label="`Use ${font.family} for body`" @click="useHostedFont(font.key, 'body')">Body</button>
                <button type="button" class="rounded border border-gray-300 px-2 py-1 text-xs text-gray-700 dark:border-gray-600 dark:text-gray-200" :disabled="!canEdit || hostedFull(font.key)" :aria-label="`Use ${font.family} for headings`" @click="useHostedFont(font.key, 'heading')">Headings</button>
              </li>
            </ul>
          </fieldset>
          <ul v-if="fontWarnings.length" class="mt-3 mb-0 list-disc space-y-1 pl-5 text-sm text-amber-800">
            <li v-for="(issue, i) in fontWarnings" :key="i">{{ issue.message }}</li>
          </ul>
        </section>
        <section class="rounded-xl border border-gray-200/90 bg-white p-5 dark:border-gray-800 dark:bg-gray-900" data-testid="brand-shape">
          <h2 class="mt-0 mb-1 text-base font-semibold text-gray-900 dark:text-white">Shape</h2>
          <p class="mt-0 mb-3 text-sm text-gray-500 dark:text-gray-400">Corners, shadow, spacing and type for every page.</p>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label class="text-sm">
              <span class="block font-medium text-gray-800 dark:text-gray-200">Corners</span>
              <select class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1 dark:border-gray-600 dark:bg-gray-800" :value="shape.corners" :disabled="!canEdit" @change="setShape('corners', ($event.target as HTMLSelectElement).value)">
                <option value="soft">Soft</option>
                <option value="subtle">Subtle</option>
                <option value="round">Round</option>
                <option value="none">Square</option>
              </select>
            </label>
            <label class="text-sm">
              <span class="block font-medium text-gray-800 dark:text-gray-200">Buttons and menus</span>
              <select class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1 dark:border-gray-600 dark:bg-gray-800" :value="shape.controls" :disabled="!canEdit" @change="setShape('controls', ($event.target as HTMLSelectElement).value)">
                <option value="pill">Pill</option>
                <option value="rounded">Rounded</option>
                <option value="square">Square</option>
              </select>
            </label>
            <label class="text-sm">
              <span class="block font-medium text-gray-800 dark:text-gray-200">Shadow</span>
              <select class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1 dark:border-gray-600 dark:bg-gray-800" :value="shape.shadow" :disabled="!canEdit" @change="setShape('shadow', ($event.target as HTMLSelectElement).value)">
                <option value="soft">Soft</option>
                <option value="none">None</option>
                <option value="lifted">Lifted</option>
              </select>
            </label>
            <label class="text-sm">
              <span class="block font-medium text-gray-800 dark:text-gray-200">Section spacing</span>
              <select class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1 dark:border-gray-600 dark:bg-gray-800" :value="shape.density" :disabled="!canEdit" @change="setShape('density', ($event.target as HTMLSelectElement).value)">
                <option value="compact">Compact</option>
                <option value="regular">Regular</option>
                <option value="airy">Airy</option>
              </select>
            </label>
            <label class="text-sm">
              <span class="block font-medium text-gray-800 dark:text-gray-200">Type scale</span>
              <select class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1 dark:border-gray-600 dark:bg-gray-800" :value="shape.scale" :disabled="!canEdit" @change="setShape('scale', ($event.target as HTMLSelectElement).value)">
                <option value="calm">Calm</option>
                <option value="regular">Regular</option>
                <option value="bold">Bold</option>
                <option value="display">Display</option>
              </select>
            </label>
            <label class="text-sm">
              <span class="block font-medium text-gray-800 dark:text-gray-200">Headings</span>
              <select class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1 dark:border-gray-600 dark:bg-gray-800" :value="shape.headings" :disabled="!canEdit" @change="setShape('headings', ($event.target as HTMLSelectElement).value)">
                <option value="light">Light</option>
                <option value="regular">Regular</option>
                <option value="heavy">Heavy</option>
                <option value="caps">Capitals</option>
              </select>
            </label>
            <label class="text-sm">
              <span class="block font-medium text-gray-800 dark:text-gray-200">Photos</span>
              <select class="mt-1 w-full rounded border border-gray-300 bg-white px-2 py-1 dark:border-gray-600 dark:bg-gray-800" :value="shape.images" :disabled="!canEdit" @change="setShape('images', ($event.target as HTMLSelectElement).value)">
                <option value="plain">Plain</option>
                <option value="framed">Framed</option>
              </select>
            </label>
          </div>
        </section>
        <section v-if="canEdit" class="rounded-xl border border-gray-200/90 bg-white p-5 dark:border-gray-800 dark:bg-gray-900" data-testid="custom-css">
          <h2 class="mt-0 mb-3 text-base font-semibold text-gray-900 dark:text-white">Custom CSS (advanced)</h2>
          <p class="mt-0 mb-3 text-sm text-gray-600 dark:text-gray-400">This is applied when the site is published.</p>
          <CssEditor scope="site" :saved="doc.customCss ?? ''" @save="onCssSave" />
          <ul v-if="cssWarnings.length" class="mt-3 mb-0 list-disc space-y-1 pl-5 text-sm text-amber-800">
            <li v-for="(issue, i) in cssWarnings" :key="i">{{ issue.message }}</li>
          </ul>
        </section>
        <section class="rounded-xl border border-gray-200/90 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
          <h2 class="mt-0 mb-3 text-base font-semibold text-gray-900 dark:text-white">Logo</h2>
          <div class="flex flex-wrap items-center gap-3">
            <img v-if="logoPreview" :src="logoPreview" alt="Logo" class="h-12 max-w-40 object-contain" />
            <FwbButton v-if="canEdit" size="sm" color="light" @click="showLogo = true">{{ doc.logoMediaId ? 'Change logo' : 'Choose a logo' }}</FwbButton>
            <FwbButton v-if="canEdit && doc.logoMediaId" size="sm" color="light" @click="patch({ logoMediaId: null }); logoPreview = null">Remove</FwbButton>
          </div>
          <p class="mt-4 mb-2 text-sm font-medium text-gray-900 dark:text-gray-100">Logo for dark backgrounds</p>
          <p class="mb-3 text-sm text-gray-600 dark:text-gray-400">Used when the header or footer is set to a dark background. If you leave this empty, a light version is made from the main logo with a CSS filter.</p>
          <div class="flex flex-wrap items-center gap-3">
            <img v-if="logoDarkPreview" :src="logoDarkPreview" alt="Logo for dark backgrounds" class="h-12 max-w-40 object-contain bg-gray-900 p-2" />
            <FwbButton v-if="canEdit" size="sm" color="light" @click="showLogoDark = true">{{ doc.logoDarkMediaId ? 'Change dark logo' : 'Choose a dark logo' }}</FwbButton>
            <FwbButton v-if="canEdit && doc.logoDarkMediaId" size="sm" color="light" @click="patch({ logoDarkMediaId: null }); logoDarkPreview = null">Remove</FwbButton>
          </div>
        </section>
        <section class="rounded-xl border border-gray-200/90 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
          <h2 class="mt-0 mb-3 text-base font-semibold text-gray-900 dark:text-white">Menu look</h2>
          <UiCard tone="accent" to="/site-parts">
            <p class="m-0 text-sm text-gray-800 dark:text-gray-200">The menu look is now chosen in one place, with the menu itself: <strong>Site parts › Header and top strip</strong>.</p>
          </UiCard>
        </section>
        <section class="rounded-xl border border-gray-200/90 bg-white p-5 dark:border-gray-800 dark:bg-gray-900">
          <h2 class="mt-0 mb-3 text-base font-semibold text-gray-900 dark:text-white">Theme</h2>
          <div class="space-y-2">
            <label v-for="key in THEME_KEYS" :key="key" class="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
              <input type="radio" name="sb-theme" class="mt-1" :value="key" :checked="doc.theme === key" :disabled="!canEdit" @change="chooseTheme(key)" />
              <span><strong>{{ THEMES[key].label }}</strong><br /><span class="text-gray-600 dark:text-gray-400">{{ THEMES[key].description }}</span></span>
            </label>
            <p class="text-xs text-gray-500 dark:text-gray-400">The theme sits under your site-wide CSS, so anything in Custom CSS still wins. Showcase also sets the showcase shape: round corners, a lifted shadow, airy sections and display type. Choosing Default leaves that shape as it is.</p>
          </div>
        </section>
        <section v-if="contrastWarnings.length" class="rounded-xl border border-amber-200 bg-amber-50 p-5 dark:border-amber-500/30 dark:bg-amber-500/10">
          <h2 class="mt-0 mb-3 text-base font-semibold text-gray-900 dark:text-white">Contrast</h2>
          <ul class="m-0 list-disc space-y-1 pl-5 text-sm text-amber-800">
            <li v-for="(issue, i) in contrastWarnings" :key="i">{{ issue.message }}</li>
          </ul>
        </section>
        <p v-if="!canEdit" class="text-sm text-gray-500 dark:text-gray-400">You cannot change the brand and design.</p>
      </div>
      <div class="lg:sticky lg:top-6 lg:self-start">
        <p class="mb-2 text-sm font-medium text-gray-800 dark:text-gray-200">Preview</p>
        <div class="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-sm">
          <component :is="'style'">{{ previewCss }}</component>
          <div class="sb-brand-preview">
            <header class="site-header">
              <div class="site-header-inner">
                <a class="site-title" href="#">{{ logoPreview ? '' : 'Example charity' }}</a>
                <img v-if="logoPreview" :src="logoPreview" alt="" data-testid="brand-preview-logo" class="h-8 max-w-32 object-contain" style="height: 2rem; width: auto; max-width: 8rem; object-fit: contain" />
                <nav class="nav">
                  <a href="#">Home</a>
                  <details open>
                    <summary>About</summary>
                    <ul>
                      <li><a href="#">Our team</a></li>
                      <li><a href="#">Our story</a></li>
                    </ul>
                  </details>
                  <a href="#">Adopt</a>
                </nav>
                <a class="cta-btn" href="#">Donate</a>
              </div>
            </header>
            <div class="px-6 py-10">
              <h1 class="m-0 text-3xl">Keep them warm this winter</h1>
              <p class="mt-3">Body text on the page background, with a <a href="#">link in the accent colour</a>.</p>
              <a class="btn mt-4 inline-block" href="#">Donate now</a>
            </div>
            <section class="section">
              <div class="wrap">
                <h2>Section heading</h2>
                <div class="cards">
                  <article class="card">
                    <div class="card-body">
                      <h3>A card</h3>
                      <p>Body text on a card.</p>
                    </div>
                  </article>
                </div>
                <figure class="figure">
                  <img alt="" width="640" height="200" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='640' height='200'%3E%3Crect width='640' height='200' fill='%23cfc4b6'/%3E%3C/svg%3E" />
                </figure>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>

    <MediaPickerModal v-if="showLogo" :selected-id="doc.logoMediaId" @close="showLogo = false" @pick="onLogo" />
    <MediaPickerModal v-if="showLogoDark" :selected-id="doc.logoDarkMediaId" @close="showLogoDark = false" @pick="onLogoDark" />

    <FwbModal v-if="showKits" @close="showKits = false">
      <template #header>Start from a kit</template>
      <template #body>
        <p v-if="!kits.length" class="text-sm text-gray-500 dark:text-gray-400">Loading kits…</p>
        <div v-else class="flex flex-col gap-2" role="radiogroup" aria-label="Kits">
          <label v-for="kit in kits" :key="kit.key" class="flex cursor-pointer gap-3 rounded-lg border border-gray-200 p-3 text-sm has-[:checked]:border-blue-600 has-[:checked]:bg-blue-50 dark:border-gray-700 dark:has-[:checked]:bg-blue-500/10">
            <input v-model="kitKey" type="radio" name="kit" :value="kit.key" class="mt-1 text-blue-600" />
            <span class="min-w-0 flex-1">
              <span class="block font-medium text-gray-900 dark:text-white">{{ kit.label }}</span>
              <span class="mt-1 block text-gray-600 dark:text-gray-300">{{ kit.summary }}</span>
              <span class="mt-2 flex gap-1" aria-hidden="true">
                <span class="h-5 w-5 rounded-full border border-gray-300" :style="{ background: kit.preview.ink }" />
                <span class="h-5 w-5 rounded-full border border-gray-300" :style="{ background: kit.preview.paper }" />
                <span class="h-5 w-5 rounded-full border border-gray-300" :style="{ background: kit.preview.accent }" />
                <span class="h-5 w-5 rounded-full border border-gray-300" :style="{ background: kit.preview.accentInk }" />
              </span>
            </span>
          </label>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <FwbButton color="light" @click="showKits = false">Cancel</FwbButton>
          <FwbButton :disabled="kitApplying || !kitKey" data-testid="use-kit-look" @click="useKit">{{ kitApplying ? 'Loading the kit…' : 'Use this look' }}</FwbButton>
        </div>
      </template>
    </FwbModal>
    <FwbModal v-if="showSubmit" @close="showSubmit = false">
      <template #header>Publish these changes</template>
      <template #body>
        <p class="mb-3 text-sm text-gray-600 dark:text-gray-400">Publishing updates every page with this look (about a minute).</p>
        <FwbInput v-model="submitNote" label="Note (optional)" />
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <FwbButton color="light" @click="showSubmit = false">Cancel</FwbButton>
          <FwbButton :disabled="submitting" @click="onSubmit">{{ submitting ? 'Publishing…' : 'Publish' }}</FwbButton>
        </div>
      </template>
    </FwbModal>
  </div>
</template>
