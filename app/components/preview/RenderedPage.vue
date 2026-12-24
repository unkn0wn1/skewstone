<script setup lang="ts">
// A page drawn by the real publish renderer (server/services/preview.ts), for the editor canvas and the approval
// preview. Two frames take turns so an update never flickers: the next HTML loads in the hidden one, then they swap.
// The frame is as tall as the page and scaled to fit, so the outer box scrolls and keeps its place between updates.
import type { PageDoc } from '#shared/page'
import { canvasScale } from '../../utils/format'
import { mediaVersion } from '../../utils/media'
import { shouldInjectLiveCss } from '#shared/css/live'
import { darkSectionCss } from '#shared/theme-css'
import { scopedButtonRowCss, scopedCardLayoutCss, scopedContactCss, scopedCtaLayoutCss, scopedDarkSectionCss, scopedDonatePreviewCss, scopedFaqColumnsCss, scopedGalleryLayoutCss, scopedHeroCarouselCss, scopedHeroLayoutCss, scopedLogoCloudCss, scopedPickerCss, scopedPricingCss, scopedPrimitivesCss, scopedRhythmCss, scopedSpaceCss, scopedStatsLayoutCss, scopedTeamCss, scopedTestimonialsCss, scopedTextImageStyleCss, scopedThermometerCss, scopedTimelineCss } from '../../utils/theme-css'
import { DEVICE_HEIGHTS, DEVICE_WIDTHS, type Device } from '../../utils/page-editor'
import { pinPreviewViewportUnits } from '../../utils/preview-viewport'

export type BlockMark = 'added' | 'changed' | 'issue'

const props = withDefaults(
  defineProps<{
    /** A page draft (the page editor). */
    doc?: PageDoc
    /** Or any other preview request, for example draft site parts on a live page (`/preview/site-part`). */
    endpoint?: string
    payload?: Record<string, unknown>
    device: Device
    pageId?: string
    path?: string
    selectedId?: string | null
    marks?: Record<string, BlockMark>
    /** Pixels kept free around the page inside the scroll box. */
    gutter?: number
    /** Sections can be clicked to select them (the editor). Off for read-only previews. */
    selectable?: boolean
    /**
     * Section CSS the person is typing. Injected into the open frame when it is valid and the
     * rendered HTML does not already contain that same text. Null leaves the server HTML as it is.
     */
    liveCss?: { blockId: string; css: string } | null
  }>(),
  { selectedId: null, marks: () => ({}), gutter: 48, pageId: undefined, path: undefined, selectable: true, doc: undefined, endpoint: '/preview/render', payload: undefined, liveCss: null },
)
const emit = defineEmits<{ select: [id: string | null]; rendered: [doc: Document]; meta: [meta: Record<string, unknown>] }>()

const host = ref<HTMLElement | null>(null)
const frameA = ref<HTMLIFrameElement | null>(null)
const frameB = ref<HTMLIFrameElement | null>(null)
const frameEls = [frameA, frameB]
const front = ref(0)
const heights = reactive([800, 800])
const available = ref(1280)
const { error, render: postPreview } = useRenderedPage()
const ready = ref(false)
const width = computed(() => DEVICE_WIDTHS[props.device])
const viewportHeight = computed(() => DEVICE_HEIGHTS[props.device])
const scale = computed(() => canvasScale(Math.max(available.value - props.gutter, 160), width.value))
const height = computed(() => heights[front.value]!)

const STYLE = `
.sb-selectable [data-block-id]{cursor:pointer;transition:outline-color .15s}
.sb-selectable [data-block-id]:hover{outline:2px dashed rgba(37,99,235,.55);outline-offset:-2px}
[data-block-id].sb-added{outline:3px solid #10b981;outline-offset:-3px}
[data-block-id].sb-changed{outline:3px solid #f59e0b;outline-offset:-3px}
[data-block-id].sb-issue{outline:3px solid #dc2626;outline-offset:-3px}
[data-block-id].sb-selected{outline:3px solid #2563eb !important;outline-offset:-3px}
`

let hostRo: ResizeObserver | null = null
let observer: ResizeObserver | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let inFlight = false
let again = false
let unmounted = false
/** CSS that was on the document when each frame's HTML was requested. */
const frameCss: Map<string, string>[] = [new Map(), new Map()]
let shownCss = new Map<string, string>()
let liveGen = 0

function cssSnapshot(): Map<string, string> {
  const map = new Map<string, string>()
  for (const block of props.doc?.blocks ?? []) map.set(block.id, block.css ?? '')
  return map
}

async function applyLiveCss(doc: Document | null) {
  const gen = ++liveGen
  if (!doc?.head) return
  const existing = doc.querySelector('style[data-sb-preview-css]')
  const live = props.liveCss ?? null
  const shown = live ? (shownCss.get(live.blockId) ?? '') : ''
  if (!shouldInjectLiveCss(shown, live) || !live) {
    existing?.remove()
    return
  }
  const { sanitizeCss } = await import('#shared/css/sanitize')
  if (gen !== liveGen) return
  let emitted = ''
  try {
    emitted = sanitizeCss(live.css, { scope: 'section', sectionId: live.blockId, mode: 'emit' })
  } catch {
    if (gen === liveGen) existing?.remove()
    return
  }
  if (gen !== liveGen) return
  const block = doc.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(live.blockId)}"]`)
  if (block) block.setAttribute('data-sb-css', live.blockId)
  const style = (existing as HTMLStyleElement | null) ?? doc.createElement('style')
  style.setAttribute('data-sb-preview-css', '')
  style.textContent = emitted
  if (!style.parentNode) doc.head.appendChild(style)
  pinPreviewViewportUnits(doc, viewportHeight.value)
}

function measureHost() {
  available.value = host.value?.clientWidth ?? 1280
}

async function render() {
  if (unmounted) return
  if (inFlight) { again = true; return }
  inFlight = true
  try {
    const body = props.payload ? toRaw(props.payload) : { doc: toRaw(props.doc), pageId: props.pageId, path: props.path }
    const snapshot = cssSnapshot()
    const drawn = await postPreview(props.endpoint, body)
    if (unmounted || !drawn) return
    emit('meta', drawn.meta)
    const hidden = 1 - front.value
    frameCss[hidden] = snapshot
    const frame = frameEls[hidden]!.value
    if (frame) frame.srcdoc = drawn.html
  } finally {
    inFlight = false
    if (again && !unmounted) { again = false; void render() }
  }
}

function schedule(delay = 250) {
  if (unmounted) return
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => { timer = null; void render() }, delay)
}

function docOf(i: number): Document | null {
  try {
    return frameEls[i]!.value?.contentDocument ?? null
  } catch {
    return null
  }
}

function applyMarks(doc: Document | null) {
  if (!doc) return
  for (const el of doc.querySelectorAll<HTMLElement>('[data-block-id]')) {
    const id = el.dataset.blockId!
    const mark = props.marks[id]
    el.classList.toggle('sb-added', mark === 'added')
    el.classList.toggle('sb-changed', mark === 'changed')
    el.classList.toggle('sb-issue', mark === 'issue')
    el.classList.toggle('sb-selected', id === props.selectedId)
  }
}

/** header.js does not run in the sandboxed frame. Match it at scroll position 0, from the parent, with no eval. */
function applySeeThroughHeader(doc: Document) {
  const over = doc.querySelector<HTMLElement>('.site-header-over')
  const first = doc.querySelector('main > :first-child')
  if (!over || !first || !/ hero /.test(` ${first.getAttribute('class') ?? ''} `)) return
  over.classList.add('js-over')
  const strip = doc.querySelector<HTMLElement>('.banner')
  const gap = strip ? Math.max(0, Math.round(strip.getBoundingClientRect().bottom)) : 0
  over.style.setProperty('--strip', `${gap}px`)
  doc.documentElement.style.setProperty('--sb-header-h', `${Math.round(over.getBoundingClientRect().height)}px`)
}

/**
 * Optional block sheets, scoped to this frame. The class stays on when a sheet is needed.
 * The scope is :where(.sb-canvas), so it does not outweigh a section rule. The sheet is
 * inserted before the page stylesheet, which already holds section CSS last, so that rule
 * still wins. Appending it used to hide light type on a warm band.
 */
function pageStyle(doc: Document): HTMLStyleElement | null {
  for (const el of doc.head.querySelectorAll('style')) {
    if ([...el.attributes].some((attr) => attr.name.startsWith('data-sb-'))) continue
    return el
  }
  return null
}

function injectScopedSheet(doc: Document, attr: string, on: boolean, css: string) {
  const existing = doc.querySelector(`style[${attr}]`)
  if (!on) {
    existing?.remove()
    return
  }
  const style = (existing as HTMLStyleElement | null) ?? doc.createElement('style')
  style.setAttribute(attr, '')
  style.textContent = css
  if (!style.parentNode) {
    const before = pageStyle(doc)
    if (before) doc.head.insertBefore(style, before)
    else doc.head.appendChild(style)
  }
}

function applyCanvasBlockCss(doc: Document) {
  const hasCarousel = !!doc.querySelector('.hero-carousel')
  const hasThermometer = !!doc.querySelector('.th')
  const hasPicker = !!doc.querySelector('.ga')
  const hasDonate = !!doc.querySelector('.donate-preview')
  const hasRhythm = !!doc.querySelector('.bg-card, .bg-warm')
  const hasContact = !!doc.querySelector('.contact')
  const hasSpace = !!doc.querySelector('.divider, .spacer')
  const hasBtnRow = !!doc.querySelector('.btn-row')
  const hasLogoCloud = !!doc.querySelector('.logo-cloud')
  const hasHeroLayout = !!doc.querySelector('.hero-open')
  const hasPrimitives = !!doc.querySelector('.sk-c2, .sk-c4, .sk-flat, .sk-bare, .sk-fill, .sk-r1, .sk-r43, .sk-avatar, .sk-list, .sk-rules, .sk-head, .sk-center, .btn-link')
  const hasCardLayout = !!doc.querySelector('.cards-plain, .cards-overlay, .cards-rows, .card-label')
  const hasDark = !!doc.querySelector('.bg-dark')
  const hasStatsLayout = !!doc.querySelector('.stats-open')
  const hasTeam = !!doc.querySelector('.team, .team-names')
  const hasQuotes = !!doc.querySelector('.quotes')
  const hasTimeline = !!doc.querySelector('.timeline')
  const hasCtaLayout = !!doc.querySelector('.cta-open')
  const hasGalleryLayout = !!doc.querySelector('.gallery-open')
  const hasTextImageStyle = !!doc.querySelector('.split-open')
  const hasFaqColumns = !!doc.querySelector('.faq-columns')
  const hasPricing = !!doc.querySelector('.price')
  doc.documentElement.classList.toggle('sb-canvas', hasCarousel || hasThermometer || hasPicker || hasDonate || hasRhythm || hasContact || hasSpace || hasBtnRow || hasLogoCloud || hasHeroLayout || hasPrimitives || hasCardLayout || hasDark || hasStatsLayout || hasTeam || hasQuotes || hasTimeline || hasCtaLayout || hasGalleryLayout || hasTextImageStyle || hasFaqColumns || hasPricing)
  injectScopedSheet(doc, 'data-sb-hero-carousel', hasCarousel, scopedHeroCarouselCss())
  injectScopedSheet(doc, 'data-sb-thermometer', hasThermometer, scopedThermometerCss())
  injectScopedSheet(doc, 'data-sb-picker', hasPicker, scopedPickerCss())
  injectScopedSheet(doc, 'data-sb-donate-preview', hasDonate, scopedDonatePreviewCss())
  injectScopedSheet(doc, 'data-sb-rhythm', hasRhythm, scopedRhythmCss())
  injectScopedSheet(doc, 'data-sb-contact', hasContact, scopedContactCss())
  injectScopedSheet(doc, 'data-sb-space', hasSpace, scopedSpaceCss())
  injectScopedSheet(doc, 'data-sb-btn-row', hasBtnRow, scopedButtonRowCss())
  injectScopedSheet(doc, 'data-sb-logo-cloud', hasLogoCloud, scopedLogoCloudCss())
  injectScopedSheet(doc, 'data-sb-hero-layout', hasHeroLayout, scopedHeroLayoutCss())
  injectScopedSheet(doc, 'data-sb-primitives', hasPrimitives, scopedPrimitivesCss())
  injectScopedSheet(doc, 'data-sb-card-layout', hasCardLayout, scopedCardLayoutCss())
  const darkCss = hasDark ? darkSectionCss(rootDarkTokens(doc)) : ''
  injectScopedSheet(doc, 'data-sb-dark', darkCss.length > 0, scopedDarkSectionCss(darkCss))
  injectScopedSheet(doc, 'data-sb-stats-layout', hasStatsLayout, scopedStatsLayoutCss())
  injectScopedSheet(doc, 'data-sb-team', hasTeam, scopedTeamCss())
  injectScopedSheet(doc, 'data-sb-quotes', hasQuotes, scopedTestimonialsCss())
  injectScopedSheet(doc, 'data-sb-timeline', hasTimeline, scopedTimelineCss())
  injectScopedSheet(doc, 'data-sb-cta-layout', hasCtaLayout, scopedCtaLayoutCss())
  injectScopedSheet(doc, 'data-sb-gallery-layout', hasGalleryLayout, scopedGalleryLayoutCss())
  injectScopedSheet(doc, 'data-sb-text-image', hasTextImageStyle, scopedTextImageStyleCss())
  injectScopedSheet(doc, 'data-sb-faq-columns', hasFaqColumns, scopedFaqColumnsCss())
  injectScopedSheet(doc, 'data-sb-pricing', hasPricing, scopedPricingCss())
}

/** The brand colours on :root. The dark sheet is generated from these, the same way the published page is. */
function rootDarkTokens(doc: Document): { ink: string; paper: string; muted: string; line: string; band: string } {
  const style = doc.defaultView?.getComputedStyle(doc.documentElement)
  const pick = (name: string) => style?.getPropertyValue(name).trim() ?? ''
  return { ink: pick('--ink'), paper: pick('--paper'), muted: pick('--muted'), line: pick('--line'), band: pick('--band') }
}

function onLoad(i: number) {
  const frame = frameEls[i]!.value
  const doc = docOf(i)
  if (unmounted || !frame?.srcdoc || !doc?.body) return
  applySeeThroughHeader(doc)
  applyCanvasBlockCss(doc)
  const style = doc.createElement('style')
  style.textContent = STYLE
  doc.head.appendChild(style)
  pinPreviewViewportUnits(doc, viewportHeight.value)
  doc.documentElement.classList.toggle('sb-selectable', props.selectable)
  // Links and forms would load builder pages inside the frame. A click on a section selects it.
  doc.addEventListener(
    'click',
    (e) => {
      const target = e.target as Element | null
      if (target?.closest('a[href]')) e.preventDefault()
      const block = target?.closest<HTMLElement>('[data-block-id]')
      if (block && props.selectable) emit('select', block.dataset.blockId!)
    },
    true,
  )
  doc.addEventListener('submit', (e) => e.preventDefault(), true)
  applyMarks(doc)
  shownCss = frameCss[i] ?? new Map()
  void applyLiveCss(doc).then(() => {
    pinPreviewViewportUnits(doc, viewportHeight.value)
    heights[i] = Math.max(200, doc.documentElement.scrollHeight)
  })
  const size = () => {
    heights[i] = Math.max(200, doc.documentElement.scrollHeight)
  }
  size()
  observer?.disconnect()
  observer = new ResizeObserver(size)
  observer.observe(doc.body)
  front.value = i
  ready.value = true
  emit('rendered', doc)
}

/** Scroll the outer box so a section is in view (used when it is picked in the outline or the review list). */
function scrollToBlock(id: string, smooth = true) {
  const el = docOf(front.value)?.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`)
  const box = host.value
  const stage = frameEls[front.value]!.value?.parentElement?.parentElement
  if (!el || !box || !stage) return
  const top = stage.offsetTop + el.offsetTop * scale.value
  const bottom = top + el.offsetHeight * scale.value
  if (top >= box.scrollTop && bottom <= box.scrollTop + box.clientHeight) return
  box.scrollTo({ top: Math.max(0, top - 24), behavior: smooth ? 'smooth' : 'auto' })
}
/** Scroll the outer box to an element of the page (the footer, say). */
function scrollToSelector(selector: string, smooth = true) {
  const el = docOf(front.value)?.querySelector<HTMLElement>(selector)
  const box = host.value
  const stage = frameEls[front.value]!.value?.parentElement?.parentElement
  if (!el || !box || !stage) return
  box.scrollTo({ top: Math.max(0, stage.offsetTop + el.offsetTop * scale.value - 24), behavior: smooth ? 'smooth' : 'auto' })
}
const frameDocument = () => docOf(front.value)
defineExpose({ scrollToBlock, scrollToSelector, frameDocument })

watch(() => [props.doc, props.payload], () => schedule(), { deep: true })
watch(() => [props.pageId, props.path, mediaVersion.value], () => schedule(0))
watch(() => [props.selectedId, props.marks], () => applyMarks(docOf(front.value)), { deep: true })
watch(() => props.liveCss, () => {
  const doc = docOf(front.value)
  void applyLiveCss(doc).then(() => {
    if (doc) pinPreviewViewportUnits(doc, viewportHeight.value)
  })
}, { deep: true })
watch(
  () => props.selectedId,
  (id) => id && nextTick(() => scrollToBlock(id)),
)
watch([width, viewportHeight], () =>
  nextTick(() => {
    const doc = docOf(front.value)
    if (!doc) return
    pinPreviewViewportUnits(doc, viewportHeight.value)
    heights[front.value] = Math.max(200, doc.documentElement.scrollHeight)
  }),
)

onMounted(() => {
  measureHost()
  hostRo = new ResizeObserver(measureHost)
  if (host.value) hostRo.observe(host.value)
  void render()
})
onBeforeUnmount(() => {
  unmounted = true
  hostRo?.disconnect()
  observer?.disconnect()
  if (timer) clearTimeout(timer)
})
</script>

<template>
  <div ref="host" tabindex="0" class="relative min-h-0 min-w-0 flex-1 overflow-auto" data-rendered-page>
    <p v-if="scale < 1" class="pointer-events-none sticky top-2 z-10 m-0 flex justify-center"><span class="rounded-full bg-gray-900/70 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur">{{ Math.round(scale * 100) }}%</span></p>
    <p v-if="error" class="sticky top-0 z-10 m-0 border-b border-amber-300 bg-amber-50 px-4 py-1 text-center text-xs text-amber-900" role="status">{{ error }} Showing the last version that could be drawn.</p>
    <slot name="above" />
    <div class="flex justify-center p-6" @click.self="emit('select', null)">
      <div class="relative overflow-hidden rounded-lg shadow-xl ring-1 ring-gray-900/5" :style="{ width: `${width * scale}px`, height: `${height * scale}px` }">
        <div class="absolute left-0 top-0 origin-top-left" :style="{ width: `${width}px`, height: `${height}px`, transform: `scale(${scale})` }">
          <iframe
            ref="frameA"
            sandbox="allow-same-origin"
            :title="front === 0 ? 'Page preview' : 'Next page preview'"
            :aria-hidden="front === 0 ? undefined : 'true'"
            :tabindex="front === 0 ? undefined : -1"
            class="absolute left-0 top-0 block border-0 bg-white"
            :class="front === 0 && ready ? 'visible' : 'invisible'"
            :style="{ width: `${width}px`, height: `${heights[0]}px` }"
            :data-front="front === 0 ? '' : undefined"
            @load="onLoad(0)"
          />
          <iframe
            ref="frameB"
            sandbox="allow-same-origin"
            :title="front === 1 ? 'Page preview' : 'Next page preview'"
            :aria-hidden="front === 1 ? undefined : 'true'"
            :tabindex="front === 1 ? undefined : -1"
            class="absolute left-0 top-0 block border-0 bg-white"
            :class="front === 1 && ready ? 'visible' : 'invisible'"
            :style="{ width: `${width}px`, height: `${heights[1]}px` }"
            :data-front="front === 1 ? '' : undefined"
            @load="onLoad(1)"
          />
        </div>
      </div>
    </div>
    <p v-if="!ready && !error" class="absolute inset-x-0 top-16 m-0 text-center text-sm text-gray-500">Drawing the page…</p>
    <slot name="below" />
  </div>
</template>
