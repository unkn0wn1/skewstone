<script setup lang="ts">
import SettingsNav from '../../components/settings/SettingsNav.vue'

definePageMeta({ layout: 'builder' })

const {
  loading,
  saving,
  connecting,
  testing,
  error,
  saved,
  testResult,
  mail,
  secretsSet,
  googleClientId,
  googleSecret,
  googleWorkspaceDomain,
  copiedRedirect,
  copyRedirectUri,
  from,
  cloudflareToken,
  testTo,
  load,
  saveCloudflare,
  saveMail,
  connect,
  disconnect: disconnectGoogle,
  sendTest,
} = useIntegrations((url) => { window.location.href = url })

function disconnect() {
  if (!confirm('Disconnect Google Workspace mail? Invites and notices will stop going out until you connect again.')) return
  return disconnectGoogle()
}

onMounted(load)
</script>

<template>
  <div class="sb-page">
    <SettingsNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Integrations</h1>
      </template>
    </SettingsNav>
    <SettingsDemoNotice />
    <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">Tokens and secrets are stored encrypted and are never shown again after you save them. The assistant key is under <NuxtLink to="/settings/ai">AI</NuxtLink>.</p>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading settings…</p>
    <div v-else class="max-w-xl space-y-10">
      <FwbAlert v-if="error" type="danger">{{ error }}</FwbAlert>
      <FwbAlert v-else-if="saved" type="success">{{ saved }}</FwbAlert>
      <FwbAlert v-if="testResult" type="success">{{ testResult }}</FwbAlert>

      <section>
        <h2 class="mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">Cloudflare</h2>
        <p class="mb-4 text-sm text-gray-600 dark:text-gray-400">Used to purge the cache after a publish. The zone id is set when the site is installed.</p>
        <p class="mb-3 text-sm text-gray-700 dark:text-gray-300">{{ secretsSet.cloudflare_token ? 'A token is already saved. Enter a new one only if you need to replace it.' : 'No token is saved yet.' }}</p>
        <div class="mb-4">
          <FwbInput v-model="cloudflareToken" type="password" label="API token" autocomplete="off" :placeholder="secretsSet.cloudflare_token ? 'Leave blank to keep the saved token' : ''" />
        </div>
        <FwbButton :disabled="saving || !cloudflareToken.trim()" @click="saveCloudflare">{{ saving ? 'Saving…' : 'Save token' }}</FwbButton>
      </section>

      <section>
        <h2 class="mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">Google Workspace email</h2>
        <p class="mb-4 text-sm text-gray-600 dark:text-gray-400">Used for invites and notifications. Add the OAuth client, save, then connect the mailbox.</p>
        <p v-if="mail?.mailerInUse" class="mb-3 text-sm text-gray-700 dark:text-gray-300">Mail in use: {{ mail.mailerInUse }}.</p>
        <p v-if="mail?.fromRefused" class="mb-3 text-sm text-gray-700 dark:text-gray-300">Google refused this site's from address, so mail is sent from the install default and reply-to is this site's address.</p>
        <p v-if="mail" class="mb-3 text-sm text-gray-700 dark:text-gray-300">
          <template v-if="mail.googleConnected">Connected as {{ mail.googleAccount ?? 'a Google account' }}.</template>
          <template v-else-if="mail.transport === 'outbox'">This site is writing mail to a local outbox (typical in development). You can still connect Google for a real mailbox.</template>
          <template v-else>Google Workspace is not connected.</template>
        </p>
        <div v-if="mail?.googleRedirectUri" class="mb-4">
          <p class="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">Google redirect URI</p>
          <p class="mb-2 text-sm text-gray-600 dark:text-gray-400">Add this exact URI to the Google OAuth client. A mismatch is Google's redirect_uri_mismatch error.</p>
          <code class="mb-2 block break-all rounded bg-gray-100 p-3 font-mono text-sm text-gray-900 dark:bg-gray-900 dark:text-gray-100" data-testid="site-mail-redirect">{{ mail.googleRedirectUri }}</code>
          <FwbButton v-if="mail.affordances?.copyGoogleRedirectUri" size="sm" color="light" @click="copyRedirectUri">{{ copiedRedirect ? 'Copied' : 'Copy' }}</FwbButton>
        </div>
        <div class="mb-4">
          <FwbInput v-model="googleClientId" label="OAuth client id" autocomplete="off" />
        </div>
        <div class="mb-4">
          <FwbInput v-model="googleWorkspaceDomain" label="Workspace domain" placeholder="example.org" autocomplete="off" />
          <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">Optional. When set, Google's account chooser only offers this domain, and Connect refuses an account outside it.</p>
        </div>
        <div class="mb-4">
          <FwbInput v-model="googleSecret" type="password" label="OAuth client secret" autocomplete="off" :placeholder="secretsSet.google_oauth_client_secret ? 'Leave blank to keep the saved secret' : ''" />
          <p v-if="secretsSet.google_oauth_client_secret" class="mt-1 text-sm text-gray-500 dark:text-gray-400">A client secret is already saved.</p>
        </div>
        <div class="mb-4">
          <FwbInput v-model="from" label="From address" placeholder="hello@example.org" />
          <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">Optional. If blank, mail comes from the connected Google account.</p>
        </div>
        <div class="mb-6 flex flex-wrap gap-2">
          <FwbButton :disabled="saving" @click="saveMail">{{ saving ? 'Saving…' : 'Save email settings' }}</FwbButton>
          <FwbButton v-if="!mail?.googleConnected" color="light" :disabled="connecting" @click="connect">{{ connecting ? 'Opening Google…' : 'Connect Google Workspace' }}</FwbButton>
          <FwbButton v-else color="light" @click="disconnect">Disconnect</FwbButton>
        </div>
        <div class="mb-3">
          <FwbInput v-model="testTo" label="Send a test email to (optional)" placeholder="you@example.org" />
        </div>
        <FwbButton color="light" :disabled="testing" @click="sendTest">{{ testing ? 'Sending…' : 'Send test email' }}</FwbButton>
      </section>
    </div>
  </div>
</template>
