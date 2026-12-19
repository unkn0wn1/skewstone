import { ref } from 'vue'
import { api } from '../utils/api'

export interface PageChoice {
  id: string
  title: string
  path: string
  template: string
}

const PAGE_SIZE = 100

type PageRow = { id: string; title: string; path: string | null; template: string }

/** Every page, one API page at a time. The list route returns at most 100. */
export async function collectPageChoices(load: (page: number) => Promise<{ items: PageRow[]; total: number }>): Promise<PageChoice[]> {
  const collected: PageChoice[] = []
  let page = 1
  for (;;) {
    const data = await load(page)
    for (const item of data.items) {
      if (item.path) collected.push({ id: item.id, title: item.title, path: item.path, template: item.template })
    }
    if (data.items.length < PAGE_SIZE || page * PAGE_SIZE >= data.total) break
    page += 1
    if (page > 100) break
  }
  return collected
}

/** Pages and page types for the Page list inspector. */
export function usePageChoices() {
  const pages = ref<PageChoice[]>([])
  const templates = ref<{ key: string; label: string }[]>([])
  const error = ref('')

  async function load() {
    error.value = ''
    try {
      const [found, templateRes] = await Promise.all([
        collectPageChoices((page) => api<{ items: PageRow[]; total: number }>(`/pages?page=${page}&pageSize=${PAGE_SIZE}`)),
        api<{ items: { key: string; label: string }[] }>('/templates'),
      ])
      pages.value = found
      templates.value = templateRes.items
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Could not load pages.'
    }
  }

  void load()
  return { pages, templates, error, load }
}
