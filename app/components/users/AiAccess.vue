<script setup lang="ts">
// AI access for one person: their tokens (metadata only), issue, regenerate and revoke. A token acts as the person,
// with their role on this site. The secret shows once, with the MCP setup line.
import { claudeSnippet, mcpUrl, snippetSiteSlug } from '../../utils/ai-access'
import type { AiAccessToken } from '../../composables/useAiAccess'

const props = defineProps<{ userId: string; userName: string }>()
const { tokens, secret, error, busy, issue, load, regenerate: regenerateToken, revoke: revokeToken } = useAiAccess(() => props.userId)
const { sites, alias } = useSession()
const url = computed(() => (import.meta.client ? mcpUrl(window.location.origin, window.location.pathname, snippetSiteSlug(window.location.pathname, sites.value, alias.value)) : ''))
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : 'never')

const regenerate = (t: AiAccessToken) => confirm(`Make a new secret for "${t.name}"? The old one stops working at once.`) && regenerateToken(t)
const revoke = (t: AiAccessToken) => confirm(`Revoke "${t.name}"? Anything using it stops working.`) && revokeToken(t)
onMounted(load)
</script>

<template>
  <section class="space-y-3" data-testid="ai-access" :aria-label="`AI access for ${userName}`">
    <p class="m-0 text-sm text-gray-600 dark:text-gray-400">A token lets an AI assistant (for example Claude) work on this site as {{ userName }}, with the same role. It stops if they are deactivated.</p>
    <p v-if="error" class="m-0 text-sm text-red-700 dark:text-red-400">{{ error }}</p>
    <div v-if="secret" class="rounded-lg border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-700 dark:bg-emerald-950" data-testid="ai-secret">
      <p class="m-0 mb-1 text-sm font-semibold text-gray-900 dark:text-gray-100">Copy it now: it is shown once.</p>
      <code class="block break-all rounded bg-white p-2 text-xs text-gray-900 dark:bg-gray-900 dark:text-gray-100">{{ claudeSnippet(url, secret) }}</code>
      <FwbButton size="sm" color="light" class="mt-2" @click="secret = ''">I have copied it</FwbButton>
    </div>
    <ul class="m-0 list-none space-y-2 p-0">
      <li v-for="t in tokens" :key="t.id" class="flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
        <code>{{ t.prefix }}…</code> <span>{{ t.name }}</span>
        <span class="text-xs text-gray-500">{{ t.kind === 'oauth' ? 'app connection' : t.access === 'read' ? 'read only' : 'drafts and publish, as their role allows' }}<template v-if="t.kind === 'oauth' && t.redirectHost"> · {{ t.redirectHost }}</template> · made {{ when(t.createdAt) }} · last used {{ when(t.lastUsedAt) }} · expires {{ when(t.expiresAt) }}<template v-if="t.status === 'paused'"> · paused</template><template v-if="t.kind === 'oauth'"> · every site you can open</template></span>
        <FwbButton v-if="t.kind !== 'oauth'" size="xs" color="light" :disabled="busy" @click="regenerate(t)">Regenerate</FwbButton>
        <FwbButton size="xs" color="red" :disabled="busy" data-testid="ai-disconnect" @click="revoke(t)">{{ t.kind === 'oauth' ? 'Disconnect' : 'Revoke' }}</FwbButton>
      </li>
      <li v-if="!tokens.length" class="text-sm text-gray-500">No AI tokens.</li>
    </ul>
    <FwbButton size="sm" :disabled="busy" data-testid="ai-issue" @click="issue">Issue a token</FwbButton>
  </section>
</template>
