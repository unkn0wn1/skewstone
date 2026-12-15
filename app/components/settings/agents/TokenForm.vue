<script setup lang="ts">
import { api, ApiError } from '../../../utils/api'
import type { AgentTokenItem } from '../../../utils/agents'

const props = defineProps<{ token?: AgentTokenItem }>()
const emit = defineEmits<{ saved: [message: string, secret?: string]; cancel: [] }>()

const editing = computed(() => !!props.token)
const name = ref(props.token?.name ?? '')
const access = ref<'read' | 'draft'>(props.token?.access ?? 'draft')
const days = ref(props.token ? '' : '90')
const never = ref(false)
const keepExpiry = ref(true)
const ips = ref((props.token?.ipAllow ?? []).join(', '))
const busy = ref(false)
const error = ref('')

function expiryFields(): Record<string, unknown> {
  if (never.value) return { expiresAt: null }
  if (days.value.trim() === '') return {}
  return { expiresInDays: Number(days.value) }
}

async function save() {
  busy.value = true
  error.value = ''
  try {
    const ipAllow = ips.value.split(/[,\s]+/).filter(Boolean)
    const base = { name: name.value.trim(), access: access.value, ipAllow: ipAllow.length ? ipAllow : null }
    if (props.token) {
      const body: Record<string, unknown> = { ...base }
      if (!keepExpiry.value) Object.assign(body, expiryFields())
      await api(`/agent/tokens/${props.token.id}`, { method: 'PATCH', body })
      emit('saved', `Saved "${base.name}".`)
    } else {
      const made = await api<{ secret: string }>('/agent/tokens', { method: 'POST', body: { ...base, ...expiryFields() } })
      emit('saved', `Made "${base.name}".`, made.secret)
    }
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : 'Could not save that token.'
  } finally {
    busy.value = false
  }
}

const currentExpiry = computed(() => (props.token?.expiresAt ? new Date(props.token.expiresAt).toLocaleString() : 'does not expire'))
</script>

<template>
  <form class="max-w-3xl space-y-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4" :aria-label="editing ? 'Edit token' : 'New token'" @submit.prevent="save">
    <h3 class="m-0 text-base font-semibold text-gray-900 dark:text-gray-100">{{ editing ? `Edit "${token!.name}"` : 'Make a token' }}</h3>
    <FwbAlert v-if="error" type="danger">{{ error }}</FwbAlert>
    <FwbInput v-model="name" label="Name" placeholder="Claude Code, privacy policy" required />
    <fieldset class="min-w-0 border-0 p-0">
      <legend class="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">Access</legend>
      <label class="mr-4 inline-flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200"><input v-model="access" type="radio" value="draft" /> Read and make drafts</label>
      <label class="inline-flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200"><input v-model="access" type="radio" value="read" /> Read only</label>
    </fieldset>
    <p class="m-0 text-sm text-gray-600 dark:text-gray-400">The token acts as you. It can edit and publish exactly what your role can in the builder, nothing more and nothing less. A page goes live only at a public address the person has confirmed.</p>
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
