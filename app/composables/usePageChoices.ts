import { ref } from 'vue'
import { api } from '../utils/api'

export interface PageChoice {
  id: string
  title: string
  path: string
  template: string
}

/** Pages and page types for the Page list inspector. The list API returns at most 100. */
export function usePageChoices() {
  const pages = ref<PageChoice[]>([])
  const templates = ref<{ key: string; label: string }[]>([])
  const error = ref('')

  async function load() {
    error.value = ''
    try {
      const [pageRes, templateRes] = await Promise.all([
        api<{ items: { id: string; title: string; path: string | null; template: string }[] }>('/pages?pageSize=100'),
        api<{ items: { key: string; label: string }[] }>('/templates'),
      ])
      pages.value = pageRes.items.flatMap((item) => (item.path ? [{ id: item.id, title: item.title, path: item.path, template: item.template }] : []))
      templates.value = templateRes.items
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Could not load pages.'
    }
  }

  void load()
  return { pages, templates, error, load }
}
