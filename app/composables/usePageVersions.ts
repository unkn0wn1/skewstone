import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { PageEditor } from '../utils/page-editor'

export interface PageVersionsItem {
  id: string
  number: number
  kind: string
  summary: string | null
  sealed: boolean
  createdAt: string
  isLive: boolean
  isDraft: boolean
}

export function usePageVersions(editor: () => PageEditor) {
  const versions = ref<PageVersionsItem[]>([])
  const versionError = ref('')
  const versionName = ref('')
  const savingVersion = ref(false)

  async function loadVersions() {
    versionError.value = ''
    try {
      const data = await api<{ items: PageVersionsItem[] }>(`/pages/${editor().pageId}/versions`)
      versions.value = data.items
    } catch (err) {
      versionError.value = err instanceof ApiError ? err.message : 'Could not load history.'
    }
  }

  async function saveVersion() {
    const summary = versionName.value.trim()
    if (!summary) return
    savingVersion.value = true
    try {
      await editor().flush()
      await api(`/pages/${editor().pageId}/checkpoint`, { method: 'POST', body: { summary } })
      versionName.value = ''
      await loadVersions()
    } catch (err) {
      versionError.value = err instanceof ApiError ? err.message : 'Could not save that version.'
    } finally {
      savingVersion.value = false
    }
  }

  async function restore(id: string) {
    try {
      await editor().flush()
      const data = await api<{ revision: number; doc: PageEditor['doc'] }>(`/pages/${editor().pageId}/versions/${id}/restore`, { method: 'POST', body: {} })
      editor().doc = data.doc
      editor().revision = data.revision
      editor().title = data.doc.title
      await loadVersions()
    } catch (err) {
      versionError.value = err instanceof ApiError ? err.message : 'Could not restore that version.'
    }
  }

  return { versions, versionError, versionName, savingVersion, loadVersions, saveVersion, restore }
}
