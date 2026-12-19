<script setup lang="ts">
definePageMeta({ layout: 'builder' })

const route = useRoute()
const capabilities = useCapabilities()
// Preview links (G12): whoever can edit the page. The API checks again.
const canShare = computed(() => capabilities.can('preview.share'))
const { editor, error, catalogWarning, loading, affordances, sampleContent, load } = usePageEditorPage(() => String(route.params.id))
// Publishing sets the editor to approved before the next read. Hide the controls until that read.
const actions = computed(() => {
  const current = affordances.value
  if (!current) return null
  if (editor.value?.state !== 'approved') return current
  return { takeOffline: false, delete: false, deleteHint: null, schedulePublish: false, scheduleUnpublish: false, cancelPublishSchedule: false, cancelUnpublishSchedule: false }
})

watch(() => route.params.id, () => { void load() }, { immediate: true })

onBeforeUnmount(() => {
  editor.value?.dispose()
})
</script>

<template>
  <div>
    <p v-if="loading && !editor" class="p-8 text-gray-500 dark:text-gray-400">Opening the page…</p>
    <FwbAlert v-else-if="error && !editor" type="danger" class="m-6">{{ error }}</FwbAlert>
    <template v-else-if="editor">
      <FwbAlert v-if="error" type="danger" class="m-6">{{ error }}</FwbAlert>
      <FwbAlert v-if="catalogWarning" type="danger" class="m-6">{{ catalogWarning }}</FwbAlert>
      <EditorWorkspace :editor="editor" :sample-content="sampleContent" @submitted="load({ quiet: true })">
        <template #actions>
          <PreviewShareLinks v-if="actions && canShare" subject-type="page" :subject-id="editor.pageId" :title="editor.title" />
          <EditorPageActions v-if="actions" :page-id="editor.pageId" :title="editor.title" :affordances="actions" @changed="load()" />
          <EditorPageSchedule v-if="actions" :page-id="editor.pageId" :affordances="actions" :revision="editor.revision" @changed="load()" />
        </template>
      </EditorWorkspace>
    </template>
  </div>
</template>
