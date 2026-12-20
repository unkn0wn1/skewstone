<script setup lang="ts">
import GlobalNav from '../../components/global/GlobalNav.vue'

definePageMeta({ layout: 'builder' })
const capabilities = useCapabilities()
const {
  loading, saving, connecting, testing, error, saved, testResult, mail,
  googleClientId, googleSecret, googleWorkspaceDomain, from, replyTo, testTo,
  copiedRedirect, copyRedirectUri,
  load, save, connect, disconnect: disconnectGoogle, sendTest,
} = useInstallMail((url) => { window.location.href = url })

function disconnect() {
  if (!confirm('Disconnect Google Workspace mail for the install? Sites with no mailer of their own will stop sending until you connect again.')) return
  return disconnectGoogle()
}

onMounted(() => {
  if (capabilities.can('system.read')) void load()
})
</script>

<template>
  <div class="sb-page">
    <GlobalNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Mail</h1>
      </template>
    </GlobalNav>
    <p v-if="!capabilities.can('system.read')" class="text-gray-600 dark:text-gray-400">Only an operator can do that.</p>
    <template v-else>
      <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">The install mailer is used by a site that has not connected its own. A site with its own mailer keeps sending as itself.</p>
      <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading…</p>
      <div v-else class="max-w-xl space-y-6">
        <FwbAlert v-if="error" type="danger">{{ error }}</FwbAlert>
        <FwbAlert v-else-if="saved" type="success">{{ saved }}</FwbAlert>
        <FwbAlert v-if="testResult" type="success">{{ testResult }}</FwbAlert>
        <p v-if="mail" class="mb-3 text-sm text-gray-700 dark:text-gray-300">
          <template v-if="mail.googleConnected">Connected as {{ mail.googleAccount ?? 'a Google account' }}.</template>
          <template v-else>Google Workspace is not connected.</template>
        </p>
        <div v-if="mail?.googleRedirectUri">
          <p class="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">Google redirect URI</p>
          <p class="mb-2 text-sm text-gray-600 dark:text-gray-400">Add this exact URI to the Google OAuth client. A mismatch is Google's redirect_uri_mismatch error.</p>
          <code class="mb-2 block break-all rounded bg-gray-100 p-3 font-mono text-sm text-gray-900 dark:bg-gray-900 dark:text-gray-100" data-testid="install-mail-redirect">{{ mail.googleRedirectUri }}</code>
          <FwbButton v-if="mail.affordances.copyGoogleRedirectUri" size="sm" color="light" @click="copyRedirectUri">{{ copiedRedirect ? 'Copied' : 'Copy' }}</FwbButton>
        </div>
        <div>
          <FwbInput v-model="googleClientId" label="OAuth client id" autocomplete="off" />
        </div>
        <div>
          <FwbInput v-model="googleWorkspaceDomain" label="Workspace domain" placeholder="example.org" autocomplete="off" />
          <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">Optional. When set, Google's account chooser only offers this domain, and Connect refuses an account outside it.</p>
        </div>
        <div>
          <FwbInput v-model="googleSecret" type="password" label="OAuth client secret" autocomplete="off" :placeholder="mail?.clientSecretSet ? 'Leave blank to keep the saved secret' : ''" />
          <p v-if="mail?.clientSecretSet" class="mt-1 text-sm text-gray-500 dark:text-gray-400">A client secret is already saved.</p>
        </div>
        <div>
          <FwbInput v-model="from" label="From address" placeholder="hello@example.org" />
          <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">The default when a site has no from address of its own.</p>
        </div>
        <div>
          <FwbInput v-model="replyTo" label="Reply-to" placeholder="hello@example.org" />
        </div>
        <div class="flex flex-wrap gap-2">
          <FwbButton :disabled="saving" @click="save">{{ saving ? 'Saving…' : 'Save email settings' }}</FwbButton>
          <FwbButton v-if="!mail?.googleConnected" color="light" :disabled="connecting" @click="connect">{{ connecting ? 'Opening Google…' : 'Connect Google Workspace' }}</FwbButton>
          <FwbButton v-else color="light" @click="disconnect">Disconnect</FwbButton>
        </div>
        <div>
          <FwbInput v-model="testTo" label="Send a test email to (optional)" placeholder="you@example.org" />
        </div>
        <FwbButton color="light" :disabled="testing" @click="sendTest">{{ testing ? 'Sending…' : 'Send test email' }}</FwbButton>
      </div>
    </template>
  </div>
</template>
