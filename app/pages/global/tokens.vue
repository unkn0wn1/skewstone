<script setup lang="ts">
import GlobalNav from '../../components/global/GlobalNav.vue'
import { timeAgo } from '../../utils/format'

definePageMeta({ layout: 'builder' })
const capabilities = useCapabilities()
const { loading, error, saved, tokens, load, setStatus, revoke } = useGlobalTokens()

function sitesLabel(token: { siteIds?: string[] | null; sites?: { name: string }[] | null }) {
  if (token.siteIds == null) return 'Every site the owner can open'
  return (token.sites ?? []).map((site) => site.name).join(', ') || 'Named sites'
}

onMounted(() => {
  if (capabilities.can('system.read')) void load()
})
</script>

<template>
  <div class="sb-page">
    <GlobalNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Tokens</h1>
      </template>
    </GlobalNav>
    <p v-if="!capabilities.can('system.read')" class="text-gray-600 dark:text-gray-400">Only an operator can do that.</p>
    <template v-else>
      <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">Bearer tokens and app connections across the install. Pause or revoke one token here. Pause all agents stays on each site's Agents screen. An app connection cannot be rotated.</p>
      <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
      <FwbAlert v-else-if="saved" type="success" class="mb-4">{{ saved }}</FwbAlert>
      <p v-if="loading" class="text-gray-500">Loading…</p>
      <ul v-else class="m-0 list-none space-y-3 p-0 text-sm">
        <li v-for="token in tokens" :key="token.id" class="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
          <p class="m-0 font-medium text-gray-900 dark:text-gray-100">
            {{ token.kind === 'oauth' ? (token.clientName || token.name) : token.name }}
            <span v-if="token.kind === 'oauth'" class="font-normal text-gray-500"> · {{ token.redirectHost }}</span>
          </p>
          <p class="mt-1 mb-0 text-gray-600 dark:text-gray-400">
            {{ token.ownerName }} · {{ sitesLabel(token) }} · {{ token.access === 'draft' ? 'Read and edit' : 'Read only' }} · {{ token.status }}
            · {{ token.lastUsedAt ? `Last used ${timeAgo(token.lastUsedAt)}` : 'Never used' }}
          </p>
          <div class="mt-2 flex flex-wrap gap-2">
            <FwbButton v-if="token.status === 'active'" size="sm" color="alternative" @click="setStatus(token, 'paused')">Pause</FwbButton>
            <FwbButton v-if="token.status === 'paused' && token.kind !== 'oauth'" size="sm" @click="setStatus(token, 'active')">Resume</FwbButton>
            <FwbButton v-if="token.status !== 'revoked'" size="sm" color="red" @click="revoke(token)">Revoke</FwbButton>
          </div>
        </li>
        <li v-if="!tokens.length" class="text-gray-500">No tokens yet.</li>
      </ul>
    </template>
  </div>
</template>
