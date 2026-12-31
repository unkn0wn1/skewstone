<script setup lang="ts">
import type { PluginsIssue, PluginsProposal } from '../../../types/plugins'

const props = defineProps<{
  mode: null | 'proposals' | 'leftovers'
  busy: boolean
  proposals: PluginsProposal[]
  leftovers: { pluginId: string }[]
  cardErrors: Record<string, PluginsIssue[]>
  confirmPhrase: Record<string, string>
}>()

const emit = defineEmits<{
  close: []
  decideProposal: [id: string, action: 'approve' | 'reject']
  setPhrase: [pluginId: string, value: string]
  removeLeftover: [pluginId: string]
}>()

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.mode) emit('close')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <div v-if="mode" class="fixed inset-0 z-50 flex justify-end bg-gray-950/50 backdrop-blur-[1px]" role="dialog" aria-modal="true" @click.self="emit('close')">
      <div class="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl dark:bg-gray-900">
        <header class="flex items-center justify-between border-b border-gray-200 px-6 py-4 dark:border-gray-800">
          <h2 class="m-0 text-lg font-semibold text-gray-900 dark:text-white">
            {{ mode === 'proposals' ? 'Suggested plugin changes' : 'Saved settings left behind' }}
          </h2>
          <button type="button" class="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white" aria-label="Close" @click="emit('close')">
            <UiIcon name="close" :size="20" />
          </button>
        </header>

        <div class="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <template v-if="mode === 'proposals'">
            <p v-if="!proposals.length" class="m-0 text-sm text-gray-500 dark:text-gray-400">No pending plugin changes.</p>
            <article v-for="proposal in proposals" :key="proposal.id" class="rounded-lg border border-gray-200 p-4 dark:border-gray-700">
              <div class="flex items-center justify-between gap-2">
                <h3 class="m-0 text-sm font-semibold text-gray-900 dark:text-white">{{ proposal.agentLabel }}</h3>
                <span class="rounded-full border border-gray-300 px-2 py-0.5 text-xs text-gray-700 dark:border-gray-600 dark:text-gray-300">{{ proposal.trust }}</span>
              </div>
              <p class="mt-1 mb-0 font-mono text-xs text-gray-600 dark:text-gray-400">{{ proposal.pluginId }} · v{{ proposal.version }}</p>
              <p class="mt-2 mb-0 text-sm text-gray-700 dark:text-gray-300">{{ proposal.reason }}</p>
              <ul v-if="cardErrors[proposal.id]?.length" class="mt-3 mb-0 list-none space-y-1 p-0">
                <li v-for="issue in cardErrors[proposal.id]" :key="`${issue.path}-${issue.message}`" class="text-sm text-red-700 dark:text-red-400">{{ issue.path }}: {{ issue.message }}</li>
              </ul>
              <div class="mt-4 flex flex-wrap gap-2">
                <FwbButton type="button" size="sm" :disabled="busy" @click="emit('decideProposal', proposal.id, 'approve')">Approve</FwbButton>
                <FwbButton color="light" type="button" size="sm" :disabled="busy" @click="emit('decideProposal', proposal.id, 'reject')">Reject</FwbButton>
              </div>
            </article>
          </template>

          <template v-else>
            <p class="m-0 text-sm text-gray-600 dark:text-gray-400">
              Removing saved settings is not undone from this screen. The activity log keeps a copy. To put the database back, use <NuxtLink to="/global/backups" class="text-blue-700 underline dark:text-blue-300">Backups</NuxtLink>.
            </p>
            <p v-if="!leftovers.length" class="m-0 text-sm text-gray-500 dark:text-gray-400">No leftover settings.</p>
            <article v-for="item in leftovers" :key="item.pluginId" class="space-y-3 rounded-lg border border-gray-200 p-4 dark:border-gray-700">
              <h3 class="m-0 font-mono text-sm font-semibold text-gray-900 dark:text-white">{{ item.pluginId }}</h3>
              <ul v-if="cardErrors[item.pluginId]?.length" class="m-0 list-none space-y-1 p-0">
                <li v-for="issue in cardErrors[item.pluginId]" :key="`${issue.path}-${issue.message}`" class="text-sm text-red-700 dark:text-red-400">{{ issue.path }}: {{ issue.message }}</li>
              </ul>
              <FwbInput
                :model-value="confirmPhrase[item.pluginId] ?? ''"
                label='Type "remove plugin data" to confirm'
                @update:model-value="emit('setPhrase', item.pluginId, String($event ?? ''))"
              />
              <FwbButton
                color="light"
                type="button"
                size="sm"
                :disabled="busy || confirmPhrase[item.pluginId] !== 'remove plugin data'"
                @click="emit('removeLeftover', item.pluginId)"
              >
                Remove plugin data
              </FwbButton>
            </article>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>
