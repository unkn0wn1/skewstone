<script setup lang="ts">
import { PROVIDER_DEFAULT_MODELS } from '#shared/ai-models'
import SettingsNav from '../../components/settings/SettingsNav.vue'
import { GEMINI_CUSTOM_SENTINEL } from '../../composables/useAiSettings'

definePageMeta({ layout: 'builder' })

const PROVIDERS = [
  { value: 'xai', name: 'xAI' },
  { value: 'openai', name: 'OpenAI' },
  { value: 'anthropic', name: 'Anthropic' },
  { value: 'gemini', name: 'Google Gemini' },
  { value: 'custom', name: 'Custom (OpenAI-compatible)' },
] as const

const {
  loading,
  saving,
  testing,
  error,
  saved,
  testResult,
  testError,
  keySet,
  keyValue,
  enabled,
  provider,
  baseUrl,
  model,
  modelOptions,
  modelSource,
  geminiRecommendedModels,
  geminiExtraLiveModels,
  geminiSelectValue,
  showGeminiCustomInput,
  geminiModelInvalid,
  smallModel,
  monthlyPounds,
  sessionPounds,
  requestPounds,
  monthUsedPounds,
  aiAvailable,
  xaiOauthEnabled,
  xaiOauthConnected,
  xaiOauthAccount,
  xaiConnecting,
  xaiDisconnecting,
  xaiUserCode,
  xaiVerificationUri,
  xaiVerificationUriComplete,
  xaiPollError,
  load,
  refreshStatus,
  save: runSave,
  testConnection,
  onProviderChange,
  onGeminiModelSelect,
  startXaiSignIn,
  cancelXaiSignIn,
  disconnectXai: runDisconnectXai,
} = useAiSettings()

const { load: refreshSession } = useSession()

const apiKeyPlaceholder = computed(() => {
  if (keySet.value) return 'A key is already saved. Enter a new one to replace it.'
  if (provider.value === 'gemini') return 'Paste a key from Google AI Studio'
  return 'Paste your API key'
})

async function syncAvailability() {
  await refreshStatus()
  await refreshSession().catch(() => {})
}

async function save() {
  await runSave()
  if (!error.value) await syncAvailability()
}

async function disconnectXai() {
  if (!confirm('Disconnect xAI? The assistant will need an API key, or a new sign-in, before it can run.')) return
  await runDisconnectXai()
  await syncAvailability()
}

watch(xaiOauthConnected, (connected, prev) => {
  if (connected && !prev) void syncAvailability()
})

onMounted(load)
</script>

<template>
  <div class="sb-page">
    <SettingsNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">AI</h1>
      </template>
    </SettingsNav>
    <SettingsDemoNotice />

    <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">
      The assistant uses the model you choose and either an API key or, when this install allows it, a sign-in with xAI.
      Draft content is sent to that provider when someone uses the assistant. Check the provider's data policy before you switch it on.
      Keys and sign-in tokens are stored encrypted and are never shown again.
    </p>

    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading settings…</p>

    <form v-else class="max-w-xl" @submit.prevent="save">
      <div
        v-if="!aiAvailable"
        class="mb-5 rounded-lg border border-blue-200/80 bg-blue-50/70 px-4 py-3 text-sm text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200"
        data-testid="publisher-mode-ai-hint"
      >
        Configure an AI provider key or Sign in with xAI and switch the assistant on to unlock AI-first Publisher Mode by default.
      </div>
      <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
      <FwbAlert v-else-if="saved" type="success" class="mb-4">{{ saved }}</FwbAlert>
      <FwbAlert v-if="testResult" type="success" class="mb-4">{{ testResult }}</FwbAlert>
      <FwbAlert v-if="testError" type="danger" class="mb-4">{{ testError }}</FwbAlert>

      <div class="mb-6">
        <FwbToggle v-model="enabled" label="Switch the assistant on" />
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">When this is off, people can still edit pages by hand.</p>
      </div>

      <div class="mb-4">
        <FwbSelect :model-value="provider" label="Provider" :options="[...PROVIDERS]" @update:model-value="onProviderChange(String($event))" />
      </div>

      <div v-if="provider === 'custom'" class="mb-4">
        <FwbInput v-model="baseUrl" label="Base URL" placeholder="https://example.com/v1" required />
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">HTTPS address for your OpenAI-compatible server. Changing the base URL clears any saved API key.</p>
      </div>

      <div v-if="provider === 'xai'" class="mb-4">
        <FwbSelect :model-value="model" label="Model" :options="modelOptions" @update:model-value="model = String($event)" />
        <p v-if="modelSource === 'curated'" class="mt-1 text-sm text-gray-500 dark:text-gray-400">Showing the usual xAI models. A saved key lists the models on the account.</p>
      </div>

      <div v-else-if="provider === 'gemini'" class="mb-4 space-y-2.5" data-testid="gemini-model-picker">
        <label class="block text-sm font-medium text-gray-900 dark:text-white">
          Model
          <select
            :value="geminiSelectValue"
            data-testid="gemini-model-select"
            class="mt-1.5 block w-full rounded-lg border border-gray-300 bg-gray-50 p-2.5 text-sm text-gray-900 focus:border-blue-500 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 dark:focus:border-blue-500 dark:focus:ring-blue-500"
            @change="onGeminiModelSelect(($event.target as HTMLSelectElement).value)"
          >
            <optgroup label="Recommended">
              <option v-for="id in geminiRecommendedModels" :key="id" :value="id">{{ id }}</option>
            </optgroup>
            <optgroup v-if="geminiExtraLiveModels.length" label="Available to your key">
              <option v-for="id in geminiExtraLiveModels" :key="id" :value="id">{{ id }}</option>
            </optgroup>
            <option :value="GEMINI_CUSTOM_SENTINEL">Custom model…</option>
          </select>
        </label>
        <div v-if="showGeminiCustomInput" data-testid="gemini-custom-model-wrap">
          <FwbInput
            v-model="model"
            label="Custom model id"
            placeholder="gemini-…"
            input-class="font-mono"
            required
          />
          <p v-if="geminiModelInvalid" data-testid="gemini-custom-model-error" class="mt-1 mb-0 text-xs text-red-600 dark:text-red-400">
            Enter a valid Gemini model id (no spaces, slashes, or query characters).
          </p>
        </div>
        <p v-if="modelSource === 'curated'" class="mt-1 mb-0 text-sm text-gray-500 dark:text-gray-400">
          Showing recommended Google Gemini models. A saved key also lists models available to your project.
        </p>
      </div>

      <div v-else class="mb-4">
        <FwbInput v-model="model" label="Model" :placeholder="PROVIDER_DEFAULT_MODELS[provider] || 'Model id'" required />
      </div>

      <div class="mb-4">
        <FwbInput v-model="smallModel" label="Cheaper model (optional)" placeholder="For small jobs such as alt text" />
      </div>

      <div v-if="xaiOauthEnabled && provider === 'xai'" class="mb-6 rounded-lg border border-gray-200 p-4 dark:border-gray-700">
        <h2 class="mb-1 text-lg font-semibold text-gray-900 dark:text-gray-100">Sign in with xAI</h2>
        <p class="mb-3 text-sm text-gray-600 dark:text-gray-400">
          Use your SuperGrok or X Premium+ subscription instead of pasting an API key. Cost caps still apply.
          xAI sometimes refuses sign-in access on some subscription tiers. If that happens, paste an API key below.
        </p>
        <FwbAlert v-if="xaiPollError" type="danger" class="mb-3">{{ xaiPollError }}</FwbAlert>
        <div v-if="xaiOauthConnected && !xaiConnecting" class="space-y-3">
          <p class="text-sm text-gray-800 dark:text-gray-200">
            {{ xaiOauthAccount ? `Signed in with xAI as ${xaiOauthAccount}.` : 'Signed in with xAI.' }}
          </p>
          <FwbButton color="light" type="button" :disabled="xaiDisconnecting || saving || testing" @click="disconnectXai">
            {{ xaiDisconnecting ? 'Disconnecting…' : 'Disconnect' }}
          </FwbButton>
        </div>
        <div v-else-if="xaiConnecting" class="space-y-3">
          <p class="text-sm text-gray-700 dark:text-gray-300">Open the link, sign in, and enter this code if asked.</p>
          <p class="font-mono text-2xl text-gray-900 dark:text-gray-100" data-testid="xai-user-code">{{ xaiUserCode }}</p>
          <p class="text-sm">
            <a
              class="text-blue-700 no-underline hover:underline dark:text-blue-400"
              :href="xaiVerificationUriComplete || xaiVerificationUri"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="xai-verification-link"
            >{{ xaiVerificationUri }}</a>
          </p>
          <FwbButton color="light" type="button" @click="cancelXaiSignIn">Cancel</FwbButton>
        </div>
        <FwbButton v-else color="light" type="button" :disabled="saving || testing" @click="startXaiSignIn">Sign in with xAI</FwbButton>
      </div>

      <div class="mb-6">
        <FwbInput
          v-model="keyValue"
          type="password"
          label="API key"
          :placeholder="apiKeyPlaceholder"
          autocomplete="off"
        />
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
          <template v-if="xaiOauthConnected && provider === 'xai'">An API key is optional while you are signed in with xAI. It is used if sign-in stops working.</template>
          <template v-else-if="keySet">A key is already saved. It cannot be read back.</template>
          <template v-else>The key is write-only: after you save it, it cannot be read back.</template>
        </p>
        <p
          v-if="provider === 'gemini'"
          data-testid="gemini-billing-note"
          class="mt-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200"
        >
          Use a paid Google Cloud project. On the free tier, Google may use what's sent to improve its products.
        </p>
      </div>

      <h2 class="mb-1 text-lg font-semibold text-gray-900 dark:text-gray-100">Cost caps</h2>
      <p class="mb-4 text-sm text-gray-600 dark:text-gray-400">
        Amounts are in pounds. These are estimates used to stop a run, not invoices.
        <span v-if="monthUsedPounds !== null"> About £{{ monthUsedPounds.toFixed(2) }} has been used this month.</span>
      </p>
      <div class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <FwbInput v-model="monthlyPounds" type="number" step="0.01" min="0" label="Monthly cap (£)" />
        <FwbInput v-model="sessionPounds" type="number" step="0.01" min="0" label="Session cap (£)" />
        <FwbInput v-model="requestPounds" type="number" step="0.01" min="0" label="Request cap (£)" />
      </div>

      <div class="flex flex-wrap gap-2">
        <FwbButton type="submit" :disabled="saving || testing">{{ saving && !testing ? 'Saving…' : 'Save' }}</FwbButton>
        <FwbButton color="light" type="button" :disabled="saving || testing" @click="testConnection">
          {{ testing ? 'Testing…' : 'Test connection' }}
        </FwbButton>
      </div>
    </form>
  </div>
</template>
