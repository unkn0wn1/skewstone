<script setup lang="ts">
const { homePath } = useSession()
await navigateTo(homePath(), { replace: true })
</script>

<template>
  <div />
</template>
