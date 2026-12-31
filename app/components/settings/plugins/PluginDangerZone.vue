<script setup lang="ts">
const props = defineProps<{
  pluginName: string
  status: 'enabled' | 'disabled' | 'pending_owner'
  usageSummary: string
  inUse: boolean
  confirmPhrase: string
  busy: boolean
}>()

const emit = defineEmits<{
  requestDisable: []
  uninstall: []
  'update:confirmPhrase': [string]
  removeData: []
}>()

const showUninstallConfirm = ref(false)

function confirmUninstall() {
  showUninstallConfirm.value = false
  emit('uninstall')
}
</script>

<template>
  <section id="section-danger" class="rounded-xl border border-red-200 bg-white dark:border-red-900/60 dark:bg-gray-900" data-testid="plugin-danger-section">
    <header class="flex items-start gap-3 border-b border-red-100 px-4 py-3.5 dark:border-red-900/50">
      <span class="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
        <UiIcon name="warning" :size="18" />
      </span>
      <div>
        <h3 class="m-0 text-sm font-semibold text-red-900 dark:text-red-200">Danger zone</h3>
        <p class="mt-0.5 mb-0 text-xs text-red-700/80 dark:text-red-300/80">Actions here change what visitors see or permanently remove saved settings.</p>
      </div>
    </header>

    <div class="divide-y divide-red-100 px-4 dark:divide-red-900/40">
      <div v-if="status === 'enabled'" class="flex flex-wrap items-center justify-between gap-3 py-4">
        <div class="min-w-0">
          <p class="m-0 text-sm font-medium text-gray-900 dark:text-white">Turn off plugin</p>
          <p class="mt-0.5 mb-0 text-xs text-gray-600 dark:text-gray-400">Stop rendering this plugin on pages and site parts while keeping its files and settings.</p>
        </div>
        <FwbButton color="light" size="sm" type="button" :disabled="busy" @click="emit('requestDisable')">Turn off</FwbButton>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3 py-4">
        <div class="min-w-0">
          <p class="m-0 text-sm font-medium text-gray-900 dark:text-white">Uninstall plugin</p>
          <p class="mt-0.5 mb-0 text-xs text-gray-600 dark:text-gray-400">Uninstall removes the plugin files. Sections that use it stay on the page until you remove them.</p>
        </div>
        <button
          type="button"
          :disabled="busy"
          class="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:bg-transparent dark:text-red-300 dark:hover:bg-red-950/50"
          @click="showUninstallConfirm = true"
        >
          Uninstall
        </button>
      </div>

      <div class="space-y-3 py-4">
        <div>
          <p class="m-0 text-sm font-medium text-gray-900 dark:text-white">Delete plugin data</p>
          <p class="mt-0.5 mb-0 text-xs text-gray-600 dark:text-gray-400">
            This is not undone from this screen. The activity log keeps a copy of these settings. To put the database back, use <NuxtLink to="/global/backups" class="text-blue-700 underline dark:text-blue-300">Backups</NuxtLink>.
          </p>
        </div>
        <div class="max-w-md space-y-2.5">
          <FwbInput
            :model-value="confirmPhrase"
            label='Type "remove plugin data" to confirm'
            @update:model-value="emit('update:confirmPhrase', String($event ?? ''))"
          />
          <button
            type="button"
            :disabled="busy || confirmPhrase !== 'remove plugin data'"
            class="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-800 dark:bg-transparent dark:text-red-300 dark:hover:bg-red-950/50"
            @click="emit('removeData')"
          >
            Delete data
          </button>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="showUninstallConfirm" class="fixed inset-0 z-50 flex items-center justify-center bg-gray-950/50 p-4" role="dialog" aria-modal="true" @click.self="showUninstallConfirm = false">
        <div class="w-full max-w-md rounded-xl border border-gray-200 bg-white p-5 shadow-xl dark:border-gray-800 dark:bg-gray-900">
          <h4 class="m-0 text-base font-semibold text-gray-900 dark:text-white">Uninstall {{ pluginName }}?</h4>
          <p class="mt-2 mb-0 text-sm text-gray-600 dark:text-gray-400">
            <template v-if="inUse">It's currently used on {{ usageSummary }}. Removing its files stops those places from rendering this plugin, while keeping saved settings until you delete them.</template>
            <template v-else>This removes the plugin files from this site. Saved settings remain until you delete them.</template>
          </p>
          <div class="mt-5 flex justify-end gap-2">
            <FwbButton color="light" size="sm" type="button" @click="showUninstallConfirm = false">Cancel</FwbButton>
            <FwbButton color="red" size="sm" type="button" :disabled="busy" @click="confirmUninstall">Uninstall</FwbButton>
          </div>
        </div>
      </div>
    </Teleport>
  </section>
</template>
