<script setup lang="ts">
// Accept an invite: the link is /invite#token=… (the token stays in the fragment, out of logs). Choose a name and
// password, or sign in with a company provider. Works for site #1 invites and for multisite invites held in install.db.
import { oidcErrorMessage } from '../composables/useOidcLogin'
import { setDefaultSiteSlug } from '../utils/site-scope'

definePageMeta({ layout: 'default' })
const { token, name, password, error, done, signInTo, busy, linkError, checking, passwordAllowed, check, signOut, accept } = useInvite()
const { user: signedInAs, load: loadSession } = useSession()
const { providers, load: loadOidc, startHref } = useOidcLogin()
const route = useRoute()
const oidcError = computed(() => oidcErrorMessage(route.query.oidc))
onMounted(async () => {
  token.value = new URLSearchParams(window.location.hash.slice(1)).get('token') ?? ''
  if (token.value) history.replaceState(null, '', window.location.pathname)
  // Someone already signed in here is not the person this link is for. The invite page skips the session check, so ask.
  await loadSession().catch(() => {})
  await check()
  await loadOidc()
  if (oidcError.value) error.value = oidcError.value
})

/** Sign out in place: the logout from useSession leaves for /login, and this page's link would be lost. */
async function signOutHere() {
  await signOut()
  setDefaultSiteSlug(null)
  signedInAs.value = null
}
</script>

<template>
  <div class="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-slate-50 to-slate-100 p-6 dark:from-gray-950 dark:to-gray-900">
    <div class="w-full max-w-md rounded-2xl border border-gray-200/80 bg-white p-8 shadow-xl shadow-gray-900/5 dark:border-gray-800 dark:bg-gray-900" data-testid="invite-accept">
      <h1 class="mb-1 text-2xl font-semibold tracking-tight text-gray-900 dark:text-white">Set up your account</h1>
      <div v-if="signedInAs && !done" class="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100" data-testid="invite-signed-in">
        You are signed in as {{ signedInAs.name }} ({{ signedInAs.email }}). Accepting this invite sets up a different account. Sign out first if you want to sign in as that person afterwards.
        <FwbButton size="xs" color="light" class="mt-2" @click="signOutHere">Sign out</FwbButton>
      </div>
      <template v-if="done">
        <p class="text-gray-600 dark:text-gray-400">You're all set.</p>
        <NuxtLink :to="signInTo" class="font-medium text-blue-700 dark:text-blue-300">Sign in</NuxtLink>
      </template>
      <p v-else-if="checking" class="text-gray-600 dark:text-gray-400">Checking your link…</p>
      <p v-else-if="!token" class="text-gray-600 dark:text-gray-400">This link is missing its code. Open the link from your invite again, or ask for a new one.</p>
      <p v-else-if="linkError" class="text-red-700 dark:text-red-400" data-testid="invite-link-error">{{ linkError }}</p>
      <div v-else class="grid gap-3">
        <div v-if="providers.length" class="flex flex-col gap-2">
          <a v-for="provider in providers" :key="provider.id" :href="startHref(provider.id, null, token)" class="inline-flex w-full items-center justify-center rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700" :data-testid="`oidc-invite-${provider.id}`">Sign in with {{ provider.displayName }}</a>
          <p v-if="passwordAllowed" class="m-0 text-center text-sm text-gray-500 dark:text-gray-400">or choose a password</p>
        </div>
        <form v-if="passwordAllowed" class="grid gap-3" @submit.prevent="accept">
          <p class="m-0 text-gray-600 dark:text-gray-400">Choose the name people will see and a password of at least 12 characters.</p>
          <label class="grid gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">Your name
            <input v-model="name" required maxlength="100" autocomplete="name" class="rounded-lg border border-gray-300 bg-white px-3 py-2 font-normal dark:border-gray-600 dark:bg-gray-800">
          </label>
          <label class="grid gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">Password
            <input v-model="password" type="password" required minlength="12" maxlength="200" autocomplete="new-password" class="rounded-lg border border-gray-300 bg-white px-3 py-2 font-normal dark:border-gray-600 dark:bg-gray-800">
          </label>
          <p v-if="error" class="m-0 text-sm text-red-700 dark:text-red-400">{{ error }}</p>
          <div><FwbButton type="submit" :disabled="busy">{{ busy ? 'Saving…' : 'Save and continue' }}</FwbButton></div>
        </form>
        <p v-else class="m-0 text-gray-600 dark:text-gray-400">This invite is accepted by signing in with a company provider.</p>
        <p v-if="error && !passwordAllowed" class="m-0 text-sm text-red-700 dark:text-red-400">{{ error }}</p>
      </div>
    </div>
  </div>
</template>
