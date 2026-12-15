<script setup lang="ts">
import { can } from '#shared/roles'

definePageMeta({ layout: 'builder' })

const route = useRoute()
const { user } = useSession()
// Preview links (G12): whoever can edit the page. The API checks again.
const canShare = computed(() => !!user.value && can({ role: user.value.role, isOperator: user.value.isOperator ?? false }, 'preview.share'))
const { editor, error, catalogWarning, loading, facts, sampleContent, load } = usePageEditorPage(() => String(route.params.id))

watch(() => route.params.id, () => { void load() }, { immediate: true })
// The publish watch updates the editor's state before the quiet reload. Hide Take offline while that state is Publishing.
watch(
  () => editor.value?.state,
  (state) => {
    if (!state || !facts.value || facts.value.workflowState === state) return
    facts.value = { ...facts.value, workflowState: state }
  },
)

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
          <PreviewShareLinks v-if="facts && canShare" subject-type="page" :subject-id="editor.pageId" :title="editor.title" />
          <EditorPageActions v-if="facts" :page-id="editor.pageId" :title="editor.title" :page="facts" @changed="load()" />
        </template>
      </EditorWorkspace>
    </template>
  </div>
</template>
