import { ref } from 'vue'

export interface ConsentSiteView {
  id: string
  name: string
  role: string
  marked: boolean
}

export interface ConsentView {
  clientName: string
  redirectHost: string
  loopback: boolean
  personName: string
  operator: boolean
  sites: ConsentSiteView[]
  choices: Array<'read' | 'draft'>
  refused: string | null
}

export function useOAuthConsent(id: () => string) {
  const view = ref<ConsentView | null>(null)
  const error = ref('')
  const busy = ref(false)
  const access = ref<'read' | 'draft'>('read')

  async function load() {
    error.value = ''
    try {
      view.value = await $fetch<ConsentView>(`/oauth/transactions/${id()}`)
      access.value = view.value.choices.includes('draft') ? 'draft' : 'read'
    } catch {
      error.value = 'This connection request has expired. Start again from the app.'
    }
  }

  async function decide(decision: 'allow' | 'deny') {
    busy.value = true
    error.value = ''
    try {
      const result = await $fetch<{ redirect?: string }>(`/oauth/transactions/${id()}`, { method: 'POST', body: { decision, access: access.value } })
      if (result.redirect) window.location.assign(result.redirect)
    } catch {
      error.value = 'That did not go through. Reload the page and try again.'
      busy.value = false
    }
  }

  return { view, error, busy, access, load, decide }
}
