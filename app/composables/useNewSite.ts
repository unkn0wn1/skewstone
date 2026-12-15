import { ref, watch } from 'vue'
import { api, ApiError } from '../utils/api'
import { suggestSlug } from '../utils/site-slug'
import { SITE_KITS } from '#shared/kits'

export interface NewSiteCreated {
  siteId: string
  slug: string
  drafts?: { path: string; title: string; checks: { message: string }[] }[]
}

export function useNewSite(onCreated: () => void) {
  const name = ref('')
  const slug = ref('')
  const slugTouched = ref(false)
  const kit = ref('')
  const includePages = ref(true)
  const busy = ref(false)
  const error = ref('')
  const created = ref<NewSiteCreated | null>(null)

  watch(name, (n) => { if (!slugTouched.value) slug.value = suggestSlug(n) })
  watch(kit, (key, prev) => {
    const label = key ? SITE_KITS[key as keyof typeof SITE_KITS]?.label ?? '' : ''
    const previous = prev ? SITE_KITS[prev as keyof typeof SITE_KITS]?.label ?? '' : ''
    if (!name.value || name.value === previous) name.value = label
  })

  async function create() {
    busy.value = true
    error.value = ''
    try {
      created.value = await api<NewSiteCreated>('/sites', {
        method: 'POST',
        body: {
          name: name.value,
          slug: slug.value || undefined,
          ...(kit.value ? { kit: kit.value, content: includePages.value } : {}),
        },
      })
      name.value = ''
      slug.value = ''
      slugTouched.value = false
      kit.value = ''
      includePages.value = true
      onCreated()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not create the site.'
    } finally {
      busy.value = false
    }
  }

  return { name, slug, slugTouched, kit, includePages, busy, error, created, create }
}
