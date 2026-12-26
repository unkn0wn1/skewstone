import { effectScope } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

const apiMock = vi.fn()

vi.mock('../app/utils/api', () => ({
  api: (...args: unknown[]) => apiMock(...args),
  ApiError: class ApiError extends Error {
    status: number
    code: string
    details: Record<string, unknown>
    constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
      super(message)
      this.status = status
      this.code = code
      this.details = details
    }
  },
}))

import { ApiError } from '../app/utils/api'
import { usePublisherWorkspace } from '../app/composables/usePublisherWorkspace'

function pageSummary(id: string, title: string, path: string) {
  return {
    id,
    title,
    path,
    template: 'standard',
    state: 'draft' as const,
    hasUnpublishedChanges: false,
    updatedAt: '2026-12-25T00:00:00Z',
  }
}

function pagePayload(id: string, title: string, path: string) {
  return {
    revision: 3,
    doc: { schemaVersion: 1, title, seo: {}, blocks: [] },
    template: { key: 'standard' },
    page: {
      id,
      title,
      path,
      slug: path === '/' ? '' : path.slice(1),
      parentId: null,
      workflowState: 'draft' as const,
      draftVersionId: 'ver_3',
      publishedVersionId: 'ver_1',
    },
  }
}

describe('usePublisherWorkspace undo safety and deep-link handling', () => {
  afterEach(() => {
    apiMock.mockReset()
  })

  it('keeps canUndo false on initial load even when prior versions exist and never queries /versions', async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === '/pages?pageSize=100') return Promise.resolve({ items: [pageSummary('pg_home', 'Home', '/')] })
      if (path === '/pages/pg_home') return Promise.resolve(pagePayload('pg_home', 'Home', '/'))
      throw new Error(`Unexpected API call: ${path}`)
    })

    const scope = effectScope()
    const ws = scope.run(() => usePublisherWorkspace({ canEdit: () => true }))!
    await ws.loadPages()

    expect(ws.activePageId.value).toBe('pg_home')
    expect(ws.canUndo.value).toBe(false)
    expect(apiMock.mock.calls.some(([p]) => String(p).includes('/versions'))).toBe(false)
    scope.stop()
  })

  it('enables canUndo on recordAiTurn, undoes opIds in reverse order, and pops the turn on full success', async () => {
    const undoOrder: string[] = []
    apiMock.mockImplementation((path: string, opts?: { body?: { op_id?: string } }) => {
      if (path === '/pages?pageSize=100') return Promise.resolve({ items: [pageSummary('pg_1', 'About', '/about')] })
      if (path === '/pages/pg_1') return Promise.resolve(pagePayload('pg_1', 'About', '/about'))
      if (path === '/gui/pages/undo') {
        undoOrder.push(String(opts?.body?.op_id))
        return Promise.resolve({ revision: 4 })
      }
      return Promise.resolve({})
    })

    const scope = effectScope()
    const ws = scope.run(() => usePublisherWorkspace({ canEdit: () => true }))!
    await ws.loadPages()

    ws.recordAiTurn('Polish hero', ['op_1', 'op_2', 'op_3'])
    expect(ws.canUndo.value).toBe(true)

    await ws.undoLastChange()

    expect(undoOrder).toEqual(['op_3', 'op_2', 'op_1'])
    expect(ws.turnUndoStack.value).toEqual([])
    expect(ws.canUndo.value).toBe(false)
    expect(ws.undoError.value).toBe('')
    scope.stop()
  })

  it('preserves remaining un-undone opIds and reloads the page on partial 409 undo failure', async () => {
    let pageLoads = 0
    apiMock.mockImplementation((path: string, opts?: { body?: { op_id?: string } }) => {
      if (path === '/pages?pageSize=100') return Promise.resolve({ items: [pageSummary('pg_1', 'About', '/about')] })
      if (path === '/pages/pg_1') {
        pageLoads += 1
        return Promise.resolve(pagePayload('pg_1', 'About', '/about'))
      }
      if (path === '/gui/pages/undo') {
        if (opts?.body?.op_id === 'op_2') {
          return Promise.reject(new ApiError(409, 'conflict', 'Cannot undo op_2 due to a newer edit.'))
        }
        return Promise.resolve({ revision: 4 })
      }
      return Promise.resolve({})
    })

    const scope = effectScope()
    const ws = scope.run(() => usePublisherWorkspace({ canEdit: () => true }))!
    await ws.loadPages()
    expect(pageLoads).toBe(1)

    ws.recordAiTurn('Two edits', ['op_1', 'op_2', 'op_3'])
    await ws.undoLastChange()

    // op_3 succeeded and was sliced off; op_1 and op_2 remain on top of the stack.
    expect(ws.turnUndoStack.value).toEqual([{ label: 'Two edits', opIds: ['op_1', 'op_2'] }])
    expect(ws.canUndo.value).toBe(true)
    expect(ws.undoError.value).toBe('Cannot undo op_2 due to a newer edit.')
    expect(pageLoads).toBe(2)
    scope.stop()
  })

  it('honors a deep-linked ?page=<id> outside the first 100 pages and falls back on 404', async () => {
    apiMock.mockImplementation((path: string) => {
      if (path === '/pages?pageSize=100') return Promise.resolve({ items: [pageSummary('pg_home', 'Home', '/')] })
      if (path === '/pages/pg_150') return Promise.resolve(pagePayload('pg_150', 'Deep Page', '/deep'))
      if (path === '/pages/pg_missing') return Promise.reject(new ApiError(404, 'not_found', 'That page was not found.'))
      if (path === '/pages/pg_home') return Promise.resolve(pagePayload('pg_home', 'Home', '/'))
      return Promise.resolve({})
    })

    const scope = effectScope()
    const ws = scope.run(() => usePublisherWorkspace({ canEdit: () => true }))!

    await ws.loadPages('pg_150')
    expect(ws.activePageId.value).toBe('pg_150')
    expect(ws.pages.value.some((p) => p.id === 'pg_150')).toBe(true)

    await ws.loadPages('pg_missing')
    expect(ws.activePageId.value).toBe('pg_home')
    expect(ws.workspaceError.value).toBe('')
    scope.stop()
  })
})
