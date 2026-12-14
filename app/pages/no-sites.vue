<script setup lang="ts">
// Shown to someone who signed in but has not been added to any site yet.
definePageMeta({ layout: 'default' })

const { user, noSitesMessage, logout } = useSession()
</script>

<template>
  <main class="mx-auto max-w-md px-4 py-16">
    <h1 class="text-2xl font-semibold">No sites yet</h1>
    <p class="mt-4" data-testid="no-sites-message">{{ noSitesMessage }}</p>
    <p v-if="user" class="mt-2 text-sm text-gray-600">Signed in as {{ user.email }}.</p>
    <button class="mt-6 rounded bg-gray-200 px-4 py-2 dark:bg-gray-700" data-testid="no-sites-sign-out" @click="logout()">Sign out</button>
  </main>
</template>
