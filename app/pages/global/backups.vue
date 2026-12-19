<script setup lang="ts">
// Install-wide backups (ADR 0028): where they go, optional encryption with a backup key, and every run's result.
import type { BackupRun } from '../../composables/useBackups'
import { timeAgo } from '../../utils/format'
import GlobalNav from '../../components/global/GlobalNav.vue'

definePageMeta({ layout: 'builder' })

const {
  loading,
  busy,
  error,
  saved,
  status,
  dir,
  encrypt,
  keyShown,
  confirmReplace,
  copied,
  load,
  saveSettings,
  generateKey,
  backUpNow,
} = useBackups()
const capabilities = useCapabilities()

async function copyKey() {
  if (!keyShown.value) return
  await navigator.clipboard.writeText(keyShown.value.key)
  copied.value = true
}

function downloadKey() {
  if (!keyShown.value) return
  const blob = new Blob([`${keyShown.value.key}\n`], { type: 'text/plain' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `skewstone-backup-key-${keyShown.value.fingerprint}.txt`
  a.click()
  URL.revokeObjectURL(a.href)
}

function closeKey() {
  keyShown.value = null
}

const size = (n: number | null) => (n === null ? '' : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
const stateClass = (s: BackupRun['state']) =>
  s === 'ok' ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200' : s === 'failed' ? 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200' : 'bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100'

onMounted(() => {
  if (capabilities.can('backups.manage')) void load()
})
</script>

<template>
  <div class="sb-page">
    <GlobalNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Backups</h1>
      </template>
    </GlobalNav>
    <p v-if="!capabilities.can('backups.manage')" class="text-gray-600 dark:text-gray-400">Only an operator can do that.</p>
    <template v-else>
    <SettingsDemoNotice />
    <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">
      Every night the builder copies the whole install (people and roles, every site's database and media originals) into a folder on this server, with a checksum for every file. Copy that folder somewhere else yourself: a backup that only lives on this server is lost with it.
    </p>
    <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
    <FwbAlert v-else-if="saved" type="success" class="mb-4">{{ saved }}</FwbAlert>
    <FwbAlert v-if="status?.banner" :type="status.banner.level" class="mb-4" data-testid="backup-status">{{ status.banner.message }}</FwbAlert>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading backups…</p>
    <div v-else-if="status" class="max-w-3xl space-y-8">
      <section class="space-y-4">
        <h2 class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">Where backups go</h2>
        <label class="block text-sm font-medium text-gray-900 dark:text-gray-100" for="backup-dir">Backup folder on the server</label>
        <input id="backup-dir" v-model="dir" type="text" :placeholder="status.defaultDir" class="block w-full rounded-lg border border-gray-300 bg-gray-50 p-2.5 font-mono text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-white" />
        <p class="m-0 text-sm text-gray-500 dark:text-gray-400">Now writing to <code>{{ status.settings.effectiveDir }}</code>. Leave empty for the default. The folder must be writable by the builder and outside its data folders.</p>
        <label class="flex items-center gap-2 text-sm text-gray-900 dark:text-gray-100">
          <input v-model="encrypt" type="checkbox" class="size-4" data-testid="backup-encrypt" />
          Encrypt backups
        </label>
        <p class="m-0 text-sm text-gray-500 dark:text-gray-400">
          Backups are encrypted only when this is ticked and a backup key exists. Without both, they are written as plain files that only the builder's user can read.
        </p>
        <FwbButton :disabled="busy" @click="saveSettings">Save</FwbButton>
      </section>

      <section class="space-y-3">
        <h2 class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">Backup key</h2>
        <p v-if="status.settings.hasKey" class="m-0 text-sm text-gray-700 dark:text-gray-300">
          Key <code>{{ status.settings.keyFingerprint }}</code>, made {{ status.settings.keyCreatedAt ? timeAgo(status.settings.keyCreatedAt) : '' }}.
          <span v-if="!status.settings.encrypt">Encryption is not ticked, so it is not in use.</span>
        </p>
        <p v-else class="m-0 text-sm text-gray-700 dark:text-gray-300">No backup key yet.</p>
        <p class="m-0 text-sm text-gray-500 dark:text-gray-400">The key is shown once. Keep it off this server (a password manager, or printed in a safe). Without it, encrypted backups cannot be restored.</p>
        <FwbButton v-if="!status.settings.hasKey" color="alternative" :disabled="busy" data-testid="backup-generate-key" @click="generateKey(false)">Generate key</FwbButton>
        <FwbButton v-else color="alternative" :disabled="busy" @click="confirmReplace = true">Replace key…</FwbButton>
      </section>

      <section class="space-y-3">
        <div class="flex items-center gap-3">
          <h2 class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">Recent runs</h2>
          <FwbButton size="sm" :disabled="busy" data-testid="backup-now" @click="backUpNow">Back up now</FwbButton>
          <button type="button" class="text-sm text-blue-700 underline dark:text-blue-300" @click="load">Refresh</button>
        </div>
        <p v-if="!status.runs.length" class="m-0 text-sm text-gray-500 dark:text-gray-400">No backup has run yet.</p>
        <ul v-else class="m-0 list-none space-y-2 p-0" data-testid="backup-runs">
          <li v-for="r in status.runs" :key="r.id" class="text-sm text-gray-700 dark:text-gray-300">
            <span class="mr-2 rounded px-1.5 py-0.5 text-xs font-semibold" :class="stateClass(r.state)">{{ r.state }}</span>
            {{ timeAgo(r.startedAt) }} ({{ r.trigger }})
            <span v-if="r.path"> — <code>{{ r.path }}</code> {{ size(r.bytes) }}<span v-if="r.encrypted">, encrypted</span></span>
            <span v-if="r.reason" class="block text-gray-500 dark:text-gray-400">{{ r.reason }}</span>
          </li>
        </ul>
      </section>

      <section class="space-y-2">
        <h2 class="m-0 text-lg font-semibold text-gray-900 dark:text-gray-100">In the folder</h2>
        <p v-if="!status.stored.length" class="m-0 text-sm text-gray-500 dark:text-gray-400">No backups in {{ status.settings.effectiveDir }}.</p>
        <ul v-else class="m-0 list-none space-y-1 p-0">
          <li v-for="b in status.stored" :key="b.name" class="text-sm text-gray-700 dark:text-gray-300">
            <code>{{ b.name }}</code> {{ size(b.bytes) }}<span v-if="b.encrypted">, encrypted</span><span v-if="b.createdAt === null" class="text-red-700 dark:text-red-300"> (manifest unreadable)</span>
          </li>
        </ul>
        <p class="m-0 text-sm text-gray-500 dark:text-gray-400">Keeps every backup from the last 48 hours, then 14 daily and 8 weekly. Restoring is a command on the server: see the backup and restore how-to.</p>
      </section>
    </div>

    <BuilderSimpleModal v-if="confirmReplace" title="Replace the backup key?" @close="confirmReplace = false">
      <p class="m-0 text-gray-700 dark:text-gray-200">Backups already made with the current key still need the current key to restore. Keep it until those backups have expired. New backups will use the new key.</p>
      <template #footer>
        <FwbButton color="red" :disabled="busy" @click="generateKey(true)">Replace the key</FwbButton>
      </template>
    </BuilderSimpleModal>

    <BuilderSimpleModal v-if="keyShown" title="Your backup key" @close="closeKey">
      <p class="m-0 mb-3 text-gray-700 dark:text-gray-200">This is the only time the key is shown. Store it off this server now. Anyone with the key and a backup can read the backup; without the key, encrypted backups cannot be restored.</p>
      <code class="block break-all rounded bg-gray-100 p-3 font-mono text-sm text-gray-900 dark:bg-gray-900 dark:text-gray-100" data-testid="backup-key">{{ keyShown.key }}</code>
      <p class="mt-2 mb-0 text-sm text-gray-500 dark:text-gray-400">Fingerprint {{ keyShown.fingerprint }} (recorded in each backup's manifest).</p>
      <template #footer>
        <div class="flex flex-wrap gap-2">
          <FwbButton color="alternative" @click="copyKey">{{ copied ? 'Copied' : 'Copy' }}</FwbButton>
          <FwbButton color="alternative" @click="downloadKey">Download</FwbButton>
          <FwbButton @click="closeKey">I have stored it</FwbButton>
        </div>
      </template>
    </BuilderSimpleModal>
    </template>
  </div>
</template>
