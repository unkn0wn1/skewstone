<script setup lang="ts">
import { expirySentence, tokenReachSentence, type AgentTokenItem } from '../../../utils/agents'

const props = defineProps<{ token?: AgentTokenItem; sites?: { id: string; name: string }[]; viewerId?: string | null; viewerIsOperator?: boolean }>()
const emit = defineEmits<{ saved: [message: string, secret?: string]; cancel: [] }>()

const editing = computed(() => !!props.token)
const forSelf = computed(() => !props.token?.ownerUserId || props.token.ownerUserId === props.viewerId)
// updateAgentToken allows siteIds null for your own token, or for an operator's token when you can act as them.
const allowAllSites = computed(() => forSelf.value || (props.viewerIsOperator === true && props.token?.ownerIsOperator === true))
const { name, access, days, never, keepExpiry, ips, allSites, siteIds, busy, error, save } = useAgentTokenForm(
  () => props.token,
  (message, secret) => emit('saved', message, secret),
  () => ({ allowAllSites: allowAllSites.value }),
)
const expiry = computed(() => expirySentence(
  { editing: editing.value, keepExpiry: keepExpiry.value, never: never.value, days: days.value },
  props.token?.expiresAt ?? null,
))
const currentExpiry = computed(() => (props.token?.expiresAt ? new Date(props.token.expiresAt).toLocaleString() : 'does not expire'))
const choices = computed(() => {
  const byId = new Map((props.sites ?? []).map((site) => [site.id, site.name]))
  for (const site of props.token?.sites ?? []) if (!byId.has(site.id)) byId.set(site.id, site.name || site.id)
  for (const id of props.token?.siteIds ?? []) if (!byId.has(id)) byId.set(id, id)
  return [...byId].map(([id, name]) => ({ id, name }))
})
const siteNames = computed(() => siteIds.value.map((id) => choices.value.find((site) => site.id === id)?.name ?? id))
const siteSentence = computed(() => tokenReachSentence({ allSites: allSites.value, siteNames: siteNames.value, own: forSelf.value }))
const lockAllSites = computed(() => editing.value && !allowAllSites.value)

function pickSome() {
  if (!siteIds.value.length) siteIds.value = choices.value.map((site) => site.id)
}
function toggleSite(id: string, on: boolean) {
  siteIds.value = on ? [...siteIds.value, id] : siteIds.value.filter((site) => site !== id)
}
</script>

<template>
  <form class="max-w-3xl space-y-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4" :aria-label="editing ? 'Edit token' : 'New token'" @submit.prevent="save">
    <h3 class="m-0 text-base font-semibold text-gray-900 dark:text-gray-100">{{ editing ? `Edit "${token!.name}"` : 'Make a token' }}</h3>
    <FwbAlert v-if="error" type="danger">{{ error }}</FwbAlert>
    <FwbInput v-model="name" label="Name" placeholder="Claude Code, privacy policy" required />
    <fieldset class="min-w-0 space-y-1 border-0 p-0">
      <legend class="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">Access</legend>
      <label class="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200"><input v-model="access" type="radio" value="read" /> Read only</label>
      <div>
        <label class="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200"><input v-model="access" type="radio" value="draft" /> Full access</label>
        <p class="m-0 ml-6 text-sm text-gray-500 dark:text-gray-400">Everything your role can do, including publish.</p>
      </div>
    </fieldset>
    <fieldset class="min-w-0 space-y-1 border-0 p-0">
      <legend class="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">Sites</legend>
      <p class="m-0 text-sm text-gray-800 dark:text-gray-200" data-testid="token-sites-sentence">{{ siteSentence }}</p>
      <template v-if="choices.length">
        <label class="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
          <input v-model="allSites" type="radio" :value="true" :disabled="lockAllSites" /> {{ forSelf ? 'All your sites' : 'All sites its owner can open' }}
        </label>
        <label class="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
          <input v-model="allSites" type="radio" :value="false" @change="pickSome" /> Only these sites
        </label>
        <div v-if="!allSites" class="ml-6 space-y-1">
          <label v-for="site in choices" :key="site.id" class="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
            <input type="checkbox" :checked="siteIds.includes(site.id)" @change="toggleSite(site.id, ($event.target as HTMLInputElement).checked)" /> {{ site.name }}
          </label>
        </div>
      </template>
    </fieldset>
    <p v-if="expiry" class="m-0 text-sm text-gray-800 dark:text-gray-200" data-testid="token-expiry-sentence">{{ expiry }}</p>
    <p class="m-0 text-sm text-gray-600 dark:text-gray-400"><a href="https://docs.skewstone.com/guide/connect-ai.html#token-access" target="_blank" rel="noopener" class="underline">What each access level lets a token do</a></p>
    <div class="grid gap-3 sm:grid-cols-2">
      <div>
        <label v-if="editing" class="mb-2 flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200"><input v-model="keepExpiry" type="checkbox" /> Keep the current expiry ({{ currentExpiry }})</label>
        <template v-if="!editing || !keepExpiry">
          <label class="mb-2 flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200"><input v-model="never" type="checkbox" /> Does not expire</label>
          <FwbInput v-if="!never" v-model="days" type="number" min="1" label="Expires after this many days" />
          <p class="m-0 mt-1 text-sm text-gray-500 dark:text-gray-400">Leave the number empty for 90 days. “Does not expire” applies only when that box is ticked.</p>
        </template>
      </div>
      <FwbInput v-model="ips" label="Only from these IP addresses (blank = anywhere)" placeholder="203.0.113.7, 198.51.100.0/24" />
    </div>
    <div class="flex gap-2">
      <FwbButton type="submit" :disabled="busy || !name.trim()">{{ busy ? 'Saving…' : editing ? 'Save changes' : 'Make token' }}</FwbButton>
      <FwbButton color="light" type="button" @click="emit('cancel')">Cancel</FwbButton>
    </div>
  </form>
</template>
