<script setup lang="ts">
import { describeRule, tokenWorksOn, when, type AgentTokenItem } from '../../../utils/agents'
import { mcpUrl, snippetSiteSlug } from '../../../utils/ai-access'
import ConnectApp from './ConnectApp.vue'
import TokenForm from './TokenForm.vue'

const emit = defineEmits<{ message: [text: string]; error: [text: string] }>()
const {
  loading, tokens, gatewayEnabled, allPaused, appConnections, agentOrigin, privateDoor, presets, actions, pausing, switching,
  load, setAllPaused: pauseAll, setAppConnections, setStatus, revoke: revokeToken,
} = useAgentTokenList(
  (text) => emit('message', text),
  (text) => emit('error', text),
)
const mode = ref<'list' | 'new'>('list')
const editingId = ref('')
const newSecret = ref('')

const labels = computed(() => Object.fromEntries(actions.value.map((a) => [a.key, a.label])))
const origin = computed(() => agentOrigin.value ?? (import.meta.client ? window.location.origin : ''))
const { sites, user, alias } = useSession()
// Several sites: /agent/s/<slug>/mcp. One site: /agent/mcp.
const mcpAddress = computed(() => (import.meta.client ? mcpUrl(origin.value, window.location.pathname, snippetSiteSlug(window.location.pathname, sites.value, alias.value)) : `${origin.value}/agent/mcp`))
const ordered = computed(() => [...tokens.value].filter((token) => token.kind !== 'oauth').sort((a, b) => Number(a.status === 'revoked') - Number(b.status === 'revoked')))
const oneSite = computed(() => sites.value.length < 2)

async function setAllPaused(paused: boolean) {
  if (paused && !confirm('Stop every agent token now? They all answer "paused" until you resume.')) return
  await pauseAll(paused)
}
function revoke(t: AgentTokenItem) {
  if (!confirm(`Revoke "${t.name}"? It stops working for good. This cannot be undone.`)) return
  return revokeToken(t)
}

function formSaved(message: string, secret?: string) {
  mode.value = 'list'
  editingId.value = ''
  if (secret) newSecret.value = secret
  emit('message', message)
  void load()
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    emit('message', 'Copied.')
  } catch {
    emit('error', 'Copy did not work. Select the text and copy it by hand.')
  }
}

const worksOn = (t: AgentTokenItem) => tokenWorksOn(t.siteIds ?? null, t.sites ?? sites.value, !t.ownerUserId || t.ownerUserId === user.value?.id)
const statusClass = (t: AgentTokenItem) => (t.status === 'active' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100' : t.status === 'paused' ? 'bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100' : 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200')
const statusLabel = (t: AgentTokenItem) => (t.status === 'paused' ? 'Paused' : t.status === 'revoked' ? 'Revoked' : 'Active')

onMounted(load)
defineExpose({ reload: load })
</script>

<template>
  <div>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading tokens…</p>
    <template v-else>
      <FwbAlert v-if="privateDoor" type="info" class="mb-4" data-testid="demo-agent-door">
        On the public demo, agents connect through a private address that only the Skewstone team's network can reach<template v-if="agentOrigin">: <code class="break-all">{{ mcpAddress }}</code></template>. A token works only on this copy of the demo. It stops working when you reset the demo, after two hours without use, or after 24 hours. Up to three tokens, with lower rate limits.
      </FwbAlert>
      <FwbAlert v-else-if="!gatewayEnabled" type="warning" class="mb-4">
        The agent gateway is switched off on this server, so no token works yet. Unset <code>SITEBUILDER_AGENT_GATEWAY</code> or set it to <code>1</code>, then restart. You can still make and edit tokens here.
      </FwbAlert>

      <ConnectApp :tokens="tokens" :address="mcpAddress" :one-site="oneSite" :enabled="appConnections" :busy="switching" @copy="copy" @toggle="setAppConnections" @pause="setStatus($event, 'paused')" @resume="setStatus($event, 'active')" @revoke="revoke" />

      <section class="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4" :class="allPaused ? 'border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950' : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800'" aria-label="Kill switch">
        <div class="min-w-0 flex-1">
          <h2 class="m-0 text-base font-semibold text-gray-900 dark:text-gray-100">{{ allPaused ? 'All agents are paused' : 'Agents are running' }}</h2>
          <p class="m-0 mt-1 text-sm text-gray-600 dark:text-gray-400">{{ allPaused ? 'Every token answers "paused" until you resume. Nothing an agent does reaches the site.' : 'The kill switch stops every token at once. Use it if something looks wrong.' }}</p>
        </div>
        <FwbButton :color="allPaused ? 'default' : 'red'" :disabled="pausing" @click="setAllPaused(!allPaused)">{{ allPaused ? 'Resume all agents' : 'Pause all agents' }}</FwbButton>
      </section>

      <section v-if="newSecret" class="mb-6 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950 p-4" aria-label="New token secret">
        <h2 class="m-0 text-base font-semibold text-gray-900 dark:text-gray-100">Copy the secret now</h2>
        <p class="mt-1 mb-2 text-sm text-gray-700 dark:text-gray-300">It is shown once and cannot be shown again. Only a fingerprint is stored.</p>
        <code class="block break-all rounded bg-white dark:bg-gray-900 p-2 text-sm text-gray-900 dark:text-gray-100" data-testid="new-secret">{{ newSecret }}</code>
        <p class="mt-2 mb-2 text-sm text-gray-700 dark:text-gray-300">For Claude Code: <code class="break-all">claude mcp add --transport http sitebuilder {{ mcpAddress }} --header "Authorization: Bearer {{ newSecret }}"</code></p>
        <div class="flex gap-2"><FwbButton size="sm" @click="copy(newSecret)">Copy secret</FwbButton><FwbButton size="sm" color="light" @click="newSecret = ''">I have copied it</FwbButton></div>
      </section>

      <div class="mb-4 flex items-center justify-between gap-3">
        <h2 class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">Tokens</h2>
        <FwbButton v-if="mode === 'list'" @click="mode = 'new'; editingId = ''">Make a token</FwbButton>
      </div>
      <TokenForm v-if="mode === 'new'" class="mb-6" :sites="sites" :viewer-id="user?.id ?? null" :presets="presets" :actions="actions" @saved="formSaved" @cancel="mode = 'list'" />

      <p v-if="!tokens.length && mode === 'list'" class="text-sm text-gray-600 dark:text-gray-400">No tokens yet. Make one to let an AI assistant work on this site.</p>
      <ul class="m-0 list-none space-y-3 p-0">
        <li v-for="t in ordered" :key="t.id" class="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4" :data-testid="`token-${t.id}`">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <h3 class="m-0 break-words text-base font-semibold text-gray-900 dark:text-gray-100">{{ t.name }}</h3>
              <p class="m-0 mt-1 text-xs text-gray-500 dark:text-gray-400"><code>{{ t.prefix }}…</code> · {{ t.access === 'draft' ? 'full access' : 'read only' }} · last used {{ when(t.lastUsedAt) }} · expires {{ when(t.expiresAt) }}<template v-if="t.ipAllow?.length"> · only from {{ t.ipAllow.join(', ') }}</template></p>
              <p class="m-0 mt-1 text-sm text-gray-800 dark:text-gray-200" data-testid="token-sites">Works on {{ worksOn(t) }}.</p>
            </div>
            <div class="flex flex-wrap gap-2">
              <span class="rounded px-2 py-0.5 text-xs font-medium" :class="statusClass(t)">{{ statusLabel(t) }}</span>
            </div>
          </div>
          <p v-if="t.pausedReason && t.status === 'paused'" class="mt-2 mb-0 text-sm text-amber-800 dark:text-amber-200">{{ t.pausedReason }}</p>
          <ul v-if="t.access === 'draft'" class="mt-3 mb-0 list-disc space-y-1 pl-5 text-sm text-gray-700 dark:text-gray-300">
            <li v-for="r in t.rules" :key="r.id"><strong>{{ r.label }}.</strong> {{ describeRule(r, labels) }}</li>
            <li v-if="!t.rules.length">No extra limits: it can do whatever its owner can, and publish it.</li>
          </ul>
          <div v-if="t.status !== 'revoked'" class="mt-3 flex flex-wrap gap-2">
            <FwbButton size="sm" color="light" @click="editingId = editingId === t.id ? '' : t.id; mode = 'list'">{{ editingId === t.id ? 'Close editor' : 'Edit limits and settings' }}</FwbButton>
            <FwbButton v-if="t.status === 'active'" size="sm" color="light" @click="setStatus(t, 'paused')">Pause</FwbButton>
            <FwbButton v-else size="sm" color="light" @click="setStatus(t, 'active')">Resume</FwbButton>
            <FwbButton size="sm" color="red" outline @click="revoke(t)">Revoke</FwbButton>
          </div>
          <TokenForm v-if="editingId === t.id" class="mt-4" :token="t" :sites="sites" :viewer-id="user?.id ?? null" :presets="presets" :actions="actions" @saved="formSaved" @cancel="editingId = ''" />
        </li>
      </ul>
    </template>
  </div>
</template>
