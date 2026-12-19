<script setup lang="ts">
import GlobalNav from '../../components/global/GlobalNav.vue'
import type { OidcProvider } from '../../composables/useOidcProviders'

definePageMeta({ layout: 'builder' })
const capabilities = useCapabilities()
const {
  loading, saving, testing, error, saved, testResult, list, editingId,
  displayName, issuer, clientId, clientSecret, scopes, allowedDomains, createAccounts, trustEmail, enabled, requiredDomains,
  load, save, remove, test, saveRequired, edit, resetForm,
} = useOidcProviders()

function confirmRemove(provider: OidcProvider) {
  if (!confirm(`Delete ${provider.displayName}? People keep their Skewstone accounts. Disable is the safer switch.`)) return
  return remove(provider)
}

onMounted(() => {
  if (capabilities.can('system.read')) void load()
})
</script>

<template>
  <div class="sb-page">
    <GlobalNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Sign-in</h1>
      </template>
    </GlobalNav>
    <p v-if="!capabilities.can('system.read')" class="text-gray-600 dark:text-gray-400">Only an operator can do that.</p>
    <template v-else>
      <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">Company sign-in with OpenID Connect. Password remains the default. An enabled provider shows a button on the login page.</p>
      <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading…</p>
      <div v-else class="max-w-2xl space-y-8">
        <FwbAlert v-if="error" type="danger">{{ error }}</FwbAlert>
        <FwbAlert v-else-if="saved" type="success">{{ saved }}</FwbAlert>
        <FwbAlert v-if="testResult" type="success">{{ testResult }}</FwbAlert>
        <p v-if="list && !list.originSet" class="text-sm text-gray-700 dark:text-gray-300">SITEBUILDER_ORIGIN is not set, so the callback URL cannot be shown. Set it to the builder origin.</p>
        <p v-else-if="list?.callbackUrl" class="text-sm text-gray-700 dark:text-gray-300">Register this callback URL at the issuer: <span class="font-mono">{{ list.callbackUrl }}</span></p>
        <ul v-if="list?.providers.length" class="space-y-3">
          <li v-for="provider in list.providers" :key="provider.id" class="rounded-lg border border-gray-200 p-4 dark:border-gray-700">
            <p class="m-0 font-medium text-gray-900 dark:text-gray-100">{{ provider.displayName }} <span class="text-sm font-normal text-gray-500">{{ provider.enabled ? 'Enabled' : 'Disabled' }}</span></p>
            <p class="mt-1 mb-0 text-sm text-gray-600 dark:text-gray-400">{{ provider.issuer }}</p>
            <p class="mt-1 mb-0 text-sm text-gray-600 dark:text-gray-400">Client {{ provider.clientId }}. Domains: {{ provider.allowedDomains.join(', ') }}. {{ provider.clientSecretSet ? 'A client secret is saved.' : 'No client secret is saved.' }}</p>
            <p v-if="provider.requireHd" class="mt-1 mb-0 text-sm text-gray-600 dark:text-gray-400">Google sign-in will require the hd claim.</p>
            <p v-if="provider.createAccounts" class="mt-1 mb-0 text-sm text-gray-600 dark:text-gray-400">This provider may create accounts.</p>
            <div class="mt-3 flex flex-wrap gap-2">
              <FwbButton color="light" @click="edit(provider)">Edit</FwbButton>
              <FwbButton color="light" :disabled="testing" @click="test(provider)">Test</FwbButton>
              <FwbButton color="light" @click="confirmRemove(provider)">Delete</FwbButton>
            </div>
          </li>
        </ul>
        <p v-else class="text-sm text-gray-600 dark:text-gray-400">No company sign-in provider is saved yet.</p>
        <div class="space-y-4">
          <h2 class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">{{ editingId ? 'Edit provider' : 'Add a provider' }}</h2>
          <FwbInput v-model="displayName" label="Display name" autocomplete="off" />
          <FwbInput v-model="issuer" label="Issuer URL" placeholder="https://login.example.org/realms/staff" autocomplete="off" />
          <FwbInput v-model="clientId" label="Client id" autocomplete="off" />
          <div>
            <FwbInput v-model="clientSecret" type="password" label="Client secret" autocomplete="off" :placeholder="editingId ? 'Leave blank to keep the saved secret' : ''" />
          </div>
          <FwbInput v-model="scopes" label="Scopes" autocomplete="off" />
          <FwbInput v-model="allowedDomains" label="Allowed email domains" placeholder="example.org" autocomplete="off" />
          <label class="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300"><input v-model="createAccounts" type="checkbox" class="rounded border-gray-300 dark:border-gray-600" /> Allow this provider to create accounts</label>
          <label class="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300"><input v-model="trustEmail" type="checkbox" class="rounded border-gray-300 dark:border-gray-600" /> Trust email for allowed domains when verification is missing</label>
          <label class="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300"><input v-model="enabled" type="checkbox" class="rounded border-gray-300 dark:border-gray-600" /> Enabled</label>
          <div class="flex flex-wrap gap-2">
            <FwbButton :disabled="saving" @click="save">{{ saving ? 'Saving…' : (editingId ? 'Save provider' : 'Add provider') }}</FwbButton>
            <FwbButton color="light" :disabled="testing" @click="test()">{{ testing ? 'Testing…' : 'Test discovery' }}</FwbButton>
            <FwbButton v-if="editingId" color="light" @click="resetForm">Cancel</FwbButton>
          </div>
        </div>
        <div class="space-y-3">
          <h2 class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">Domains that must use company sign-in</h2>
          <p class="m-0 text-sm text-gray-600 dark:text-gray-400">People in these domains cannot use a password, invite-password, or password reset. Operators can still use a password. At least one operator must keep a password they know.</p>
          <FwbInput v-model="requiredDomains" label="Required domains" placeholder="example.org" autocomplete="off" />
          <FwbButton :disabled="saving" @click="saveRequired">Save required domains</FwbButton>
        </div>
      </div>
    </template>
  </div>
</template>
