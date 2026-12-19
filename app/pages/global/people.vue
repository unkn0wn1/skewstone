<script setup lang="ts">
import GlobalNav from '../../components/global/GlobalNav.vue'
import { timeAgo } from '../../utils/format'
import { ROLES, type Role } from '#shared/roles'
import type { PersonItem, PersonMembership } from '../../composables/usePeople'

definePageMeta({ layout: 'builder' })
const capabilities = useCapabilities()
const {
  loading, error, saved, people, sites, inviting, inviteName, inviteEmail, inviteRole, inviteSiteId, inviteLink,
  load, invite, patch, deactivate, reactivate, resetTotp,
} = usePeople('install')
const roleOptions = ROLES.map((role) => ({ name: role[0]!.toUpperCase() + role.slice(1), value: role }))

function cell(person: PersonItem, siteId: string): PersonMembership | undefined {
  return person.memberships.find((row) => row.siteId === siteId)
}

function label(row: PersonMembership | undefined): string {
  if (!row || row.status === 'none') return 'None'
  if (row.status === 'removed') return 'Disabled'
  return row.role[0]!.toUpperCase() + row.role.slice(1)
}

async function setRole(person: PersonItem, siteId: string, role: string) {
  const current = cell(person, siteId)
  if (role === 'none' && (!current || current.status === 'removed')) return
  if (current?.status === 'removed') {
    if (!confirm(`This account was disabled on this site by ${current.disabledByName ?? 'an admin'} on ${current.disabledAt}. Are you sure you want to re-enable it?`)) return
    await patch(person, { site_id: siteId, role, status: 'active', override_site_disable: true }, `Updated ${person.name}.`)
    return
  }
  await patch(person, { site_id: siteId, role }, `Updated ${person.name}.`)
}

async function disableOn(person: PersonItem, siteId: string) {
  if (!confirm(`Disable ${person.name} on this site? They keep any other site.`)) return
  await patch(person, { site_id: siteId, status: 'removed' }, `${person.name} is disabled on that site.`)
}

onMounted(() => {
  if (capabilities.can('users.manage') && capabilities.can('system.read')) void load()
})
</script>

<template>
  <div class="sb-page">
    <GlobalNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">People</h1>
      </template>
    </GlobalNav>
    <p v-if="!capabilities.can('system.read')" class="text-gray-600 dark:text-gray-400">Only an operator can do that.</p>
    <template v-else>
      <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">Everyone on this install. Each site cell is None, Publisher, Designer, Admin, or Disabled.</p>
      <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
      <FwbAlert v-else-if="saved" type="success" class="mb-4">{{ saved }}</FwbAlert>
      <div v-if="inviteLink" class="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-700 dark:bg-emerald-950">
        <code class="block break-all text-xs">{{ inviteLink }}</code>
      </div>
      <form class="mb-8 flex flex-wrap items-end gap-3" @submit.prevent="invite">
        <div class="w-40"><FwbInput v-model="inviteName" label="Name" /></div>
        <div class="w-56"><FwbInput v-model="inviteEmail" type="email" label="Email" /></div>
        <div class="w-40"><FwbSelect :model-value="inviteRole" label="Role" :options="roleOptions" @update:model-value="inviteRole = String($event) as Role" /></div>
        <div class="w-48">
          <label class="mb-1 block text-sm text-gray-700 dark:text-gray-300">Site</label>
          <select v-model="inviteSiteId" aria-label="Site" class="w-full rounded-md border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-800">
            <option v-for="site in sites" :key="site.id" :value="site.id">{{ site.name }}</option>
          </select>
        </div>
        <FwbButton type="submit" :disabled="inviting">{{ inviting ? 'Sending…' : 'Send invite' }}</FwbButton>
      </form>
      <p v-if="loading" class="text-gray-500">Loading…</p>
      <div v-else class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead>
            <tr class="border-b border-gray-200 dark:border-gray-700">
              <th class="py-2 pr-3">Name</th>
              <th class="py-2 pr-3">Email</th>
              <th class="py-2 pr-3">Status</th>
              <th class="py-2 pr-3">Last sign-in</th>
              <th class="py-2 pr-3">Two-factor</th>
              <th v-for="site in sites" :key="site.id" class="py-2 pr-3">{{ site.name }}</th>
              <th class="py-2"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="person in people" :key="person.id" class="border-b border-gray-100 dark:border-gray-800">
              <td class="py-2 pr-3">
                {{ person.name }}
                <span v-if="person.isOperator" class="ml-2 rounded bg-purple-100 px-2 py-0.5 text-xs text-purple-800 dark:bg-purple-900 dark:text-purple-200">Operator</span>
              </td>
              <td class="py-2 pr-3">{{ person.email }}</td>
              <td class="py-2 pr-3">{{ person.status }}</td>
              <td class="py-2 pr-3">{{ person.lastLoginAt ? timeAgo(person.lastLoginAt) : 'Never' }}</td>
              <td class="py-2 pr-3">{{ person.totpEnabled ? 'On' : 'Off' }}</td>
              <td v-for="site in sites" :key="site.id" class="py-2 pr-3">
                <select
                  class="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm dark:border-gray-600 dark:bg-gray-800"
                  :aria-label="`Role for ${person.name}`"
                  :value="cell(person, site.id)?.status === 'removed' ? 'removed' : (cell(person, site.id)?.role ?? 'none')"
                  :disabled="!person.affordances.changeRole && cell(person, site.id)?.status !== 'removed'"
                  @change="setRole(person, site.id, ($event.target as HTMLSelectElement).value)"
                >
                  <option value="none">None</option>
                  <option v-for="role in ROLES" :key="role" :value="role">{{ role[0]!.toUpperCase() + role.slice(1) }}</option>
                  <option v-if="cell(person, site.id)?.status === 'removed'" value="removed">Disabled</option>
                </select>
                <p v-if="cell(person, site.id)?.status === 'removed'" class="m-0 mt-1 text-xs text-gray-500">
                  {{ label(cell(person, site.id)) }} by {{ cell(person, site.id)?.disabledByName }} {{ cell(person, site.id)?.disabledAt ? timeAgo(cell(person, site.id)!.disabledAt!) : '' }}
                </p>
                <FwbButton v-if="person.affordances.disable && cell(person, site.id)?.status === 'active'" size="xs" color="light" class="mt-1" @click="disableOn(person, site.id)">Disable</FwbButton>
              </td>
              <td class="py-2">
                <label v-if="person.affordances.setOperator" class="mr-2 text-xs">
                  <input type="checkbox" :checked="person.isOperator" @change="patch(person, { site_id: sites[0]?.id, is_operator: ($event.target as HTMLInputElement).checked }, person.name)">
                  Operator
                </label>
                <FwbButton v-if="person.affordances.resetTotp" size="xs" color="light" class="mr-1" @click="resetTotp(person)">Reset two-factor</FwbButton>
                <FwbButton v-if="person.affordances.deactivateAccount" size="xs" color="light" class="mr-1" @click="deactivate(person)">Deactivate</FwbButton>
                <FwbButton v-if="person.status === 'deactivated'" size="xs" @click="reactivate(person)">Reactivate</FwbButton>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>
