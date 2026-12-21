import { computed, ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { embedInputConfig, resolveEmbed } from '#shared/embeds'
import { EMBED_PROVIDER_KEYS } from '#shared/settings'

export interface EmbedItem {
  id: string
  provider: string
  name: string
  config: Record<string, string>
}

export function useEmbeds() {
  const items = ref<EmbedItem[]>([])
  const allowedProviders = ref<string[]>([...EMBED_PROVIDER_KEYS])
  const embedHosts = ref<string[]>([])
  const embedAnyHost = ref(false)
  const loading = ref(true)
  const busy = ref(false)
  const error = ref('')
  const name = ref('')
  const provider = ref<string>('vimeo')
  const input = ref('')
  const organizationId = ref('')
  const resolved = computed(() => {
    const raw = input.value.trim()
    if (!raw) return null
    if (provider.value === 'virtuous_raise' && !organizationId.value.trim()) return null
    return resolveEmbed(provider.value, embedInputConfig(provider.value, input.value, organizationId.value), { embedHosts: embedHosts.value, embedAnyHost: embedAnyHost.value })
  })

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const data = await api<{ items: EmbedItem[]; allowedProviders: string[]; embedHosts: string[]; embedAnyHost: boolean }>('/embeds')
      items.value = data.items
      allowedProviders.value = data.allowedProviders
      embedHosts.value = data.embedHosts
      embedAnyHost.value = data.embedAnyHost
      if (!allowedProviders.value.includes(provider.value) && allowedProviders.value[0]) provider.value = allowedProviders.value[0]
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not load embeds.'
    } finally {
      loading.value = false
    }
  }

  async function add() {
    if (!resolved.value?.ok || !name.value.trim()) return
    busy.value = true
    error.value = ''
    try {
      await api('/embeds', { method: 'POST', body: { provider: provider.value, name: name.value.trim(), config: embedInputConfig(provider.value, input.value, organizationId.value) } })
      name.value = ''
      input.value = ''
      organizationId.value = ''
      await load()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not add that embed.'
    } finally {
      busy.value = false
    }
  }

  async function remove(item: EmbedItem) {
    busy.value = true
    error.value = ''
    try {
      await api(`/embeds/${item.id}`, { method: 'DELETE' })
      await load()
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : 'Could not delete that embed.'
    } finally {
      busy.value = false
    }
  }

  return { items, allowedProviders, loading, busy, error, name, provider, input, organizationId, resolved, load, add, remove }
}
