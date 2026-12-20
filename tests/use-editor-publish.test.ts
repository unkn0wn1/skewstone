import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, type EffectScope } from 'vue'
import { ApiError, api } from '../app/utils/api'
import { useEditorPublish, type EditorPublishEditor } from '../app/composables/useEditorPublish'
import type { FieldIssue } from '../shared/issues'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)
const scopes: EffectScope[] = []

const heading: FieldIssue = { path: 'blocks.0.props.heading', message: 'Use a real heading.' }
const body: FieldIssue = { path: 'blocks.1.props.body', message: 'Replace the placeholder.' }

function editorOf(over: Partial<EditorPublishEditor> = {}): EditorPublishEditor {
  return {
    pageId: 'page_1',
    state: 'draft',
    hasUnpublishedChanges: true,
    conflict: null,
    held: [],
    flushAll: vi.fn(async () => true),
    ...over,
  }
}

function screenOf(editor: EditorPublishEditor = editorOf(), onSubmitted = vi.fn(), focusIssue = vi.fn()) {
  const scope = effectScope()
  scopes.push(scope)
  const screen = scope.run(() => useEditorPublish(() => editor, onSubmitted, focusIssue))!
  return { screen, editor, onSubmitted, focusIssue }
}

function page(over: { workflowState?: EditorPublishEditor['state']; publishedVersionId?: string | null; draftVersionId?: string | null } = {}) {
  return {
    page: {
      workflowState: over.workflowState ?? 'published',
      publishedVersionId: over.publishedVersionId === undefined ? 'ver_p' : over.publishedVersionId,
      draftVersionId: over.draftVersionId === undefined ? 'ver_p' : over.draftVersionId,
    },
  }
}

afterEach(() => {
  while (scopes.length) scopes.pop()?.stop()
  apiMock.mockReset()
})

describe('useEditorPublish', () => {
  it('starts idle', () => {
    const { screen } = screenOf()
    expect(screen.submitting.value).toBe(false)
    expect(screen.submitError.value).toBe('')
    expect(screen.submitIssues.value).toEqual([])
    expect(screen.canPublishAnyway.value).toBe(false)
    expect(screen.overrideReason.value).toBe('')
    expect(screen.publishNotice.value).toBe('')
  })

  it('asks for a longer reason before publishing anyway, and does not save or post', async () => {
    const flushAll = vi.fn(async () => true)
    const { screen, onSubmitted, focusIssue } = screenOf(editorOf({ flushAll }))
    screen.canPublishAnyway.value = true
    screen.submitIssues.value = [heading]
    screen.overrideReason.value = '  no  '
    screen.publishNotice.value = 'Still publishing. Refresh the page to see whether it went live.'
    screen.submitError.value = 'Earlier problem.'

    await screen.submit(true)

    expect(flushAll).not.toHaveBeenCalled()
    expect(apiMock).not.toHaveBeenCalled()
    expect(onSubmitted).not.toHaveBeenCalled()
    expect(focusIssue).not.toHaveBeenCalled()
    expect(screen.submitError.value).toBe('Say briefly why you are publishing anyway (at least 5 characters). It goes in the audit log.')
    expect(screen.submitting.value).toBe(false)
    expect(screen.canPublishAnyway.value).toBe(true)
    expect(screen.submitIssues.value).toEqual([heading])
    expect(screen.overrideReason.value).toBe('  no  ')
    expect(screen.publishNotice.value).toBe('Still publishing. Refresh the page to see whether it went live.')
  })

  it('does not publish when the latest changes are not saved', async () => {
    const editor = editorOf()
    const { screen, onSubmitted } = screenOf(editor)
    editor.flushAll = async () => {
      expect(screen.submitting.value).toBe(true)
      return false
    }

    await screen.submit()
    expect(apiMock).not.toHaveBeenCalled()
    expect(onSubmitted).not.toHaveBeenCalled()
    expect(screen.submitError.value).toBe('Some changes are not saved yet, so they would not go live. Check your connection and try again.')
    expect(screen.submitting.value).toBe(false)

    editor.held = [{}]
    await screen.submit()
    expect(screen.submitError.value).toBe('Fix the fields marked in red first. What you typed there is kept, but it is not saved until it is valid.')

    editor.conflict = { message: 'Changed elsewhere.' }
    await screen.submit()
    expect(screen.submitError.value).toBe('Sort out the conflict above before publishing, so the live site gets your latest changes.')
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.submitting.value).toBe(false)
  })

  it('posts an empty body, re-reads the page, and reports it when publishing has settled', async () => {
    const editor = editorOf({ state: 'approved', hasUnpublishedChanges: false })
    const { screen, onSubmitted, focusIssue } = screenOf(editor)
    screen.submitError.value = 'Earlier problem.'
    screen.submitIssues.value = [heading]
    screen.canPublishAnyway.value = true
    screen.overrideReason.value = 'not sent'
    screen.publishNotice.value = 'old notice'
    apiMock
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce(page({ publishedVersionId: 'ver_p', draftVersionId: 'ver_d' }))
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce(page({ workflowState: 'draft', publishedVersionId: null, draftVersionId: 'ver_d' }))
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce(page())

    await screen.submit()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/pages/page_1/publish', { method: 'POST', body: {} })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/pages/page_1')
    expect(editor.state).toBe('published')
    expect(editor.hasUnpublishedChanges).toBe(true)
    expect(onSubmitted).toHaveBeenCalledTimes(1)
    expect(focusIssue).not.toHaveBeenCalled()
    expect(screen.overrideReason.value).toBe('')
    expect(screen.submitError.value).toBe('')
    expect(screen.submitIssues.value).toEqual([])
    expect(screen.canPublishAnyway.value).toBe(false)
    expect(screen.publishNotice.value).toBe('Live')
    expect(screen.submitting.value).toBe(false)

    await screen.submit()
    expect(editor.state).toBe('draft')
    expect(editor.hasUnpublishedChanges).toBe(false)
    expect(onSubmitted).toHaveBeenCalledTimes(2)

    await screen.submit()
    expect(editor.state).toBe('published')
    expect(editor.hasUnpublishedChanges).toBe(false)
    expect(onSubmitted).toHaveBeenCalledTimes(3)
    expect(apiMock).toHaveBeenCalledTimes(6)
  })

  it('posts the trimmed reason when publishing anyway', async () => {
    const editor = editorOf()
    const { screen, onSubmitted } = screenOf(editor)
    screen.overrideReason.value = '  heading order is intentional  '
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(page())

    await screen.submit(true)

    expect(apiMock).toHaveBeenNthCalledWith(1, '/pages/page_1/publish', { method: 'POST', body: { overrideReason: 'heading order is intentional' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/pages/page_1')
    expect(screen.overrideReason.value).toBe('')
    expect(onSubmitted).toHaveBeenCalledTimes(1)
    expect(screen.submitting.value).toBe(false)
    expect(screen.submitError.value).toBe('')
  })

  it('reads the page again while the job is still publishing, then updates the editor', async () => {
    const editor = editorOf({ state: 'draft', hasUnpublishedChanges: false })
    const { screen, onSubmitted } = screenOf(editor)
    apiMock
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce(page({ workflowState: 'approved', publishedVersionId: 'ver_p', draftVersionId: 'ver_d' }))
      .mockResolvedValueOnce(page({ workflowState: 'published', publishedVersionId: 'ver_p', draftVersionId: 'ver_d' }))

    await screen.submit()

    expect(apiMock).toHaveBeenCalledTimes(3)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/pages/page_1/publish', { method: 'POST', body: {} })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/pages/page_1')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/pages/page_1')
    expect(editor.state).toBe('published')
    expect(editor.hasUnpublishedChanges).toBe(true)
    expect(onSubmitted).toHaveBeenCalledTimes(1)
    expect(screen.publishNotice.value).toBe('Live')
    expect(screen.submitting.value).toBe(false)
  })

  it('reads the page id when it publishes', async () => {
    const editor = editorOf()
    const { screen } = screenOf(editor)
    editor.pageId = 'page_9'
    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce(page({ publishedVersionId: null, draftVersionId: null }))

    await screen.submit()

    expect(apiMock).toHaveBeenNthCalledWith(1, '/pages/page_9/publish', { method: 'POST', body: {} })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/pages/page_9')
    expect(editor.hasUnpublishedChanges).toBe(false)
  })

  it('stays on Publishing until the publish request finishes, and clears an earlier error', async () => {
    let resolvePost: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePost = resolve }))
    const { screen } = screenOf()
    screen.submitError.value = 'Earlier problem.'
    screen.submitIssues.value = [heading]
    screen.canPublishAnyway.value = true

    const pending = screen.submit()
    await vi.waitFor(() => expect(apiMock).toHaveBeenCalledTimes(1))
    expect(screen.submitting.value).toBe(true)
    expect(screen.submitError.value).toBe('')
    expect(screen.submitIssues.value).toEqual([])
    expect(screen.canPublishAnyway.value).toBe(false)
    expect(apiMock).toHaveBeenCalledWith('/pages/page_1/publish', { method: 'POST', body: {} })

    apiMock.mockResolvedValueOnce(page())
    resolvePost({})
    await pending
    expect(screen.submitting.value).toBe(false)
    expect(apiMock).toHaveBeenNthCalledWith(2, '/pages/page_1')
  })

  it('shows the server message and the field issues when checks stop the publish', async () => {
    const { screen, onSubmitted, focusIssue } = screenOf()
    const issues = [heading, body]
    apiMock.mockRejectedValueOnce(new ApiError(422, 'validation_failed', 'Heading order is wrong.', { fields: issues }))

    await screen.submit()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/pages/page_1/publish', { method: 'POST', body: {} })
    expect(screen.submitError.value).toBe('Heading order is wrong.')
    expect(screen.submitIssues.value).toEqual(issues)
    expect(screen.canPublishAnyway.value).toBe(true)
    expect(focusIssue).toHaveBeenCalledTimes(1)
    expect(focusIssue).toHaveBeenCalledWith(heading)
    expect(onSubmitted).not.toHaveBeenCalled()
    expect(screen.submitting.value).toBe(false)

    apiMock.mockRejectedValueOnce(new ApiError(409, 'invalid_state', 'A publish is already running.', { fields: issues }))
    await screen.submit()
    expect(screen.submitError.value).toBe('A publish is already running.')
    expect(screen.submitIssues.value).toEqual(issues)
    expect(screen.canPublishAnyway.value).toBe(false)
    expect(focusIssue).toHaveBeenCalledTimes(2)

    apiMock.mockRejectedValueOnce(new ApiError(422, 'validation_failed', 'Nothing to show.', {}))
    await screen.submit()
    expect(screen.submitError.value).toBe('Nothing to show.')
    expect(screen.submitIssues.value).toEqual([])
    expect(screen.canPublishAnyway.value).toBe(false)
    expect(focusIssue).toHaveBeenCalledTimes(2)

    apiMock.mockRejectedValueOnce(new ApiError(422, 'validation_failed', 'Bad fields.', { fields: 'nope' }))
    await screen.submit()
    expect(screen.submitError.value).toBe('Bad fields.')
    expect(screen.submitIssues.value).toEqual([])
    expect(screen.canPublishAnyway.value).toBe(false)
    expect(focusIssue).toHaveBeenCalledTimes(2)
  })

  it('shows a plain line when the publish fails for any other reason', async () => {
    const { screen, onSubmitted, focusIssue } = screenOf()
    screen.submitIssues.value = [heading]
    screen.canPublishAnyway.value = true
    screen.overrideReason.value = 'kept'
    apiMock.mockRejectedValueOnce(new Error('offline'))

    await screen.submit()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(screen.submitError.value).toBe('Could not publish this page.')
    expect(screen.submitIssues.value).toEqual([])
    expect(screen.canPublishAnyway.value).toBe(false)
    expect(screen.overrideReason.value).toBe('kept')
    expect(screen.submitting.value).toBe(false)
    expect(onSubmitted).not.toHaveBeenCalled()
    expect(focusIssue).not.toHaveBeenCalled()
  })
})
