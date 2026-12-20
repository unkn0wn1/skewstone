<script setup lang="ts">
const emit = defineEmits<{ message: [text: string]; error: [text: string] }>()
const { loading, saving, hook, view, url, events, secret, clearSecret, load, save, sendTest, toggle, revoke } = useAgentAlerts(
  (text) => emit('message', text),
  (text) => emit('error', text),
)
onMounted(load)
</script>

<template>
  <div>
    <p class="mb-4 max-w-2xl text-sm text-gray-600 dark:text-gray-400">Send a short message to an address you choose when an agent does something you want to hear about right away. Owners and admins are always emailed about publishes as well. A token that publishes more than its hourly threshold raises one alert here, with Revoke.</p>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading…</p>
    <ul v-if="view.volumeAlerts?.length" class="mb-6 max-w-2xl list-none space-y-2 p-0" data-testid="publish-volume-alerts">
      <li v-for="alert in view.volumeAlerts" :key="alert.tokenId + alert.at" class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-50">
        <p class="m-0">{{ alert.message }}</p>
        <FwbButton class="mt-2" size="sm" color="red" @click="revoke(alert.tokenId)">Revoke</FwbButton>
      </li>
    </ul>
    <form v-if="!loading && hook" class="max-w-2xl space-y-4" @submit.prevent="save">
      <FwbInput v-model="url" label="Alert address (https)" placeholder="https://hooks.example.org/agent-alerts" />
      <fieldset class="min-w-0 border-0 p-0">
        <legend class="mb-2 text-sm font-medium text-gray-900 dark:text-gray-100">Tell me when</legend>
        <label v-for="e in view.allEvents" :key="e.key" class="mb-2 flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
          <input type="checkbox" class="mt-0.5 rounded border-gray-300 dark:border-gray-600" :checked="events.includes(e.key)" @change="toggle(e.key, ($event.target as HTMLInputElement).checked)" />
          <span>{{ e.label }}</span>
        </label>
      </fieldset>
      <div>
        <FwbInput v-model="secret" type="password" :label="view.secretSet ? 'Signing secret (set; type a new one to replace it)' : 'Signing secret (optional, 8+ characters)'" autocomplete="off" />
        <p class="mt-1 mb-0 text-sm text-gray-500 dark:text-gray-400">If set, each alert carries an <code>x-sitebuilder-signature</code> header (HMAC-SHA256 of "timestamp.body") so the receiver can check it came from here. It is stored encrypted and never shown again.</p>
        <label v-if="view.secretSet" class="mt-2 flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200"><input v-model="clearSecret" type="checkbox" /> Remove the secret (send unsigned)</label>
      </div>
      <p class="m-0 text-sm text-gray-600 dark:text-gray-400">Alerts carry names, change titles and ids, never tokens, secrets or page text. Addresses inside a private network are refused, and redirects are not followed.</p>
      <div class="flex flex-wrap gap-2">
        <FwbButton type="submit" :disabled="saving">{{ saving ? 'Saving…' : 'Save' }}</FwbButton>
        <FwbButton type="button" color="light" :disabled="!view.url" @click="sendTest">Send a test alert</FwbButton>
      </div>
    </form>
  </div>
</template>
