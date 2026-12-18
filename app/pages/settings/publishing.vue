<script setup lang="ts">
import type { ReleaseItem } from '../../composables/usePublishing'
import { timeAgo } from '../../utils/format'
import SettingsNav from '../../components/settings/SettingsNav.vue'
import GlassToggle from '../../components/settings/GlassToggle.vue'

definePageMeta({ layout: 'builder' })

const capabilities = useCapabilities()
const canRollback = computed(() => capabilities.can('site.rollback'))
const canRebuild = canRollback
const canAudit = computed(() => capabilities.can('audit.read'))
const canGlass = computed(() => capabilities.can('glass.manage'))
const { loading, error, saved, releases, audit, rollbackId, rollbackReason, rolling, rebuildReason, rebuilding, load, rollback, rebuild } = usePublishing(() => !!canAudit.value)

const kindLabel: Record<ReleaseItem['kind'], string> = {
  publish: 'Publish',
  rollback: 'Rollback',
  full_render: 'Full rebuild',
}

onMounted(load)
</script>

<template>
  <div class="sb-page">
    <SettingsNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Publishing</h1>
      </template>
    </SettingsNav>
    <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">Recent releases of the public site. Rolling back is an emergency step for admins: it restores an earlier release and does not wait for anyone else.</p>
    <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
    <FwbAlert v-else-if="saved" type="success" class="mb-4">{{ saved }}</FwbAlert>
    <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading…</p>
    <div v-else class="space-y-10">
      <GlassToggle v-if="canGlass" />
      <section v-if="canRebuild" class="max-w-2xl rounded-lg border border-gray-200 p-4 dark:border-gray-700">
        <h2 class="mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">Rebuild site</h2>
        <p class="m-0 mb-3 text-sm text-gray-700 dark:text-gray-300">The first start after an upgrade rebuilds the live pages in the background. Use this when the live site still looks out of date. This does not publish drafts. Roll back undoes it.</p>
        <form class="space-y-3" @submit.prevent="rebuild">
          <FwbInput v-model="rebuildReason" label="Reason" />
          <FwbButton type="submit" :disabled="rebuilding || rebuildReason.trim().length < 5">{{ rebuilding ? 'Rebuilding…' : 'Rebuild site' }}</FwbButton>
        </form>
      </section>
      <section>
        <h2 class="mb-3 text-lg font-semibold text-gray-900 dark:text-gray-100">Releases</h2>
        <p v-if="!releases.length" class="text-sm text-gray-500 dark:text-gray-400">No releases yet.</p>
        <FwbTable v-else hoverable>
          <FwbTableHead>
            <FwbTableHeadCell>When</FwbTableHeadCell>
            <FwbTableHeadCell>Kind</FwbTableHeadCell>
            <FwbTableHeadCell>State</FwbTableHeadCell>
            <FwbTableHeadCell>Notes</FwbTableHeadCell>
            <FwbTableHeadCell v-if="canRollback"><span class="sr-only">Actions</span></FwbTableHeadCell>
          </FwbTableHead>
          <FwbTableBody>
            <FwbTableRow v-for="item in releases" :key="item.id">
              <FwbTableCell>{{ timeAgo(item.createdAt) }}</FwbTableCell>
              <FwbTableCell>{{ kindLabel[item.kind] }}</FwbTableCell>
              <FwbTableCell>{{ item.state === 'live' ? 'Live' : item.state === 'superseded' ? 'Replaced' : item.state === 'building' ? 'Building' : 'Failed' }}</FwbTableCell>
              <FwbTableCell class="text-sm text-gray-600 dark:text-gray-400">{{ item.error || item.reason || (item.reviewId ? 'Published by a person or agent' : '') }}</FwbTableCell>
              <FwbTableCell v-if="canRollback">
                <FwbButton v-if="item.state !== 'live'" color="light" size="sm" @click="rollbackId = item.id">Roll back to this</FwbButton>
              </FwbTableCell>
            </FwbTableRow>
          </FwbTableBody>
        </FwbTable>
        <form v-if="canRollback && rollbackId" class="mt-4 max-w-xl space-y-3 rounded-lg border border-gray-200 dark:border-gray-700 p-4" @submit.prevent="rollback">
          <p class="m-0 text-sm text-gray-700 dark:text-gray-300">Explain why you're rolling back (at least a few words). This is recorded in the activity log.</p>
          <FwbInput v-model="rollbackReason" label="Reason" />
          <div class="flex gap-2">
            <FwbButton type="submit" :disabled="rolling || rollbackReason.trim().length < 5">{{ rolling ? 'Rolling back…' : 'Confirm rollback' }}</FwbButton>
            <FwbButton color="light" type="button" @click="rollbackId = ''; rollbackReason = ''">Cancel</FwbButton>
          </div>
        </form>
      </section>
      <section v-if="canAudit">
        <h2 class="mb-3 text-lg font-semibold text-gray-900 dark:text-gray-100">Recent activity</h2>
        <p v-if="!audit.length" class="text-sm text-gray-500 dark:text-gray-400">No activity yet.</p>
        <ul v-else class="m-0 list-none space-y-2 p-0">
          <li v-for="item in audit" :key="item.id" class="text-sm text-gray-700 dark:text-gray-300">
            <span class="text-gray-500 dark:text-gray-400">{{ timeAgo(item.at) }}</span>
            — {{ item.action }}<span v-if="item.targetType"> on {{ item.targetType }}</span>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
