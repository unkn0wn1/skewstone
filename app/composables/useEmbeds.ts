import { computed, ref } from 'vue'
import { api, ApiError } from '../utils/api'
import { embedInputConfig, raiseFormKind, resolveEmbed, type RaiseFormKind } from '#shared/embeds'
import { EMBED_PROVIDER_KEYS } from '#shared/settings'

export interface EmbedItem {
  id: string
  provider: string
  name: string
  config: Record<string, string>
}

function failMessage(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback
}

async function runBusy(busy: { value: boolean }, error: { value: string }, fallback: string, work: () => Promise<void>) {
  busy.value = true
  error.value = ''
  try {
    await work()
  } catch (err) {
    error.value = failMessage(err, fallback)
  } finally {
    busy.value = false
  }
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
  const formKind = ref<RaiseFormKind>('donation')
  const resolved = computed(() => {
    const raw = input.value.trim()
    if (!raw) return null
    if (provider.value === 'virtuous_raise' && !organizationId.value.trim()) return null
    return resolveEmbed(provider.value, embedInputConfig(provider.value, input.value, organizationId.value, formKind.value), { embedHosts: embedHosts.value, embedAnyHost: embedAnyHost.value })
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
      error.value = failMessage(err, 'Could not load embeds.')
    } finally {
      loading.value = false
    }
  }

  async function add() {
    if (!resolved.value?.ok || !name.value.trim()) return
    await runBusy(busy, error, 'Could not add that embed.', async () => {
      await api('/embeds', { method: 'POST', body: { provider: provider.value, name: name.value.trim(), config: embedInputConfig(provider.value, input.value, organizationId.value, formKind.value) } })
      name.value = ''
      input.value = ''
      organizationId.value = ''
      formKind.value = 'donation'
      await load()
    })
  }

  async function setKind(item: EmbedItem, kind: RaiseFormKind) {
    await runBusy(busy, error, 'Could not change that form.', async () => {
      await api(`/embeds/${item.id}`, { method: 'PATCH', body: { kind, reason: 'Set the Raise form kind in Forms and embeds.' } })
      await load()
    })
  }

  async function remove(item: EmbedItem) {
    await runBusy(busy, error, 'Could not delete that embed.', async () => {
      await api(`/embeds/${item.id}`, { method: 'DELETE' })
      await load()
    })
  }

  return { items, allowedProviders, loading, busy, error, name, provider, input, organizationId, formKind, resolved, load, add, setKind, remove, raiseFormKind }
}
