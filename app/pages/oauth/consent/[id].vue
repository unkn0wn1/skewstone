<script setup lang="ts">
definePageMeta({ layout: 'default' })

const route = useRoute()
const id = computed(() => String(route.params.id ?? ''))
const { view, error, busy, access, load, decide } = useOAuthConsent(() => id.value)

onMounted(load)

function roleLabel(role: string) {
  if (role === 'none') return 'operator'
  return role
}
</script>

<template>
  <div class="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-slate-50 to-slate-100 p-6 dark:from-gray-950 dark:to-gray-900">
    <div class="mb-6 flex items-center gap-2 text-gray-900 dark:text-white">
      <span class="grid size-9 place-items-center rounded-lg bg-blue-700 text-white shadow-sm"><UiIcon name="globe" :size="20" /></span>
      <span class="text-lg font-semibold tracking-tight">Skewstone</span>
    </div>
    <div class="w-full max-w-xl rounded-2xl border border-gray-200/80 bg-white p-8 shadow-xl shadow-gray-900/5 dark:border-gray-800 dark:bg-gray-900">
      <h1 class="mb-1 text-2xl font-semibold tracking-tight text-gray-900 dark:text-white">Connect an app</h1>
      <p v-if="view" class="m-0 text-gray-600 dark:text-gray-400" data-testid="consent-client">This app calls itself {{ view.clientName }}.</p>
      <p v-if="error" class="mt-4 text-sm text-red-700 dark:text-red-300">{{ error }}</p>
      <div v-if="view" class="mt-6 grid gap-4">
        <p class="m-0 text-lg font-semibold text-gray-900 dark:text-white" data-testid="consent-host">{{ view.redirectHost }}</p>
        <p v-if="view.loopback" class="m-0 text-sm text-amber-800 dark:text-amber-200">This computer (localhost). Any program on this computer can take this port. Check you started the app yourself.</p>
        <p class="m-0 text-sm text-gray-600 dark:text-gray-400">Signed in as {{ view.personName }}. The app acts as you on the sites below. A site you later lose stops working on its own.</p>
        <p v-if="view.operator" class="m-0 text-sm text-gray-800 dark:text-gray-200" data-testid="consent-operator">You are an operator. This app can act as you on every site, including sites added later.</p>
        <ul class="m-0 grid gap-2 p-0" data-testid="consent-sites">
          <li v-for="site in view.sites" :key="site.id" class="list-none rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-700" :class="site.marked ? 'bg-blue-50 dark:bg-blue-950' : ''">
            <span class="font-medium text-gray-900 dark:text-white">{{ site.name }}</span>
            <span class="text-gray-600 dark:text-gray-400"> · {{ roleLabel(site.role) }}</span>
            <span v-if="site.marked" class="text-blue-800 dark:text-blue-200"> · this address</span>
          </li>
        </ul>
        <p v-if="view.refused" class="m-0 text-sm text-red-700 dark:text-red-300" data-testid="consent-refused">{{ view.refused }}</p>
        <fieldset v-else class="grid gap-2 border-0 p-0">
          <legend class="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">Access</legend>
          <label class="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200"><input v-model="access" type="radio" value="read" data-testid="consent-read"> Read only</label>
          <label v-if="view.choices.includes('draft')" class="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200"><input v-model="access" type="radio" value="draft" data-testid="consent-draft"> Read and edit</label>
          <p class="m-0 text-sm text-gray-600 dark:text-gray-400">Read and edit can publish whatever your role on that site can publish. There is no separate publish control.</p>
        </fieldset>
        <div class="flex gap-3">
          <FwbButton data-testid="consent-allow" :disabled="busy || !!view.refused" @click="decide('allow')">Allow</FwbButton>
          <FwbButton color="light" data-testid="consent-cancel" :disabled="busy" @click="decide('deny')">Cancel</FwbButton>
        </div>
      </div>
    </div>
  </div>
</template>
