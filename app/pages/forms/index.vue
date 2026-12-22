<script setup lang="ts">
import type { EmbedItem } from '../../composables/useEmbeds'
import { EMBED_INPUT_HINTS, EMBED_PROVIDER_LABELS, type EmbedProvider } from '#shared/embeds'
import { EMBED_PROVIDER_KEYS } from '#shared/settings'

definePageMeta({ layout: 'builder' })

const { items, allowedProviders, loading, busy, error, name, provider, input, organizationId, formKind, resolved, load, add, setKind, remove: deleteEmbed, raiseFormKind } = useEmbeds()

const providers = computed(() => EMBED_PROVIDER_KEYS.filter((key) => allowedProviders.value.includes(key)))
const hint = computed(() => EMBED_INPUT_HINTS[provider.value as EmbedProvider] ?? '')
const preview = computed(() => (resolved.value?.ok && resolved.value.view.src ? resolved.value.view : null))
const previewAttrs = computed(() => {
  if (!preview.value) return {}
  const attrs: Record<string, string> = {
    src: preview.value.src!,
    title: name.value.trim() || 'Embed preview',
    referrerpolicy: preview.value.referrerPolicy,
  }
  if (preview.value.sandbox) attrs.sandbox = preview.value.sandbox
  if (preview.value.allow) attrs.allow = preview.value.allow
  return attrs
})

function summary(item: EmbedItem): string {
  const config = item.config ?? {}
  if (typeof config.url === 'string') return config.url
  if (typeof config.videoId === 'string') return config.hash ? `${config.videoId} (${config.hash})` : config.videoId
  if (typeof config.eventId === 'string') return `${config.host ?? 'eventbrite'} ${config.eventId}`
  if (typeof config.formId === 'string') {
    const ids = config.organizationId ? `${config.formId} · org ${config.organizationId}` : config.formId
    return item.provider === 'virtuous_raise' ? `${ids} · ${raiseFormKind(config)}` : ids
  }
  return item.provider
}

const remove = (item: EmbedItem) => confirm(`Delete ${item.name}? Pages keep it until they are published again.`) && deleteEmbed(item)

onMounted(load)
</script>

<template>
  <div class="sb-page">
    <UiPageHeader title="Forms and embeds" description="Register a form or embed by name, then place it with the Embed or Donation form section. A Raise lead form uses Embed." />
    <p class="mb-6 max-w-2xl text-sm text-gray-600 dark:text-gray-400">
      Which providers and hosts pages may use is set in <NuxtLink to="/settings/security" class="text-blue-700 underline dark:text-blue-400">Settings › Security</NuxtLink>.
    </p>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading…</p>
    <template v-else>
      <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
      <p v-if="!items.length" class="mb-6 text-sm text-gray-600 dark:text-gray-400">No embeds yet.</p>
      <ul v-else class="m-0 mb-8 grid max-w-3xl list-none gap-3 p-0" data-testid="embed-list">
        <li v-for="item in items" :key="item.id" data-testid="embed-row" class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 p-4 dark:border-gray-700">
          <div class="min-w-0">
            <strong class="text-gray-900 dark:text-gray-100">{{ item.name }}</strong>
            <p class="m-0 text-sm text-gray-500 dark:text-gray-400">{{ EMBED_PROVIDER_LABELS[item.provider as EmbedProvider] ?? item.provider }}</p>
            <p class="m-0 break-all font-mono text-xs text-gray-600 dark:text-gray-300">{{ summary(item) }}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <label v-if="item.provider === 'virtuous_raise'" class="grid gap-1 text-xs font-medium text-gray-700 dark:text-gray-300">Kind
              <select :value="raiseFormKind(item.config)" :disabled="busy" data-testid="embed-kind-row" class="rounded-lg border border-gray-300 bg-white p-1 font-normal dark:border-gray-600 dark:bg-gray-800 dark:text-white" @change="setKind(item, ($event.target as HTMLSelectElement).value === 'lead' ? 'lead' : 'donation')">
                <option value="donation">Donation</option>
                <option value="lead">Lead</option>
              </select>
            </label>
            <FwbButton size="xs" color="red" :disabled="busy" data-testid="embed-delete" @click="remove(item)">Delete</FwbButton>
          </div>
        </li>
      </ul>
      <p class="mb-4 max-w-2xl text-xs text-gray-500 dark:text-gray-400">Deleting an embed takes it off the list. A page that already uses it keeps it until that page is published again.</p>

      <form class="max-w-xl" data-testid="embed-form" @submit.prevent="add">
        <h2 class="mb-3 text-lg font-semibold text-gray-900 dark:text-gray-100">Add an embed</h2>
        <label class="mb-3 grid gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">Name
          <input v-model="name" required maxlength="100" data-testid="embed-name" class="rounded-lg border border-gray-300 bg-white px-3 py-2 font-normal dark:border-gray-600 dark:bg-gray-800" />
        </label>
        <label class="mb-3 grid gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">Provider
          <select v-model="provider" data-testid="embed-provider" class="rounded-lg border border-gray-300 bg-white p-2 font-normal dark:border-gray-600 dark:bg-gray-800 dark:text-white">
            <option v-for="key in providers" :key="key" :value="key">{{ EMBED_PROVIDER_LABELS[key] }}</option>
          </select>
        </label>
        <label class="mb-1 grid gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">{{ provider === 'virtuous_raise' ? 'Raise form id' : 'URL or id' }}
          <input v-model="input" required data-testid="embed-input" class="rounded-lg border border-gray-300 bg-white px-3 py-2 font-normal dark:border-gray-600 dark:bg-gray-800" />
        </label>
        <p class="mb-3 text-sm text-gray-500 dark:text-gray-400">{{ hint }}</p>
        <label v-if="provider === 'virtuous_raise'" class="mb-1 grid gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">Organisation id
          <input v-model="organizationId" required data-testid="embed-org-id" class="rounded-lg border border-gray-300 bg-white px-3 py-2 font-normal dark:border-gray-600 dark:bg-gray-800" />
        </label>
        <p v-if="provider === 'virtuous_raise'" class="mb-3 text-sm text-gray-500 dark:text-gray-400">The number from data-organizationId in the Raise embed snippet. Register this site’s domain in Raise before the form will show. Use Virtuous CRM only for the older virtuous.embed.min.js forms.</p>
        <label v-if="provider === 'virtuous_raise'" class="mb-3 grid gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">Kind
          <select v-model="formKind" data-testid="embed-kind" class="rounded-lg border border-gray-300 bg-white p-2 font-normal dark:border-gray-600 dark:bg-gray-800 dark:text-white">
            <option value="donation">Donation form</option>
            <option value="lead">Lead form</option>
          </select>
        </label>
        <p v-if="provider === 'virtuous_raise'" class="mb-3 text-sm text-gray-500 dark:text-gray-400">A donation form keeps the donation box. A lead form, such as a newsletter signup, is an ordinary embed.</p>
        <p v-if="resolved && !resolved.ok" class="mb-3 text-sm text-red-700 dark:text-red-400">{{ resolved.error }}</p>
        <p v-else-if="resolved?.ok && !resolved.view.src" class="mb-3 text-sm text-gray-500 dark:text-gray-400">This form loads on the published page, not in this preview.</p>
        <iframe v-if="preview" data-testid="embed-preview" class="mb-4 w-full rounded-lg border border-gray-200 dark:border-gray-700" style="min-height: 20rem" v-bind="previewAttrs" />
        <FwbButton type="submit" :disabled="busy || !name.trim() || !resolved?.ok" data-testid="embed-add">{{ busy ? 'Adding…' : 'Add' }}</FwbButton>
      </form>
    </template>
  </div>
</template>
