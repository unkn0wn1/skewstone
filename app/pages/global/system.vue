<script setup lang="ts">
import { timeAgo } from '../../utils/format'
import GlobalNav from '../../components/global/GlobalNav.vue'

definePageMeta({ layout: 'builder' })

const capabilities = useCapabilities()
const { loading, error, status, load } = useGlobalSystem()

function bytes(n: number | null | undefined): string {
  if (n == null) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`
}

function uptime(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (h > 48) return `${Math.floor(h / 24)}d ${h % 24}h`
  if (h) return `${h}h ${m}m`
  return `${m}m`
}

onMounted(() => {
  if (capabilities.can('system.read')) void load()
})
</script>

<template>
  <div class="sb-page">
    <GlobalNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">System</h1>
      </template>
    </GlobalNav>
    <p v-if="!capabilities.can('system.read')" class="text-gray-600 dark:text-gray-400">Only an operator can do that.</p>
    <template v-else>
    <SettingsDemoNotice />
    <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">This screen is for operators. It shows whether the server and each site's job queue are healthy.</p>
    <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading…</p>
    <div v-else-if="status" class="max-w-3xl space-y-8">
      <dl class="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div><dt class="text-gray-500 dark:text-gray-400">Version</dt><dd class="m-0 font-medium text-gray-900 dark:text-gray-100">{{ status.version }}</dd></div>
        <div><dt class="text-gray-500 dark:text-gray-400">Node</dt><dd class="m-0 font-medium text-gray-900 dark:text-gray-100">{{ status.node }}</dd></div>
        <div><dt class="text-gray-500 dark:text-gray-400">Up for</dt><dd class="m-0 font-medium text-gray-900 dark:text-gray-100">{{ uptime(status.uptimeSeconds) }}</dd></div>
        <div><dt class="text-gray-500 dark:text-gray-400">Memory</dt><dd class="m-0 font-medium text-gray-900 dark:text-gray-100">{{ bytes(status.memoryRssBytes) }}</dd></div>
        <div v-if="status.databasePath"><dt class="text-gray-500 dark:text-gray-400">Data directory</dt><dd class="m-0 break-all font-mono text-xs text-gray-900 dark:text-gray-100">{{ status.databasePath }}</dd></div>
        <div>
          <dt class="text-gray-500 dark:text-gray-400">Disk</dt>
          <dd class="m-0 font-medium text-gray-900 dark:text-gray-100">{{ status.disk ? `${bytes(status.disk.freeBytes)} free of ${bytes(status.disk.totalBytes)}` : '—' }}</dd>
        </div>
        <div>
          <dt class="text-gray-500 dark:text-gray-400">Last backup</dt>
          <dd class="m-0 font-medium text-gray-900 dark:text-gray-100">{{ status.lastBackup?.finishedAt ? `${status.lastBackup.state}, ${timeAgo(status.lastBackup.finishedAt)}` : (status.lastBackup?.state ?? 'None') }}</dd>
        </div>
        <div>
          <dt class="text-gray-500 dark:text-gray-400">Root domain</dt>
          <dd class="m-0 font-medium text-gray-900 dark:text-gray-100">{{ status.rootDomain ?? 'Not set' }}</dd>
        </div>
        <div>
          <dt class="text-gray-500 dark:text-gray-400">Cloudflare zone</dt>
          <dd class="m-0 font-medium text-gray-900 dark:text-gray-100">{{ status.cloudflareZone ?? 'Not set' }}</dd>
        </div>
      </dl>
      <p class="m-0 text-sm text-gray-500 dark:text-gray-400">Change the root domain and the Cloudflare zone in the environment and restart. Each site's Cloudflare API token stays on Settings, Integrations.</p>
      <section>
        <h2 class="m-0 mb-3 text-lg font-semibold text-gray-900 dark:text-gray-100">Sites</h2>
        <ul class="m-0 list-none space-y-3 p-0 text-sm">
          <li v-for="site in status.sites" :key="site.id" class="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
            <p class="m-0 font-medium text-gray-900 dark:text-gray-100">{{ site.name || site.slug || site.id }} <span class="font-normal text-gray-500">{{ site.status }}</span></p>
            <p class="mt-1 mb-0 text-gray-600 dark:text-gray-400">Database {{ bytes(site.databaseBytes) }} · {{ site.lastPublishedAt ? `Last publish ${timeAgo(site.lastPublishedAt)}` : 'Never published' }}</p>
            <p v-if="!site.jobs.counts.length" class="mt-1 mb-0 text-gray-500">No jobs in the queue.</p>
            <ul v-else class="mt-1 mb-0 list-none p-0">
              <li v-for="row in site.jobs.counts" :key="`${row.lane}-${row.state}`">{{ row.lane }} — {{ row.state }} ({{ row.n }})</li>
            </ul>
            <ul v-if="site.jobs.recentFailures.length" class="mt-1 mb-0 list-none p-0">
              <li v-for="job in site.jobs.recentFailures" :key="job.id" class="text-gray-800 dark:text-gray-200">{{ job.kind }} — {{ job.lastError || 'Failed' }}</li>
            </ul>
          </li>
        </ul>
      </section>
    </div>
    </template>
  </div>
</template>
