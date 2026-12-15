<script setup lang="ts">
const {
  enabled,
  loading,
  busy,
  error,
  secret,
  uri,
  confirmCode,
  recoveryCodes,
  password,
  offCode,
  load,
  start,
  confirm,
  disable,
} = useTwoFactor()

onMounted(load)
</script>

<template>
  <section class="mb-8">
    <h2 class="m-0 mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">Two-factor sign-in</h2>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading…</p>
    <template v-else>
      <FwbAlert v-if="error" type="danger" class="mb-3">{{ error }}</FwbAlert>
      <div v-if="recoveryCodes.length" class="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-950" data-testid="totp-recovery">
        <p class="m-0 mb-2 text-gray-900 dark:text-gray-100">Save these recovery codes. They are shown once. Each one works a single time, instead of an app code.</p>
        <ul class="m-0 grid gap-1 pl-5 font-mono text-sm">
          <li v-for="item in recoveryCodes" :key="item">{{ item }}</li>
        </ul>
        <FwbButton class="mt-3" color="light" size="sm" @click="recoveryCodes = []">I have saved them</FwbButton>
      </div>
      <div v-else-if="secret" class="grid max-w-xl gap-3">
        <p class="m-0 text-gray-600 dark:text-gray-400">Add this to your authenticator app, then enter the 6-digit code it shows.</p>
        <p class="m-0 text-sm text-gray-600 dark:text-gray-400">Secret</p>
        <code class="block break-all rounded-lg bg-gray-100 px-3 py-2 text-sm dark:bg-gray-800" data-testid="totp-secret">{{ secret }}</code>
        <p class="m-0 text-sm text-gray-600 dark:text-gray-400">Address</p>
        <code class="block break-all rounded-lg bg-gray-100 px-3 py-2 text-sm dark:bg-gray-800" data-testid="totp-uri">{{ uri }}</code>
        <form class="grid gap-3" @submit.prevent="confirm">
          <label class="grid gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">Code from your app
            <input v-model="confirmCode" required autocomplete="one-time-code" inputmode="numeric" class="rounded-lg border border-gray-300 bg-white px-3 py-2 font-normal tracking-widest dark:border-gray-600 dark:bg-gray-800">
          </label>
          <div><FwbButton type="submit" :disabled="busy">{{ busy ? 'Checking…' : 'Confirm' }}</FwbButton></div>
        </form>
      </div>
      <form v-else-if="enabled" class="grid max-w-xl gap-3" @submit.prevent="disable">
        <p class="m-0 text-gray-600 dark:text-gray-400">On. A code is required after your password. To turn it off, enter your current password or a current code.</p>
        <FwbInput v-model="password" type="password" autocomplete="current-password" label="Current password" />
        <label class="grid gap-1 text-sm font-medium text-gray-900 dark:text-gray-100">Or a code
          <input v-model="offCode" autocomplete="one-time-code" inputmode="numeric" class="rounded-lg border border-gray-300 bg-white px-3 py-2 font-normal tracking-widest dark:border-gray-600 dark:bg-gray-800">
        </label>
        <div><FwbButton type="submit" color="light" :disabled="busy">{{ busy ? 'Turning off…' : 'Turn off' }}</FwbButton></div>
      </form>
      <div v-else>
        <p class="m-0 mb-3 text-gray-600 dark:text-gray-400">Off. Turn it on to require a code from an authenticator app after your password.</p>
        <FwbButton data-testid="totp-start" :disabled="busy" @click="start">{{ busy ? 'Starting…' : 'Turn on' }}</FwbButton>
      </div>
    </template>
  </section>
</template>
