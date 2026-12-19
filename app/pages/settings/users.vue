<script setup lang="ts">
import { timeAgo } from '../../utils/format'
import { ROLES, type Role } from '#shared/roles'
import type { PersonItem } from '../../composables/usePeople'
import SettingsNav from '../../components/settings/SettingsNav.vue'
import AiAccess from '../../components/users/AiAccess.vue'

definePageMeta({ layout: 'builder' })

const capabilities = useCapabilities()
const {
  loading, error, saved, people, inviting, inviteName, inviteEmail, inviteRole, inviteLink,
  load, invite, patch, resetTotp,
} = usePeople('site')
const roleOptions = ROLES.map((role) => ({ name: role[0]!.toUpperCase() + role.slice(1), value: role }))
const aiFor = ref<PersonItem | null>(null)

function membership(person: PersonItem) {
  return person.memberships[0]
}

async function changeRole(person: PersonItem, role: string) {
  const row = membership(person)
  if (!row) return
  if (row.status === 'removed') {
    if (!confirm(`This account was disabled on this site by ${row.disabledByName ?? 'an admin'} on ${row.disabledAt}. Are you sure you want to re-enable it?`)) return
    await patch(person, { site_id: row.siteId, role, status: 'active', override_site_disable: true }, `Updated ${person.name}.`)
    return
  }
  await patch(person, { site_id: row.siteId, role }, `Updated ${person.name}'s role.`)
}

async function disable(person: PersonItem) {
  const row = membership(person)
  if (!row) return
  if (!confirm(`Disable ${person.name} on this site? They stay signed in if they still have another site.`)) return
  await patch(person, { site_id: row.siteId, status: 'removed' }, `${person.name} is disabled on this site.`)
}

async function enable(person: PersonItem) {
  const row = membership(person)
  if (!row) return
  if (!confirm(`This account was disabled on this site by ${row.disabledByName ?? 'an admin'} on ${row.disabledAt}. Are you sure you want to re-enable it?`)) return
  await patch(person, { site_id: row.siteId, status: 'active', override_site_disable: true }, `${person.name} can open this site again.`)
}

onMounted(() => {
  if (!capabilities.can('system.read')) void load()
})
</script>

<template>
  <div class="sb-page">
    <SettingsNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Users</h1>
      </template>
    </SettingsNav>
    <SettingsDemoNotice />
    <p v-if="capabilities.can('system.read')" class="max-w-2xl text-gray-600 dark:text-gray-400">
      Operators manage people for the whole install.
      <NuxtLink to="/global/people" class="text-blue-700 underline dark:text-blue-300">Open Global, People</NuxtLink>.
    </p>
    <template v-else>
      <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">People on sites you administer. You can invite, change a role at or below your own, and disable someone on this site. You cannot change your own role or touch an operator.</p>
      <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
      <FwbAlert v-else-if="saved" type="success" class="mb-4">{{ saved }}</FwbAlert>
      <div v-if="inviteLink" class="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-700 dark:bg-emerald-950" data-testid="invite-link">
        <code class="block break-all text-xs text-gray-900 dark:text-gray-100">{{ inviteLink }}</code>
        <FwbButton size="xs" color="light" class="mt-2" @click="inviteLink = ''">I have sent it</FwbButton>
      </div>

      <form class="mb-8 flex flex-wrap items-end gap-3" @submit.prevent="invite">
        <div class="w-40"><FwbInput v-model="inviteName" label="Name" /></div>
        <div class="w-56"><FwbInput v-model="inviteEmail" type="email" label="Email" /></div>
        <div class="w-40"><FwbSelect :model-value="inviteRole" label="Role" :options="roleOptions" @update:model-value="inviteRole = String($event) as Role" /></div>
        <FwbButton type="submit" :disabled="inviting">{{ inviting ? 'Sending…' : 'Send invite' }}</FwbButton>
      </form>

      <p v-if="loading" class="text-gray-500 dark:text-gray-400">Loading users…</p>
      <FwbTable v-else hoverable>
        <FwbTableHead>
          <FwbTableHeadCell>Name</FwbTableHeadCell>
          <FwbTableHeadCell>Email</FwbTableHeadCell>
          <FwbTableHeadCell>Role</FwbTableHeadCell>
          <FwbTableHeadCell>Last sign-in</FwbTableHeadCell>
          <FwbTableHeadCell><span class="sr-only">Actions</span></FwbTableHeadCell>
        </FwbTableHead>
        <FwbTableBody>
          <FwbTableRow v-for="person in people" :key="person.id">
            <FwbTableCell>
              {{ person.name }}
              <span v-if="membership(person)?.status === 'removed'" class="ml-2 text-xs text-gray-500">Disabled</span>
              <span v-if="person.isOperator" class="ml-2 rounded bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-800 dark:bg-purple-900 dark:text-purple-200" data-testid="operator-badge">Operator</span>
            </FwbTableCell>
            <FwbTableCell>{{ person.email }}</FwbTableCell>
            <FwbTableCell>
              <select
                class="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm dark:border-gray-600 dark:bg-gray-800"
                :aria-label="`Role for ${person.name}`"
                :value="membership(person)?.role ?? 'none'"
                :disabled="!person.affordances.changeRole"
                @change="changeRole(person, ($event.target as HTMLSelectElement).value)"
              >
                <option v-for="role in ROLES" :key="role" :value="role">{{ role[0]!.toUpperCase() + role.slice(1) }}</option>
              </select>
            </FwbTableCell>
            <FwbTableCell>{{ person.lastLoginAt ? timeAgo(person.lastLoginAt) : 'Never' }}</FwbTableCell>
            <FwbTableCell>
              <FwbButton v-if="person.affordances.resetTotp" color="light" size="sm" class="mr-2" @click="resetTotp(person)">Reset two-factor</FwbButton>
              <FwbButton color="light" size="sm" class="mr-2" data-testid="ai-access-open" @click="aiFor = aiFor?.id === person.id ? null : person">AI access</FwbButton>
              <FwbButton v-if="person.affordances.disable && membership(person)?.status === 'active'" color="light" size="sm" @click="disable(person)">Disable</FwbButton>
              <FwbButton v-else-if="membership(person)?.status === 'removed'" color="light" size="sm" @click="enable(person)">Enable</FwbButton>
            </FwbTableCell>
          </FwbTableRow>
        </FwbTableBody>
      </FwbTable>
      <section v-if="aiFor" class="mt-6 rounded-lg border border-gray-200 p-4 dark:border-gray-700">
        <h2 class="m-0 mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">AI access: {{ aiFor.name }}</h2>
        <AiAccess :key="aiFor.id" :user-id="aiFor.id" :user-name="aiFor.name" />
      </section>
    </template>
  </div>
</template>
