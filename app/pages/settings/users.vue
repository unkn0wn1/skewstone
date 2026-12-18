<script setup lang="ts">
import { timeAgo } from '../../utils/format'
import { ROLES, type Role } from '#shared/roles'
import type { UserItem } from '../../composables/useUsersAdmin'
import SettingsNav from '../../components/settings/SettingsNav.vue'
import AiAccess from '../../components/users/AiAccess.vue'

definePageMeta({ layout: 'builder' })

const capabilities = useCapabilities()
const {
  loading, error, saved, items, inviting, inviteName, inviteEmail, inviteRole, inviteLink,
  load, invite, changeRole, saveOperator, setStatus: applyStatus, resetTotp: clearTotp,
} = useUsersAdmin()
const roleOptions = ROLES.map((role) => ({ name: role[0]!.toUpperCase() + role.slice(1), value: role }))

/** The operator whose flag is being cleared and who has no site role: a level must be chosen before saving. */
const clearingNoRole = ref<UserItem | null>(null)
const chosenRole = ref('')

/** Turn the operator flag on or off. The browser sends only the flag: core decides whether the person is left with a valid role, and its message is shown if not. */
async function setOperator(item: UserItem, on: boolean) {
  if (!on && item.role === 'none') {
    clearingNoRole.value = item
    chosenRole.value = ''
    return
  }
  await saveOperator(item, on)
}

async function saveClearingWithRole() {
  const item = clearingNoRole.value
  if (!item || !chosenRole.value) return
  await saveOperator(item, false, chosenRole.value)
  clearingNoRole.value = null
}

async function setStatus(item: UserItem, status: 'active' | 'deactivated') {
  if (status === 'deactivated' && !confirm(`Deactivate ${item.name}? They will be signed out and won't be able to sign in.`)) return
  await applyStatus(item, status)
}

async function resetTotp(item: UserItem) {
  if (!confirm(`Turn off two-factor sign-in for ${item.name}? They will sign in with their password only until they turn it on again.`)) return
  await clearTotp(item)
}

onMounted(load)
const aiFor = ref<UserItem | null>(null)
</script>

<template>
  <div class="sb-page">
    <SettingsNav>
      <template #title>
        <h1 class="m-0 text-2xl font-semibold text-gray-900 dark:text-gray-100">Users</h1>
      </template>
    </SettingsNav>
    <SettingsDemoNotice />
    <p class="mb-6 max-w-2xl text-gray-600 dark:text-gray-400">Publishers create, edit, publish and delete pages, and they can change menu items, banner text and footer words. Designers can also change the header, the look of site parts, section CSS, page types, brand and plugin settings. Admins can also change settings, users and plugins. Operators can do everything.</p>
    <FwbAlert v-if="error" type="danger" class="mb-4">{{ error }}</FwbAlert>
    <FwbAlert v-else-if="saved" type="success" class="mb-4">{{ saved }}</FwbAlert>
    <div v-if="inviteLink" class="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-700 dark:bg-emerald-950" data-testid="invite-link">
      <code class="block break-all text-xs text-gray-900 dark:text-gray-100">{{ inviteLink }}</code>
      <FwbButton size="xs" color="light" class="mt-2" @click="inviteLink = ''">I have sent it</FwbButton>
    </div>

    <form class="mb-8 flex flex-wrap items-end gap-3" @submit.prevent="invite">
      <div class="w-40">
        <FwbInput v-model="inviteName" label="Name" />
      </div>
      <div class="w-56">
        <FwbInput v-model="inviteEmail" type="email" label="Email" />
      </div>
      <div class="w-40">
        <FwbSelect :model-value="inviteRole" label="Role" :options="roleOptions" @update:model-value="inviteRole = String($event) as Role" />
      </div>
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
        <FwbTableRow v-for="item in items" :key="item.id">
          <FwbTableCell>
            {{ item.name }}
            <span v-if="item.status === 'deactivated'" class="ml-2 text-xs text-gray-500 dark:text-gray-400">Deactivated</span>
            <span v-if="item.isOperator" class="ml-2 rounded bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-800 dark:bg-purple-900 dark:text-purple-200" data-testid="operator-badge">Operator</span>
          </FwbTableCell>
          <FwbTableCell>{{ item.email }}</FwbTableCell>
          <FwbTableCell>
            <select
              class="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-sm"
              :aria-label="`Role for ${item.name}`"
              :value="item.role"
              :disabled="!item.affordances.changeRole"
              @change="changeRole(item, ($event.target as HTMLSelectElement).value)"
            >
              <option v-if="item.role === 'none'" value="none">No site role (operator)</option>
              <option v-for="role in ROLES" :key="role" :value="role">{{ role[0]!.toUpperCase() + role.slice(1) }}</option>
            </select>
            <p v-if="item.isOperator" class="m-0 mt-1 max-w-xs text-xs text-gray-500 dark:text-gray-400" data-testid="operator-role-note">Ignored. Operators have full access on every site. Clear the operator setting to give a site role.</p>
            <label v-if="capabilities.can('operator.manage')" class="mt-1 flex items-center gap-1 text-xs text-gray-700 dark:text-gray-300">
              <input type="checkbox" :checked="item.isOperator" :aria-label="`Operator: ${item.name}`" @change="setOperator(item, ($event.target as HTMLInputElement).checked)">
              Operator
            </label>
            <div v-if="clearingNoRole?.id === item.id" class="mt-1 flex flex-wrap items-center gap-1 text-xs" data-testid="clear-operator-role-choice">
              <span>{{ item.name }} has no site role. Choose one:</span>
              <select v-model="chosenRole" class="rounded-md border border-gray-300 px-1 py-0.5" :aria-label="'New role for ' + item.name" data-testid="clear-operator-role-select">
                <option value="">Choose a role</option>
                <option v-for="role in ROLES" :key="role" :value="role">{{ role[0]!.toUpperCase() + role.slice(1) }}</option>
              </select>
              <FwbButton size="xs" :disabled="!chosenRole" data-testid="clear-operator-role-save" @click="saveClearingWithRole()">Save</FwbButton>
              <FwbButton size="xs" color="light" @click="clearingNoRole = null; load()">Cancel</FwbButton>
            </div>
          </FwbTableCell>
          <FwbTableCell>{{ item.lastLoginAt ? timeAgo(item.lastLoginAt) : 'Never' }}</FwbTableCell>
          <FwbTableCell>
            <FwbButton v-if="item.affordances.resetTotp" color="light" size="sm" class="mr-2" @click="resetTotp(item)">Reset two-factor</FwbButton>
            <FwbButton color="light" size="sm" class="mr-2" data-testid="ai-access-open" @click="aiFor = aiFor?.id === item.id ? null : item">AI access</FwbButton>
            <FwbButton
              v-if="item.affordances.deactivate"
              color="light"
              size="sm"
              @click="setStatus(item, 'deactivated')"
            >
              Deactivate
            </FwbButton>
            <FwbButton v-else-if="item.status === 'deactivated'" color="light" size="sm" @click="setStatus(item, 'active')">Reactivate</FwbButton>
          </FwbTableCell>
        </FwbTableRow>
      </FwbTableBody>
    </FwbTable>
    <section v-if="aiFor" class="mt-6 rounded-lg border border-gray-200 p-4 dark:border-gray-700">
      <h2 class="m-0 mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">AI access: {{ aiFor.name }}</h2>
      <AiAccess :key="aiFor.id" :user-id="aiFor.id" :user-name="aiFor.name" />
    </section>
  </div>
</template>
