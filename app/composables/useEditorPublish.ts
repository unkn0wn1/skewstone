import { ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { FieldIssue } from '#shared/issues'
import type { WorkflowState } from '#shared/workflow'
import { noticeFromPublishReply, publishWatchTimeoutMs } from '#shared/publish-status'
import { usePublishWatch } from './usePublishWatch'

export interface EditorPublishEditor {
  pageId: string
  state: WorkflowState
  hasUnpublishedChanges: boolean
  conflict: unknown
  held: readonly unknown[]
  flushAll: () => Promise<boolean>
}

interface EditorPublishPage {
  workflowState: WorkflowState
  publishedVersionId: string | null
  draftVersionId: string | null
}

export function useEditorPublish(editor: () => EditorPublishEditor, onSubmitted: () => void, focusIssue: (issue: FieldIssue) => void) {
  const submitting = ref(false)
  const submitError = ref('')
  const submitIssues = ref<FieldIssue[]>([])
  /** Set when the publish was stopped by checks: the person may publish anyway with a reason (Settings › Checks and code). */
  const canPublishAnyway = ref(false)
  const overrideReason = ref('')
  const { notice: publishNotice, afterPublish } = usePublishWatch()

  async function submit(anyway = false) {
    if (anyway && overrideReason.value.trim().length < 5) {
      submitError.value = 'Say briefly why you are publishing anyway (at least 5 characters). It goes in the audit log.'
      return
    }
    submitError.value = ''
    submitIssues.value = []
    canPublishAnyway.value = false
    publishNotice.value = ''
    submitting.value = true
    try {
      if (!(await editor().flushAll())) {
        submitError.value = editor().conflict
          ? 'Sort out the conflict above before publishing, so the live site gets your latest changes.'
          : editor().held.length
            ? 'Fix the fields marked in red first. What you typed there is kept, but it is not saved until it is valid.'
            : 'Some changes are not saved yet, so they would not go live. Check your connection and try again.'
        return
      }
      const queued = await api(`/pages/${editor().pageId}/publish`, { method: 'POST', body: anyway ? { overrideReason: overrideReason.value.trim() } : {} })
      publishNotice.value = noticeFromPublishReply(queued)
      overrideReason.value = ''
      const result = await afterPublish(async () => {
        const data = await api<{ page: EditorPublishPage }>(`/pages/${editor().pageId}`)
        const hasUnpublishedChanges = Boolean(data.page.publishedVersionId && data.page.draftVersionId !== data.page.publishedVersionId)
        editor().state = data.page.workflowState
        editor().hasUnpublishedChanges = hasUnpublishedChanges
        return { workflowState: data.page.workflowState, hasUnpublishedChanges }
      }, { timeoutMs: publishWatchTimeoutMs(queued) })
      if (!result.timedOut && result.workflowState !== 'approved') {
        publishNotice.value = result.workflowState === 'published' ? 'Live' : ''
        onSubmitted()
      }
    } catch (error) {
      if (error instanceof ApiError) {
        submitError.value = error.message
        const fields = error.details.fields
        submitIssues.value = Array.isArray(fields) ? (fields as FieldIssue[]) : []
        canPublishAnyway.value = error.code === 'validation_failed' && submitIssues.value.length > 0
        const first = submitIssues.value[0]
        if (first) focusIssue(first)
      } else {
        submitError.value = 'Could not publish this page.'
      }
    } finally {
      submitting.value = false
    }
  }

  return { submitting, submitError, submitIssues, canPublishAnyway, overrideReason, publishNotice, submit }
}
