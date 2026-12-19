<script setup lang="ts">
import GlobalNav from '../../../components/global/GlobalNav.vue'
import { timeAgo } from '../../../utils/format'
import { ROLES } from '#shared/roles'
import type { PersonMembership } from '../../../composables/usePeople'

definePageMeta({ layout: 'builder' })
const route = useRoute()
const capabilities = useCapabilities()
const personId = computed(() => String(route.params.id ?? ''))
const {
  loading, error, saved, person, sites, tokens, activity, addSiteId, addRole,
  load, loadTokens, loadActivity, patch, deactivate, reactivate, resetTotp, setTokenStatus, revokeToken,
} = usePerson(() => personId.value)

const spareSites = computed(() => {
  const taken = new Set((person.value?.memberships ?? []).filter((row) => row.status !== 'none').map((row) => row.siteId))
  return sites.value.filter((site) => !taken.has(site.id))
})

function membershipLabel(row: PersonMembership): string {
  if (row.status === 'removed') return 'Disabled'
  if (row.status === 'invited') return 'Invited'
  return row.role[0]!.toUpperCase() + row.role.slice(1)
}

async function setRole(row: PersonMembership, role: string) {
  if (!person.value) return
  if (role === 'none') {
    await patch({ site_id: row.siteId, role: 'none' }, `Removed ${person.value.name} from ${row.name}.`)
    return
  }
  if (row.status === 'removed') {
    if (!confirm(`This account was disabled on this site by ${row.disabledByName ?? 'an admin'} on ${row.disabledAt}. Are you sure you want to re-enable it?`)) return
    await patch({ site_id: row.siteId, role, status: 'active', override_site_disable: true }, `Updated ${person.value.name}.`)
    return
  }
  await patch({ site_id: row.siteId, role }, `Updated ${person.value.name}.`)
}

async function disableOn(row: PersonMembership) {
  if (!person.value) return
  if (!confirm(`Disable ${person.value.name} on ${row.name}? They keep any other site.`)) return
  await patch({ site_id: row.siteId, status: 'removed' }, `${person.value.name} is disabled on ${row.name}.`)
}

async function addToSite() {
  if (!person.value || !addSiteId.value) return
  await patch({ site_id: addSiteId.value, role: addRole.value }, `Added ${person.value.name} to that site.`)
}

onMounted(async () => {
  if (!capabilities.can('system.read')) return
  await load()
  if (capabilities.can('settings.manage')) await loadTokens()
  if (capabilities.can('audit.read')) await loadActivity()
})
</script>

<template>
  <div class="sb-page overflow-x-hidden">
    <GlobalNav :back="{ to: '/global/people', label: 'People' }">
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">{{ person?.name ?? 'Person' }}</h1>
      </template>
    </GlobalNav>
    <p v-if="!capabilities.can('system.read')" class="text-gray-600 dark:text-gray-400">Only an operator can do that.</p>
    <template v-else>
      <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
      <FwbAlert v-else-if="saved" type="success" class="mb-4">{{ saved }}</FwbAlert>
      <p v-if="loading" class="text-gray-500">Loading…</p>
      <template v-else-if="person">
        <UiCard class="mb-6">
          <p class="m-0 break-all text-gray-700 dark:text-gray-300">{{ person.email }}</p>
          <p class="mt-2 mb-0 text-sm text-gray-600 dark:text-gray-400">
            <span v-if="person.isOperator" class="mr-2 rounded bg-purple-100 px-2 py-0.5 text-xs text-purple-800 dark:bg-purple-900 dark:text-purple-200">Operator</span>
            {{ person.status }} · Two-factor {{ person.totpEnabled ? 'on' : 'off' }} · {{ person.lastLoginAt ? `Last sign-in ${timeAgo(person.lastLoginAt)}` : 'Never signed in' }}
          </p>
          <div class="mt-4 flex flex-wrap gap-2">
            <label v-if="person.affordances.setOperator" class="mr-2 text-sm">
              <input type="checkbox" :checked="person.isOperator" @change="patch({ site_id: person.memberships[0]?.siteId ?? sites[0]?.id, is_operator: ($event.target as HTMLInputElement).checked }, person.name)">
              Operator
            </label>
            <FwbButton v-if="person.affordances.resetTotp" size="sm" color="light" @click="resetTotp">Reset two-factor</FwbButton>
            <FwbButton v-if="person.affordances.deactivateAccount" size="sm" color="light" @click="deactivate">Deactivate</FwbButton>
            <FwbButton v-if="person.status === 'deactivated'" size="sm" @click="reactivate">Reactivate</FwbButton>
          </div>
        </UiCard>

        <UiCard title="Sites" class="mb-6">
          <div class="overflow-x-auto">
            <table class="w-full text-left text-sm">
              <thead>
                <tr class="border-b border-gray-200 dark:border-gray-700">
                  <th class="py-2 pr-3">Site</th>
                  <th class="py-2 pr-3">Role</th>
                  <th class="py-2 pr-3">Status</th>
                  <th class="py-2"><span class="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in person.memberships" :key="row.siteId" class="border-b border-gray-100 dark:border-gray-800">
                  <td class="py-2 pr-3">{{ row.name }}</td>
                  <td class="py-2 pr-3">
                    <select
                      class="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm dark:border-gray-600 dark:bg-gray-800"
                      :aria-label="`Role on ${row.name}`"
                      :value="row.status === 'removed' ? 'removed' : row.role"
                      :disabled="!person.affordances.changeRole && row.status !== 'removed'"
                      @change="setRole(row, ($event.target as HTMLSelectElement).value)"
                    >
                      <option value="none">None</option>
                      <option v-for="role in ROLES" :key="role" :value="role">{{ role[0]!.toUpperCase() + role.slice(1) }}</option>
                      <option v-if="row.status === 'removed'" value="removed">Disabled</option>
                    </select>
                  </td>
                  <td class="py-2 pr-3">
                    {{ membershipLabel(row) }}
                    <p v-if="row.status === 'removed'" class="m-0 mt-1 text-xs text-gray-500">
                      Disabled by {{ row.disabledByName }} {{ row.disabledAt ? timeAgo(row.disabledAt) : '' }}
                    </p>
                  </td>
                  <td class="py-2">
                    <FwbButton v-if="person.affordances.disable && row.status === 'active'" size="xs" color="light" class="mr-1" @click="disableOn(row)">Disable</FwbButton>
                    <FwbButton v-if="person.affordances.changeRole" size="xs" color="light" @click="setRole(row, 'none')">Remove</FwbButton>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="!person.memberships.length" class="text-sm text-gray-500">This person is not on a site yet.</p>
          <form v-if="person.affordances.changeRole && spareSites.length" class="mt-4 flex flex-wrap items-end gap-3" @submit.prevent="addToSite">
            <label class="block w-full text-sm sm:w-48">
              <span class="mb-1 block text-gray-700 dark:text-gray-300">Add to a site</span>
              <select v-model="addSiteId" aria-label="Add to a site" class="w-full rounded-md border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-800">
                <option v-for="site in spareSites" :key="site.id" :value="site.id">{{ site.name }}</option>
              </select>
            </label>
            <label class="block w-full text-sm sm:w-40">
              <span class="mb-1 block text-gray-700 dark:text-gray-300">Role</span>
              <select v-model="addRole" aria-label="Role on the new site" class="w-full rounded-md border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-800">
                <option v-for="role in ROLES" :key="role" :value="role">{{ role[0]!.toUpperCase() + role.slice(1) }}</option>
              </select>
            </label>
            <FwbButton type="submit" size="sm">Add</FwbButton>
          </form>
        </UiCard>

        <UiCard v-if="capabilities.can('settings.manage')" title="Tokens and app connections" class="mb-6">
          <ul class="m-0 list-none space-y-3 p-0 text-sm">
            <li v-for="token in tokens" :key="token.id" class="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
              <p class="m-0 font-medium text-gray-900 dark:text-gray-100">
                {{ token.kind === 'oauth' ? (token.clientName || token.name) : token.name }}
                <span v-if="token.kind === 'oauth'" class="font-normal text-gray-500"> · {{ token.redirectHost }}</span>
              </p>
              <p class="mt-1 mb-0 text-gray-600 dark:text-gray-400">{{ token.access === 'draft' ? 'Read and edit' : 'Read only' }} · {{ token.status }} · {{ token.lastUsedAt ? `Last used ${timeAgo(token.lastUsedAt)}` : 'Never used' }}</p>
              <div class="mt-2 flex flex-wrap gap-2">
                <FwbButton v-if="token.status === 'active'" size="sm" color="alternative" @click="setTokenStatus(token, 'paused')">Pause</FwbButton>
                <FwbButton v-if="token.status === 'paused' && token.kind !== 'oauth'" size="sm" @click="setTokenStatus(token, 'active')">Resume</FwbButton>
                <FwbButton v-if="token.status !== 'revoked'" size="sm" color="red" @click="revokeToken(token)">Revoke</FwbButton>
              </div>
            </li>
            <li v-if="!tokens.length" class="text-gray-500">No tokens for this person.</li>
          </ul>
        </UiCard>

        <UiCard v-if="capabilities.can('audit.read')" title="Recent activity">
          <p class="mb-3 mt-0 text-sm text-gray-600 dark:text-gray-400">Actions this person took on the site you have open.</p>
          <ul class="m-0 list-none space-y-2 p-0 text-sm">
            <li v-for="item in activity" :key="item.id">{{ item.action }} · {{ timeAgo(item.at) }}</li>
            <li v-if="!activity.length" class="text-gray-500">No recent activity on this site.</li>
          </ul>
        </UiCard>
      </template>
    </template>
  </div>
</template>
