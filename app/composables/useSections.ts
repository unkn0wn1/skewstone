import { computed, onBeforeUnmount, ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { parseDefaults, type SectionTypeItem } from '../utils/section-types'

function messages(err: unknown): string[] {
  if (!(err instanceof ApiError)) return ['Something went wrong.']
  const fields = Array.isArray(err.details.fields) ? (err.details.fields as { path?: string; message?: string }[]) : []
  return fields.length ? fields.map((f) => `${f.path}: ${f.message}`) : [err.message]
}

export function useSections(canGlass: () => boolean) {
  const items = ref<SectionTypeItem[]>([])
  const loading = ref(true)
  const loadError = ref('')
  const notice = ref('')
  const errors = ref<string[]>([])
  const busy = ref(false)
  const selected = ref<string | null>(null)
  const css = ref('')
  const defaultsText = ref('{}')
  const payload = ref<Record<string, unknown> | null>(null)
  const expanded = ref(false)
  const glassOn = ref(true)
  const glassTint = ref('')
  let timer: ReturnType<typeof setTimeout> | null = null
  const current = computed(() => items.value.find((item) => item.type === selected.value) ?? null)
  const parsedOrNull = () => parseDefaults(defaultsText.value)
  const glassOf = () => (glassOn.value ? (glassTint.value ? { tint: glassTint.value } : null) : { off: true, ...(glassTint.value ? { tint: glassTint.value } : {}) })

  /** Redraw the preview a moment after typing stops. Bad defaults JSON keeps the last good preview. */
  function refreshPreview(wait = 400) {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      const defaults = parsedOrNull()
      if (selected.value && defaults) payload.value = { type: selected.value, css: css.value, defaults }
    }, wait)
  }

  function select(type: string) {
    const item = items.value.find((row) => row.type === type)
    if (!item) return
    selected.value = type
    css.value = item.css
    defaultsText.value = JSON.stringify(item.defaults, null, 2)
    glassOn.value = !item.glass?.off
    glassTint.value = item.glass?.tint ?? ''
    errors.value = []
    notice.value = ''
    refreshPreview(0)
  }

  async function load() {
    try {
      items.value = (await api<{ components: SectionTypeItem[] }>('/components')).components
      const first = items.value[0]
      if (first) select(first.type)
    } catch (err) {
      loadError.value = err instanceof ApiError ? err.message : 'Section types could not be loaded.'
    } finally {
      loading.value = false
    }
  }

  async function save() {
    const defaults = parsedOrNull()
    if (!current.value) return
    if (!defaults) return void (errors.value = ['Defaults must be a JSON object, for example {"text": "..."}.'])
    busy.value = true
    errors.value = []
    try {
      const glass = current.value.glassKind && canGlass() ? { glass: glassOf() } : {}
      const saved = await api<{ css: string; defaults: Record<string, unknown>; rebuilding: boolean; glass?: SectionTypeItem['glass'] }>('/components', { method: 'PUT', body: { type: current.value.type, css: css.value, defaults, ...glass } })
      Object.assign(current.value, { css: saved.css, defaults: saved.defaults, ...(saved.glass !== undefined ? { glass: saved.glass } : {}) })
      defaultsText.value = JSON.stringify(saved.defaults, null, 2)
      notice.value = saved.rebuilding ? 'Saved. The live site is being rebuilt with the new CSS.' : 'Saved.'
    } catch (err) {
      errors.value = messages(err)
    } finally {
      busy.value = false
    }
  }

  onBeforeUnmount(() => timer && clearTimeout(timer))

  return { items, loading, loadError, notice, errors, busy, selected, css, defaultsText, payload, expanded, glassOn, glassTint, current, refreshPreview, select, load, save }
}
