<script setup lang="ts">
import { holds } from '#shared/capabilities'
import { when, type AgentTokenItem } from '../../../utils/agents'

const props = defineProps<{
  tokens: AgentTokenItem[]
  address: string
  oneSite: boolean
  enabled: boolean
  busy: boolean
}>()
const emit = defineEmits<{ copy: [text: string]; toggle: [enabled: boolean]; pause: [token: AgentTokenItem]; resume: [token: AgentTokenItem]; revoke: [token: AgentTokenItem] }>()

const { capabilities } = useSession()
const canManage = computed(() => holds(capabilities.value, 'settings.manage'))
const apps = computed(() => props.tokens.filter((token) => token.kind === 'oauth' && token.status !== 'revoked'))
const accessLabel = (token: AgentTokenItem) => (token.access === 'draft' ? 'Read and edit' : 'Read only')
</script>

<template>
  <section class="mb-6 rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800" aria-label="Connect an AI app" data-testid="connect-app">
    <h2 class="m-0 text-base font-semibold text-gray-900 dark:text-gray-100">Connect an AI app</h2>
    <p class="m-0 mt-1 text-sm text-gray-600 dark:text-gray-400">Paste this address into ChatGPT, Claude or Grok. The app sends you here to sign in and allow it. The connection lasts 30 days and follows the sites you can open.</p>
    <p v-if="oneSite" class="m-0 mt-1 text-sm text-gray-600 dark:text-gray-400">This install has one site, so this address is that site.</p>
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <code class="min-w-0 flex-1 break-all rounded bg-gray-50 p-2 text-sm text-gray-900 dark:bg-gray-900 dark:text-gray-100" data-testid="mcp-address">{{ address }}</code>
      <FwbButton size="sm" color="light" data-testid="copy-mcp-address" @click="emit('copy', address)">Copy</FwbButton>
    </div>
    <div v-if="canManage" class="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 pt-4 dark:border-gray-700">
      <p class="m-0 text-sm text-gray-800 dark:text-gray-200">{{ enabled ? 'AI apps can connect to this site.' : 'AI apps cannot connect to this site.' }}</p>
      <FwbButton size="sm" :color="enabled ? 'red' : 'default'" :disabled="busy" data-testid="app-connections-switch" @click="emit('toggle', !enabled)">{{ enabled ? 'Turn off' : 'Turn on' }}</FwbButton>
    </div>
    <h3 class="mb-2 mt-4 text-sm font-semibold text-gray-900 dark:text-gray-100">Connected apps</h3>
    <p v-if="!apps.length" class="m-0 text-sm text-gray-600 dark:text-gray-400">No app is connected.</p>
    <ul v-else class="m-0 list-none space-y-3 p-0">
      <li v-for="app in apps" :key="app.id" class="rounded-lg border border-gray-200 p-3 dark:border-gray-700" :data-testid="`app-${app.id}`">
        <p class="m-0 text-sm font-medium text-gray-900 dark:text-gray-100">{{ app.clientName || app.name }} <span class="font-normal text-gray-500">· {{ app.redirectHost }}</span></p>
        <p class="m-0 mt-1 text-xs text-gray-500 dark:text-gray-400">{{ accessLabel(app) }} · last used {{ when(app.lastUsedAt) }} · {{ app.status === 'paused' ? 'Paused' : 'Active' }} · Every site you can open</p>
        <div class="mt-2 flex flex-wrap gap-2">
          <FwbButton v-if="app.status === 'active'" size="xs" color="light" @click="emit('pause', app)">Pause</FwbButton>
          <FwbButton v-else size="xs" color="light" @click="emit('resume', app)">Resume</FwbButton>
          <FwbButton size="xs" color="red" @click="emit('revoke', app)">Revoke</FwbButton>
        </div>
      </li>
    </ul>
  </section>
</template>
