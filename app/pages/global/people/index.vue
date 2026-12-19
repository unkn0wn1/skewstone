<script setup lang="ts">
import GlobalNav from '../../../components/global/GlobalNav.vue'
import { timeAgo } from '../../../utils/format'
import { matchesPersonSearch, siteCountLabel } from '../../../utils/people-list'
import { ROLES, type Role } from '#shared/roles'

definePageMeta({ layout: 'builder' })
const capabilities = useCapabilities()
const {
  loading, error, saved, people, sites, inviting, inviteName, inviteEmail, inviteRole, inviteSiteId, inviteLink, siteFilter,
  load, invite,
} = usePeople('install')
const roleOptions = ROLES.map((role) => ({ name: role[0]!.toUpperCase() + role.slice(1), value: role }))
const search = ref('')
const statusFilter = ref('')
const operatorFilter = ref('')
const showInvite = ref(false)

watch(siteFilter, () => { void load() })

async function sendInvite() {
  await invite()
  if (!error.value) showInvite.value = false
}

onMounted(() => {
  if (capabilities.can('users.manage') && capabilities.can('system.read')) void load()
})
</script>

<template>
  <div class="sb-page overflow-x-hidden">
    <GlobalNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">People</h1>
      </template>
      <template v-if="capabilities.can('system.read')" #actions>
        <FwbButton @click="showInvite = true">Add a person</FwbButton>
      </template>
    </GlobalNav>
    <p v-if="!capabilities.can('system.read')" class="text-gray-600 dark:text-gray-400">Only an operator can do that.</p>
    <template v-else>
      <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">Everyone on this install. Open a person to see their sites, tokens and account settings.</p>
      <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
      <FwbAlert v-else-if="saved" type="success" class="mb-4">{{ saved }}</FwbAlert>
      <div v-if="inviteLink" class="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-700 dark:bg-emerald-950">
        <code class="block break-all text-xs">{{ inviteLink }}</code>
      </div>
      <div class="mb-6 flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end">
        <label class="relative block w-full md:w-72">
          <span class="sr-only">Search people</span>
          <input v-model="search" type="search" placeholder="Search name or email" class="block w-full rounded-lg border border-gray-200 bg-white py-2 px-3 text-sm text-gray-900 placeholder:text-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:text-white" />
        </label>
        <label class="block w-full text-sm md:w-40">
          <span class="mb-1 block text-gray-700 dark:text-gray-300">Status</span>
          <select v-model="statusFilter" aria-label="Status" class="w-full rounded-md border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-800">
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="invited">Invited</option>
            <option value="deactivated">Deactivated</option>
          </select>
        </label>
        <label class="block w-full text-sm md:w-40">
          <span class="mb-1 block text-gray-700 dark:text-gray-300">Operator</span>
          <select v-model="operatorFilter" aria-label="Operator" class="w-full rounded-md border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-800">
            <option value="">All</option>
            <option value="yes">Operators</option>
            <option value="no">Not operators</option>
          </select>
        </label>
        <label class="block w-full text-sm md:w-48">
          <span class="mb-1 block text-gray-700 dark:text-gray-300">Site</span>
          <select v-model="siteFilter" aria-label="Filter by site" class="w-full rounded-md border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-800">
            <option value="">Every site</option>
            <option v-for="site in sites" :key="site.id" :value="site.id">{{ site.name }}</option>
          </select>
        </label>
      </div>
      <p v-if="loading" class="text-gray-500">Loading…</p>
      <template v-else>
        <ul class="m-0 list-none space-y-3 p-0 md:hidden">
          <li v-for="person in people" v-show="matchesPersonSearch(person, search) && (!statusFilter || person.status === statusFilter) && (operatorFilter === '' || (operatorFilter === 'yes') === person.isOperator)" :key="person.id" class="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
            <NuxtLink :to="`/global/people/${person.id}`" class="font-medium text-blue-700 no-underline dark:text-blue-300">{{ person.name }}</NuxtLink>
            <span v-if="person.isOperator" class="ml-2 rounded bg-purple-100 px-2 py-0.5 text-xs text-purple-800 dark:bg-purple-900 dark:text-purple-200">Operator</span>
            <p class="mt-1 mb-0 break-all text-sm text-gray-600 dark:text-gray-400">{{ person.email }}</p>
            <p class="mt-1 mb-0 text-sm text-gray-600 dark:text-gray-400">{{ siteCountLabel(person.memberships.length) }} · {{ person.status }} · Two-factor {{ person.totpEnabled ? 'on' : 'off' }} · {{ person.lastLoginAt ? timeAgo(person.lastLoginAt) : 'Never signed in' }}</p>
          </li>
        </ul>
        <div class="hidden overflow-x-auto md:block">
          <table class="w-full text-left text-sm">
            <thead>
              <tr class="border-b border-gray-200 dark:border-gray-700">
                <th class="py-2 pr-3">Name</th>
                <th class="py-2 pr-3">Email</th>
                <th class="py-2 pr-3">Sites</th>
                <th class="py-2 pr-3">Status</th>
                <th class="py-2 pr-3">Last sign-in</th>
                <th class="py-2">Two-factor</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="person in people" v-show="matchesPersonSearch(person, search) && (!statusFilter || person.status === statusFilter) && (operatorFilter === '' || (operatorFilter === 'yes') === person.isOperator)" :key="person.id" class="border-b border-gray-100 dark:border-gray-800">
                <td class="py-2 pr-3">
                  <NuxtLink :to="`/global/people/${person.id}`" class="font-medium text-blue-700 no-underline dark:text-blue-300">{{ person.name }}</NuxtLink>
                  <span v-if="person.isOperator" class="ml-2 rounded bg-purple-100 px-2 py-0.5 text-xs text-purple-800 dark:bg-purple-900 dark:text-purple-200">Operator</span>
                </td>
                <td class="py-2 pr-3">{{ person.email }}</td>
                <td class="py-2 pr-3">{{ siteCountLabel(person.memberships.length) }}</td>
                <td class="py-2 pr-3">{{ person.status }}</td>
                <td class="py-2 pr-3">{{ person.lastLoginAt ? timeAgo(person.lastLoginAt) : 'Never' }}</td>
                <td class="py-2">{{ person.totpEnabled ? 'On' : 'Off' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="!people.length" class="text-gray-500">No people yet.</p>
      </template>
    </template>

    <FwbModal v-if="showInvite" @close="showInvite = false">
      <template #header>Add a person</template>
      <template #body>
        <form class="flex flex-col gap-4" @submit.prevent="sendInvite">
          <FwbInput v-model="inviteName" label="Name" />
          <FwbInput v-model="inviteEmail" type="email" label="Email" />
          <FwbSelect :model-value="inviteRole" label="Role" :options="roleOptions" @update:model-value="inviteRole = String($event) as Role" />
          <label class="block text-sm">
            <span class="mb-1 block text-gray-700 dark:text-gray-300">Site</span>
            <select v-model="inviteSiteId" aria-label="Site" class="w-full rounded-md border border-gray-300 bg-white px-2 py-2 text-sm dark:border-gray-600 dark:bg-gray-800">
              <option v-for="site in sites" :key="site.id" :value="site.id">{{ site.name }}</option>
            </select>
          </label>
        </form>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <FwbButton color="light" @click="showInvite = false">Cancel</FwbButton>
          <FwbButton :disabled="inviting" @click="sendInvite">{{ inviting ? 'Sending…' : 'Send invite' }}</FwbButton>
        </div>
      </template>
    </FwbModal>
  </div>
</template>
