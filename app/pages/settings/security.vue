<script setup lang="ts">
import { EMBED_PROVIDER_LABELS } from '#shared/embeds'
import { EMBED_PROVIDER_KEYS } from '#shared/settings'
import SettingsNav from '../../components/settings/SettingsNav.vue'

definePageMeta({ layout: 'builder' })

const {
  loading,
  saving,
  error,
  saved,
  allowed,
  hostText,
  anyHost,
  previewEnabled,
  previewStatus,
  previewSaving,
  previewMessage,
  confirmingRevokeAll,
  load,
  save,
  savePreview,
  revokeAll,
} = useSecuritySettings()

onMounted(load)
</script>

<template>
  <div class="sb-page">
    <SettingsNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Security</h1>
      </template>
    </SettingsNav>
    <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">Choose which third-party embeds designers may add to a page. Unchecked providers can't be added, even if a form or video id is known.</p>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading settings…</p>
    <form v-else class="max-w-xl" @submit.prevent="save">
      <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
      <FwbAlert v-else-if="saved" type="success" class="mb-4">{{ saved }}</FwbAlert>
      <div class="mb-6 space-y-3">
        <label v-for="key in EMBED_PROVIDER_KEYS" :key="key" class="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
          <input v-model="allowed[key]" type="checkbox" class="rounded border-gray-300 dark:border-gray-600" />
          {{ EMBED_PROVIDER_LABELS[key] }}
        </label>
      </div>
      <h2 class="mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">Generic iframe hosts</h2>
      <p class="mb-3 text-sm text-gray-600 dark:text-gray-400">For “Any https page”. One hostname per line, like example.org. No https://. Leave this empty to refuse every generic iframe.</p>
      <textarea v-model="hostText" rows="4" data-testid="embed-hosts" class="mb-3 w-full rounded-lg border border-gray-300 bg-white p-2 font-mono text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white" placeholder="example.org" />
      <label class="mb-2 flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
        <input v-model="anyHost" type="checkbox" class="rounded border-gray-300 dark:border-gray-600" data-testid="embed-any-host" />
        Any https host
      </label>
      <p class="mb-4 text-sm text-gray-600 dark:text-gray-400">Any https address can be framed on pages that use a generic iframe. A page inside the frame can ask visitors for passwords or payments. That is your choice. http, javascript and data addresses are still refused.</p>
      <FwbButton type="submit" :disabled="saving" data-testid="embed-providers-save">{{ saving ? 'Saving…' : 'Save' }}</FwbButton>
    </form>

    <section v-if="!loading" class="mt-10 max-w-2xl" data-testid="preview-links-settings">
      <h2 class="mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">Preview links</h2>
      <p class="mb-4 text-sm text-gray-600 dark:text-gray-400">
        Let people who can edit a page share a read-only link to its draft with someone who has no sign-in, such as a trustee. Admins can share an agent change. Links show the draft as it was when shared, last 1 to 30 days (7 by default), and stop when the draft goes live or someone ends them.
      </p>
      <FwbAlert v-if="previewMessage" type="success" class="mb-4">{{ previewMessage }}</FwbAlert>
      <FwbAlert v-if="previewStatus?.serverOff" type="warning" class="mb-4">Switched off on the server (SITEBUILDER_PREVIEW_LINKS=0). The setting below has no effect until that is removed.</FwbAlert>
      <FwbAlert v-else-if="previewStatus && !previewStatus.configured" type="warning" class="mb-4">The server has no preview address yet (SITEBUILDER_PREVIEW_ORIGIN and a preview hostname). Links can't be made until it does.</FwbAlert>
      <label class="mb-4 flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
        <input v-model="previewEnabled" type="checkbox" class="rounded border-gray-300 dark:border-gray-600" data-testid="preview-links-enabled" />
        Allow preview links
      </label>
      <div class="flex flex-wrap gap-2">
        <FwbButton :disabled="previewSaving" @click="savePreview">{{ previewSaving ? 'Saving…' : 'Save' }}</FwbButton>
        <FwbButton color="red" :disabled="previewSaving" @click="confirmingRevokeAll = true">End all preview links</FwbButton>
      </div>
    </section>

    <BuilderSimpleModal v-if="confirmingRevokeAll" title="End every preview link?" @close="confirmingRevokeAll = false">
      <p class="m-0 text-sm text-gray-700 dark:text-gray-300">Every preview link on this site stops working now. People can make new ones afterwards.</p>
      <template #footer>
        <div class="flex justify-end gap-2">
          <FwbButton color="light" @click="confirmingRevokeAll = false">Cancel</FwbButton>
          <FwbButton color="red" :disabled="previewSaving" @click="revokeAll">End all links</FwbButton>
        </div>
      </template>
    </BuilderSimpleModal>
  </div>
</template>
