<script setup lang="ts">
import LayoutPicker from './LayoutPicker.vue'
import { PAGE_LIST_CARD_MAX, PAGE_LIST_DEFAULT_LIMIT } from '#shared/budgets'

const props = defineProps<{ section: Record<string, unknown> }>()
const emit = defineEmits<{ 'update:modelValue': [props: Record<string, unknown>] }>()

const { pages, templates, error } = usePageChoices()

type Kind = 'folder' | 'type' | 'pages'
type Sort = 'newest' | 'oldest' | 'title' | 'manual'
type Layout = 'cards' | 'plain' | 'overlay' | 'rows'

interface Pin {
  pageId: string
  until?: string
}

const layoutNames: Record<Layout, string> = { cards: 'Cards', plain: 'Plain', overlay: 'Overlay', rows: 'Rows' }
const sortNames: Record<Sort, string> = { newest: 'Newest', oldest: 'Oldest', title: 'Title', manual: 'Manual' }

function asKind(value: unknown): Kind {
  return value === 'type' || value === 'pages' || value === 'folder' ? value : 'folder'
}

function sourceOf(section: Record<string, unknown>): { kind: Kind; path: string; pageType: string; pageIds: string[] } {
  const source = section.source
  if (!source || typeof source !== 'object') return { kind: 'folder', path: '/', pageType: '', pageIds: [] }
  const record = source as Record<string, unknown>
  return {
    kind: asKind(record.kind),
    path: typeof record.path === 'string' ? record.path : '/',
    pageType: typeof record.pageType === 'string' ? record.pageType : '',
    pageIds: Array.isArray(record.pageIds) ? record.pageIds.filter((id): id is string => typeof id === 'string') : [],
  }
}

function pinsOf(section: Record<string, unknown>): Pin[] {
  if (!Array.isArray(section.pins)) return []
  return section.pins.flatMap((pin) => {
    if (!pin || typeof pin !== 'object' || typeof (pin as { pageId?: unknown }).pageId !== 'string') return []
    const until = (pin as { until?: unknown }).until
    return [{ pageId: (pin as { pageId: string }).pageId, ...(typeof until === 'string' && until ? { until } : {}) }]
  })
}

function seeAllOf(section: Record<string, unknown>): { label: string; href: string } {
  const link = section.seeAll
  if (!link || typeof link !== 'object') return { label: '', href: '' }
  const record = link as { label?: unknown; href?: unknown }
  return { label: typeof record.label === 'string' ? record.label : '', href: typeof record.href === 'string' ? record.href : '' }
}

const source = computed(() => sourceOf(props.section))
const pins = computed(() => pinsOf(props.section))
const seeAll = computed(() => seeAllOf(props.section))
const seeLabel = ref(seeAll.value.label)
const seeHref = ref(seeAll.value.href)
watch(seeAll, (link) => {
  const stored = `${link.label}|${link.href}`
  const typed = `${seeLabel.value.trim().slice(0, 40)}|${seeHref.value.trim()}`
  if (stored === typed) return
  if (!link.label && !link.href && (seeLabel.value || seeHref.value)) return
  seeLabel.value = link.label
  seeHref.value = link.href
})
const sort = computed<Sort>(() => {
  const value = props.section.sort
  if (value === 'oldest' || value === 'title' || value === 'manual' || value === 'newest') return value
  return source.value.kind === 'pages' ? 'manual' : 'newest'
})
const layout = computed<Layout>(() => {
  const value = props.section.layout
  return value === 'plain' || value === 'overlay' || value === 'rows' || value === 'cards' ? value : 'cards'
})
const limit = computed(() => (typeof props.section.limit === 'number' ? props.section.limit : PAGE_LIST_DEFAULT_LIMIT))
const columns = computed(() => (props.section.columns === '2' || props.section.columns === '3' || props.section.columns === '4' ? props.section.columns : ''))
const background = computed(() => (props.section.background === 'card' || props.section.background === 'warm' || props.section.background === 'dark' ? props.section.background : ''))
const heading = computed(() => (typeof props.section.heading === 'string' ? props.section.heading : ''))
const tag = computed(() => (typeof props.section.tag === 'string' ? props.section.tag : ''))
const upcoming = computed(() => props.section.upcoming === true)

const folderOptions = computed(() => {
  const paths = new Set<string>(['/'])
  for (const page of pages.value) paths.add(page.path)
  return [...paths].map((path) => ({ value: path, name: path === '/' ? 'Home (everything except the home page)' : path }))
})

const pageOptions = computed(() => pages.value.map((page) => ({ value: page.id, name: `${page.title} (${page.path})` })))
const typeOptions = computed(() => templates.value.map((item) => ({ value: item.key, name: item.label })))
const sortOptions = computed(() => (source.value.kind === 'pages' ? ['manual'] : ['newest', 'oldest', 'title']))

function pageName(id: string): string {
  const page = pages.value.find((item) => item.id === id)
  return page ? `${page.title} (${page.path})` : id
}

function move<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const next = list.slice()
  const to = index + dir
  const item = next[index]
  if (!item || to < 0 || to >= next.length) return list
  next.splice(index, 1)
  next.splice(to, 0, item)
  return next
}

interface ListPatch {
  kind?: Kind
  path?: string
  pageType?: string
  pageIds?: string[]
  sort?: Sort
  limit?: number
  tag?: string
  pins?: Pin[]
  upcoming?: boolean
  seeAll?: { label: string; href: string }
  layout?: Layout
  columns?: string
  background?: string
  heading?: string
}

function listSource(kind: Kind, patch: ListPatch, pageIds: string[]) {
  if (kind === 'pages') return { kind, pageIds }
  if (kind === 'type') return { kind, pageType: patch.pageType ?? (source.value.pageType || templates.value[0]?.key || 'standard') }
  return { kind: 'folder' as const, path: patch.path ?? source.value.path }
}

function orderFor(kind: Kind, patch: ListPatch): Sort {
  if (kind === 'pages') return 'manual'
  if (patch.sort) return patch.sort
  if (sort.value === 'manual') return 'newest'
  return sort.value
}

function putText(out: Record<string, unknown>, key: string, value: string) {
  const trimmed = value.trim()
  if (trimmed) out[key] = trimmed
}

function addOptional(out: Record<string, unknown>, kind: Kind, patch: ListPatch) {
  const nextLayout = patch.layout ?? layout.value
  const nextColumns = patch.columns === undefined ? columns.value : patch.columns
  const nextSee = patch.seeAll ?? { label: seeLabel.value, href: seeHref.value }
  const nextPins = patch.pins ?? pins.value
  const nextTag = patch.tag === undefined ? tag.value : patch.tag
  const nextBackground = patch.background === undefined ? background.value : patch.background
  putText(out, 'heading', patch.heading === undefined ? heading.value : patch.heading)
  if (kind !== 'pages') putText(out, 'tag', nextTag.toLowerCase())
  if (nextPins.length) out.pins = nextPins.map((pin) => (pin.until ? { pageId: pin.pageId, until: pin.until } : { pageId: pin.pageId }))
  if (nextSee.label.trim() && nextSee.href.trim()) out.seeAll = { label: nextSee.label.trim().slice(0, 40), href: nextSee.href.trim() }
  if (nextLayout !== 'rows' && (nextColumns === '2' || nextColumns === '3' || nextColumns === '4')) out.columns = nextColumns
  if (nextBackground === 'card' || nextBackground === 'warm' || nextBackground === 'dark') out.background = nextBackground
}

function commit(patch: ListPatch) {
  const kind = patch.kind ?? source.value.kind
  const out: Record<string, unknown> = {
    source: listSource(kind, patch, patch.pageIds ?? source.value.pageIds),
    sort: orderFor(kind, patch),
    limit: Math.min(PAGE_LIST_CARD_MAX, Math.max(1, patch.limit ?? limit.value)),
    upcoming: patch.upcoming ?? upcoming.value,
    layout: patch.layout ?? layout.value,
  }
  addOptional(out, kind, patch)
  emit('update:modelValue', out)
}

function onSeeLabel(value: string) {
  seeLabel.value = value
  commit({})
}

function onSeeHref(value: string) {
  seeHref.value = value
  commit({})
}

function setKind(kind: string) {
  const next = asKind(kind)
  if (next === 'pages' && !source.value.pageIds.length) {
    const first = pages.value[0]
    if (!first) return
    commit({ kind: next, pageIds: [first.id], sort: 'manual' })
    return
  }
  commit({ kind: next, sort: next === 'pages' ? 'manual' : sort.value === 'manual' ? 'newest' : sort.value })
}

function addChosen(id: string) {
  if (!id || source.value.pageIds.includes(id) || source.value.pageIds.length >= PAGE_LIST_CARD_MAX) return
  commit({ pageIds: [...source.value.pageIds, id] })
}

function addPin(id: string) {
  if (!id || pins.value.some((pin) => pin.pageId === id) || pins.value.length >= 12) return
  commit({ pins: [...pins.value, { pageId: id }] })
}
</script>

<template>
  <div class="flex flex-col gap-4" data-testid="page-list-inspector">
    <p v-if="error" class="m-0 text-sm text-red-700 dark:text-red-300">{{ error }}</p>
    <FwbInput :model-value="heading" label="Heading" @update:model-value="commit({ heading: String($event) })" />
    <FwbSelect :model-value="source.kind" label="Show" :options="[{ value: 'folder', name: 'Folder' }, { value: 'type', name: 'Page type' }, { value: 'pages', name: 'Chosen pages' }]" @update:model-value="setKind(String($event))" />
    <FwbSelect v-if="source.kind === 'folder'" :model-value="source.path" label="Folder" :options="folderOptions" @update:model-value="commit({ path: String($event) })" />
    <FwbSelect v-else-if="source.kind === 'type'" :model-value="source.pageType" label="Page type" :options="typeOptions" @update:model-value="commit({ pageType: String($event) })" />
    <div v-else>
      <p class="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">Chosen pages</p>
      <ol class="m-0 list-none p-0">
        <li v-for="(id, index) in source.pageIds" :key="`${id}-${index}`" class="mb-1 flex items-center justify-between gap-2 text-sm text-gray-800 dark:text-gray-200">
          <span>{{ pageName(id) }}</span>
          <span class="flex gap-2">
            <button type="button" class="text-xs text-gray-600 hover:underline disabled:opacity-40 dark:text-gray-400" :disabled="index === 0" @click="commit({ pageIds: move(source.pageIds, index, -1) })">Up</button>
            <button type="button" class="text-xs text-gray-600 hover:underline disabled:opacity-40 dark:text-gray-400" :disabled="index === source.pageIds.length - 1" @click="commit({ pageIds: move(source.pageIds, index, 1) })">Down</button>
            <button type="button" class="text-xs text-gray-600 hover:underline disabled:opacity-40 dark:text-gray-400" :disabled="source.pageIds.length <= 1" @click="commit({ pageIds: source.pageIds.filter((_, at) => at !== index) })">Remove</button>
          </span>
        </li>
      </ol>
      <FwbSelect class="mt-2" label="Add a page" model-value="" :options="pageOptions" @update:model-value="addChosen(String($event))" />
    </div>
    <FwbSelect :model-value="sort" label="Order" :options="sortOptions.map((value) => ({ value, name: sortNames[value as Sort] }))" @update:model-value="commit({ sort: String($event) as Sort })" />
    <label class="flex flex-col gap-1 text-sm text-gray-800 dark:text-gray-200">
      How many
      <input
        type="number"
        min="1"
        :max="PAGE_LIST_CARD_MAX"
        class="rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
        :value="limit"
        @change="commit({ limit: Number(($event.target as HTMLInputElement).value) })"
      >
    </label>
    <label v-if="source.kind !== 'pages'" class="flex flex-col gap-1 text-sm text-gray-800 dark:text-gray-200">
      Tag
      <input
        type="text"
        class="rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
        :value="tag"
        placeholder="open-day"
        @change="commit({ tag: ($event.target as HTMLInputElement).value })"
      >
    </label>
    <label class="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
      <input type="checkbox" :checked="upcoming" @change="commit({ upcoming: ($event.target as HTMLInputElement).checked })">
      Upcoming only
    </label>
    <FwbInput :model-value="seeLabel" label="See all label" @update:model-value="onSeeLabel(String($event))" />
    <FwbInput :model-value="seeHref" label="See all link" @update:model-value="onSeeHref(String($event))" />
    <LayoutPicker label="Layout" :model-value="layout" :options="['cards', 'plain', 'overlay', 'rows']" :name-for="(value) => layoutNames[value as Layout] ?? value" @update:model-value="commit({ layout: $event as Layout })" />
    <FwbSelect v-if="layout !== 'rows'" :model-value="columns || 'auto'" label="Columns" :options="[{ value: 'auto', name: 'Default' }, { value: '2', name: '2' }, { value: '3', name: '3' }, { value: '4', name: '4' }]" @update:model-value="commit({ columns: String($event) === 'auto' ? '' : String($event) })" />
    <div>
      <p class="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">Pins</p>
      <ol class="m-0 list-none p-0">
        <li v-for="(pin, index) in pins" :key="`${pin.pageId}-${index}`" class="mb-2 text-sm text-gray-800 dark:text-gray-200">
          <div class="flex items-center justify-between gap-2">
            <span>{{ pageName(pin.pageId) }}</span>
            <span class="flex gap-2">
              <button type="button" class="text-xs text-gray-600 hover:underline disabled:opacity-40 dark:text-gray-400" :disabled="index === 0" @click="commit({ pins: move(pins, index, -1) })">Up</button>
              <button type="button" class="text-xs text-gray-600 hover:underline disabled:opacity-40 dark:text-gray-400" :disabled="index === pins.length - 1" @click="commit({ pins: move(pins, index, 1) })">Down</button>
              <button type="button" class="text-xs text-gray-600 hover:underline dark:text-gray-400" @click="commit({ pins: pins.filter((_, at) => at !== index) })">Remove</button>
            </span>
          </div>
          <label class="mt-1 flex flex-col gap-1 text-xs">
            Until
            <input
              type="date"
              class="rounded-lg border border-gray-300 bg-white p-2 text-sm dark:border-gray-600 dark:bg-gray-800"
              :value="pin.until ?? ''"
              @change="commit({ pins: pins.map((item, at) => at === index ? { pageId: item.pageId, ...((($event.target as HTMLInputElement).value) ? { until: ($event.target as HTMLInputElement).value } : {}) } : item) })"
            >
          </label>
        </li>
      </ol>
      <FwbSelect class="mt-2" label="Pin a page" model-value="" :options="pageOptions" @update:model-value="addPin(String($event))" />
    </div>
    <label class="block text-sm font-medium text-gray-900 dark:text-gray-100">
      Background
      <select class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-2 text-sm font-normal dark:border-gray-600 dark:bg-gray-900" :value="background" @change="commit({ background: ($event.target as HTMLSelectElement).value })">
        <option value="">None</option>
        <option value="card">Card</option>
        <option value="warm">Warm</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  </div>
</template>
