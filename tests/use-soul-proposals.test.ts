import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { ApiError, api } from '../app/utils/api'
import { useSoulProposals, type SoulProposalsProposal } from '../app/composables/useSoulProposals'
import type { SoulView } from '../app/composables/useAiPersonality'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

const view: SoulView = {
  text: 'Be brief.',
  defaultText: 'Write in plain English, with British spelling.',
  strippedLength: 9,
  limit: 39000,
  rawLimit: 200000,
  isDefault: false,
}

function proposal(over: Partial<SoulProposalsProposal> = {}): SoulProposalsProposal {
  return {
    id: 'slp_1',
    agentLabel: 'Claude at 3am',
    reason: 'Shorter sentences.',
    text: 'Be brief.',
    strippedLength: 9,
    limit: 39000,
    stale: false,
    status: 'pending',
    createdAt: '2026-11-01T12:00:00.000Z',
    ...over,
  }
}

function list(proposals: SoulProposalsProposal[], currentHash: string | null = 'hash_1', currentText = 'Current personality.') {
  return { proposals, currentHash, currentText }
}

function screenOf(draft = 'Current personality.', saved = 'Current personality.') {
  const draftText = ref(draft)
  const savedText = ref(saved)
  const onApplied = vi.fn()
  const screen = useSoulProposals(() => draftText.value, () => savedText.value, onApplied)
  return { draftText, savedText, onApplied, screen }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useSoulProposals', () => {
  it('starts empty and follows whether the draft differs from the saved text', () => {
    const { screen, draftText, savedText } = screenOf()
    expect(screen.proposals.value).toEqual([])
    expect(screen.pending.value).toEqual([])
    expect(screen.currentHash.value).toBeNull()
    expect(screen.currentText.value).toBe('')
    expect(screen.loadError.value).toBe('')
    expect(screen.actionError.value).toBe('')
    expect(screen.notes.value).toEqual({})
    expect([...screen.confirmed.value]).toEqual([])
    expect(screen.busy.value).toBe('')
    expect(screen.busyAction.value).toBe('')
    expect(screen.dirty.value).toBe(false)

    draftText.value = 'Unsaved edit.'
    expect(screen.dirty.value).toBe(true)
    savedText.value = 'Unsaved edit.'
    expect(screen.dirty.value).toBe(false)
  })

  it('loads proposals, keeps a note already written, and drops confirmations for proposals that left', async () => {
    const { screen } = screenOf()
    const live = proposal()
    const emptyText = proposal({ id: 'slp_empty', text: '' })
    const noText = proposal({ id: 'slp_none', text: undefined })
    const decided = proposal({ id: 'slp_done', status: 'approved', text: 'Old.' })
    screen.notes.value = { slp_1: 'Keep this note.' }
    screen.confirmed.value = new Set(['slp_1', 'slp_gone'])
    screen.loadError.value = 'old'
    screen.actionError.value = 'old'
    apiMock.mockResolvedValueOnce(list([live, emptyText, noText, decided], null, 'Stored personality.'))

    await screen.load()

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/soul/proposals')
    expect(screen.proposals.value).toEqual([live, emptyText, noText, decided])
    expect(screen.pending.value).toEqual([live, emptyText])
    expect(screen.currentHash.value).toBeNull()
    expect(screen.currentText.value).toBe('Stored personality.')
    expect(screen.notes.value).toEqual({ slp_1: 'Keep this note.', slp_empty: '', slp_none: '', slp_done: '' })
    expect([...screen.confirmed.value]).toEqual(['slp_1'])
    expect(screen.loadError.value).toBe('')
    expect(screen.actionError.value).toBe('')
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    const { screen } = screenOf()
    const live = proposal()
    screen.proposals.value = [live]
    screen.currentHash.value = 'hash_1'
    screen.currentText.value = 'Keep this text.'
    screen.notes.value = { slp_1: 'Keep.' }
    screen.actionError.value = 'Keep this too.'
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))

    await screen.load()

    expect(screen.loadError.value).toBe('Sign in again.')
    expect(screen.actionError.value).toBe('')
    expect(screen.proposals.value).toEqual([live])
    expect(screen.currentHash.value).toBe('hash_1')
    expect(screen.currentText.value).toBe('Keep this text.')
    expect(screen.notes.value).toEqual({ slp_1: 'Keep.' })

    screen.actionError.value = 'Still here.'
    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.loadError.value).toBe('Could not load personality proposals.')
    expect(screen.actionError.value).toBe('')
    expect(screen.proposals.value).toEqual([live])
    expect(screen.currentText.value).toBe('Keep this text.')
  })

  it('waits for a second click when the draft is dirty, including a stale proposal', async () => {
    const { screen, onApplied } = screenOf('Unsaved edit.', 'Saved text.')
    const stale = proposal({ stale: true })
    screen.currentHash.value = 'hash_1'
    screen.actionError.value = 'old'
    screen.confirmed.value = new Set(['slp_other'])

    await screen.approve(stale)

    expect(apiMock).not.toHaveBeenCalled()
    expect(onApplied).not.toHaveBeenCalled()
    expect([...screen.confirmed.value]).toEqual(['slp_other', 'slp_1'])
    expect(screen.actionError.value).toBe('old')
    expect(screen.busy.value).toBe('')
    expect(screen.busyAction.value).toBe('')

    apiMock.mockResolvedValueOnce(view)
    apiMock.mockResolvedValueOnce(list([], 'hash_1'))
    await screen.approve(stale)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/settings/soul/proposals/slp_1/approve', {
      method: 'POST',
      body: { overwrite: true, currentHash: 'hash_1' },
    })
    expect(onApplied).toHaveBeenCalledTimes(1)
    expect(onApplied).toHaveBeenCalledWith(view)
    expect([...screen.confirmed.value]).toEqual([])
    expect(screen.busy.value).toBe('')
    expect(screen.actionError.value).toBe('')
  })

  it('posts an empty body for a current proposal, applies the view, and reloads', async () => {
    const { screen, onApplied } = screenOf()
    const item = proposal()
    const order: string[] = []
    screen.currentHash.value = 'hash_1'
    screen.actionError.value = 'old'
    screen.confirmed.value = new Set([item.id, 'slp_other'])
    onApplied.mockImplementation((saved: SoulView) => {
      order.push('applied')
      expect(saved).toEqual(view)
      expect([...screen.confirmed.value]).toEqual([])
      expect(screen.busy.value).toBe(item.id)
      expect(screen.busyAction.value).toBe('approve')
    })
    apiMock.mockImplementation((path: string) => {
      order.push(path)
      if (path.endsWith('/approve')) return Promise.resolve(view)
      return Promise.resolve(list([item], 'hash_2', 'Be brief.'))
    })

    const pending = screen.approve(item)
    expect(screen.busy.value).toBe(item.id)
    expect(screen.busyAction.value).toBe('approve')
    expect(screen.actionError.value).toBe('')
    expect(order).toEqual(['/settings/soul/proposals/slp_1/approve'])
    await pending

    expect(order).toEqual(['/settings/soul/proposals/slp_1/approve', 'applied', '/settings/soul/proposals'])
    expect(apiMock).toHaveBeenNthCalledWith(1, '/settings/soul/proposals/slp_1/approve', { method: 'POST', body: {} })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/soul/proposals')
    expect(screen.currentHash.value).toBe('hash_2')
    expect(screen.currentText.value).toBe('Be brief.')
    expect(screen.proposals.value).toEqual([item])
    expect(screen.loadError.value).toBe('')
    expect(screen.actionError.value).toBe('')
    expect(screen.busy.value).toBe('')
    expect(screen.busyAction.value).toBe('')
    expect([...screen.confirmed.value]).toEqual([])
  })

  it('sends overwrite and a null hash when the stored personality has no hash', async () => {
    const { screen, onApplied } = screenOf()
    const stale = proposal({ stale: true })
    screen.currentHash.value = null
    apiMock.mockResolvedValueOnce(view)
    apiMock.mockResolvedValueOnce(list([], null))

    await screen.approve(stale)

    expect(apiMock).toHaveBeenNthCalledWith(1, '/settings/soul/proposals/slp_1/approve', {
      method: 'POST',
      body: { overwrite: true, currentHash: null },
    })
    expect(onApplied).toHaveBeenCalledWith(view)
    expect(screen.currentHash.value).toBeNull()
    expect(screen.busy.value).toBe('')
  })

  it('keeps the applied personality when the reload fails', async () => {
    const { screen, onApplied } = screenOf()
    const item = proposal()
    screen.proposals.value = [item]
    screen.currentText.value = 'Before.'
    screen.currentHash.value = 'hash_1'
    apiMock.mockResolvedValueOnce(view)
    apiMock.mockRejectedValueOnce(new Error('offline'))

    await screen.approve(item)

    expect(onApplied).toHaveBeenCalledWith(view)
    expect(screen.loadError.value).toBe('Could not load personality proposals.')
    expect(screen.actionError.value).toBe('')
    expect(screen.proposals.value).toEqual([item])
    expect(screen.currentText.value).toBe('Before.')
    expect(screen.currentHash.value).toBe('hash_1')
    expect(screen.busy.value).toBe('')
    expect(screen.busyAction.value).toBe('')
  })

  it('shows the server message when an approval fails, reloads on a conflict, and a plain line for anything else', async () => {
    const { screen, onApplied } = screenOf()
    const item = proposal()
    screen.proposals.value = [item]
    screen.currentHash.value = 'hash_1'
    screen.currentText.value = 'Current personality.'
    screen.confirmed.value = new Set([item.id, 'slp_other'])
    screen.loadError.value = 'old load'
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'The personality changed.'))
    apiMock.mockResolvedValueOnce(list([item], 'hash_2', 'Newer text.'))

    await screen.approve(item)

    expect(apiMock).toHaveBeenCalledTimes(2)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/settings/soul/proposals/slp_1/approve', { method: 'POST', body: {} })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/soul/proposals')
    expect(onApplied).not.toHaveBeenCalled()
    expect(screen.actionError.value).toBe('The personality changed.')
    expect(screen.loadError.value).toBe('')
    expect(screen.currentHash.value).toBe('hash_2')
    expect(screen.currentText.value).toBe('Newer text.')
    expect(screen.proposals.value).toEqual([item])
    expect([...screen.confirmed.value]).toEqual([item.id])
    expect(screen.busy.value).toBe('')
    expect(screen.busyAction.value).toBe('')

    screen.proposals.value = [item]
    screen.currentText.value = 'Keep this text.'
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'The personality changed.'))
    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Proposals are down.'))
    await screen.approve(item)
    expect(screen.actionError.value).toBe('The personality changed.')
    expect(screen.loadError.value).toBe('Proposals are down.')
    expect(screen.proposals.value).toEqual([item])
    expect(screen.currentText.value).toBe('Keep this text.')
    expect(onApplied).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new ApiError(422, 'validation_failed', 'That personality is too long.'))
    await screen.approve(item)
    expect(apiMock).toHaveBeenCalledTimes(5)
    expect(screen.actionError.value).toBe('That personality is too long.')
    expect(screen.proposals.value).toEqual([item])
    expect(onApplied).not.toHaveBeenCalled()
    expect(screen.busy.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.approve(item)
    expect(screen.actionError.value).toBe('Could not approve the proposal.')
    expect(screen.proposals.value).toEqual([item])
    expect(screen.currentText.value).toBe('Keep this text.')
    expect(onApplied).not.toHaveBeenCalled()
    expect(screen.busy.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(6)
  })

  it('rejects with the trimmed note, clears that note, and reloads', async () => {
    const { screen, onApplied } = screenOf()
    const item = proposal()
    const other = proposal({ id: 'slp_2' })
    screen.notes.value = { slp_1: '  Not our voice.  ', slp_2: 'Keep.' }
    screen.actionError.value = 'old'
    screen.proposals.value = [item, other]
    apiMock.mockImplementation((path: string) => {
      if (path.endsWith('/reject')) {
        expect(screen.notes.value.slp_1).toBe('  Not our voice.  ')
        return Promise.resolve({})
      }
      expect(screen.notes.value).toEqual({ slp_1: '', slp_2: 'Keep.' })
      expect(screen.busy.value).toBe(item.id)
      expect(screen.busyAction.value).toBe('reject')
      return Promise.resolve(list([other]))
    })

    const pending = screen.reject(item)
    expect(screen.busy.value).toBe(item.id)
    expect(screen.busyAction.value).toBe('reject')
    expect(screen.actionError.value).toBe('')
    await pending

    expect(apiMock).toHaveBeenNthCalledWith(1, '/settings/soul/proposals/slp_1/reject', {
      method: 'POST',
      body: { note: 'Not our voice.' },
    })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/settings/soul/proposals')
    expect(onApplied).not.toHaveBeenCalled()
    expect(screen.notes.value).toEqual({ slp_1: '', slp_2: 'Keep.' })
    expect(screen.proposals.value).toEqual([other])
    expect(screen.pending.value).toEqual([other])
    expect(screen.actionError.value).toBe('')
    expect(screen.loadError.value).toBe('')
    expect(screen.busy.value).toBe('')
    expect(screen.busyAction.value).toBe('')
  })

  it('rejects with an empty body when the note is blank or missing', async () => {
    const { screen } = screenOf()
    const item = proposal()
    screen.notes.value = { slp_1: '   ' }
    apiMock.mockResolvedValueOnce({})
    apiMock.mockResolvedValueOnce(list([]))
    await screen.reject(item)
    expect(apiMock).toHaveBeenNthCalledWith(1, '/settings/soul/proposals/slp_1/reject', { method: 'POST', body: {} })
    expect(screen.notes.value.slp_1).toBe('')

    screen.notes.value = {}
    apiMock.mockResolvedValueOnce({})
    apiMock.mockResolvedValueOnce(list([item]))
    await screen.reject(item)
    expect(apiMock).toHaveBeenNthCalledWith(3, '/settings/soul/proposals/slp_1/reject', { method: 'POST', body: {} })
    expect(screen.notes.value.slp_1).toBe('')
    expect(screen.busy.value).toBe('')
  })

  it('shows the server message when a rejection fails, and a plain line for anything else', async () => {
    const { screen, onApplied } = screenOf()
    const item = proposal()
    screen.notes.value = { slp_1: '  Not our voice.  ' }
    screen.proposals.value = [item]
    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That proposal is already gone.'))

    await screen.reject(item)

    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/settings/soul/proposals/slp_1/reject', {
      method: 'POST',
      body: { note: 'Not our voice.' },
    })
    expect(screen.actionError.value).toBe('That proposal is already gone.')
    expect(screen.notes.value.slp_1).toBe('  Not our voice.  ')
    expect(screen.proposals.value).toEqual([item])
    expect(onApplied).not.toHaveBeenCalled()
    expect(screen.busy.value).toBe('')
    expect(screen.busyAction.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.reject(item)
    expect(screen.actionError.value).toBe('Could not reject the proposal.')
    expect(screen.notes.value.slp_1).toBe('  Not our voice.  ')
    expect(screen.proposals.value).toEqual([item])
    expect(screen.busy.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('clears the note even when the reload after a rejection fails', async () => {
    const { screen } = screenOf()
    const item = proposal()
    screen.notes.value = { slp_1: 'No.', slp_2: 'Keep.' }
    screen.proposals.value = [item]
    apiMock.mockResolvedValueOnce({})
    apiMock.mockRejectedValueOnce(new Error('offline'))

    await screen.reject(item)

    expect(screen.notes.value).toEqual({ slp_1: '', slp_2: 'Keep.' })
    expect(screen.loadError.value).toBe('Could not load personality proposals.')
    expect(screen.actionError.value).toBe('')
    expect(screen.proposals.value).toEqual([item])
    expect(screen.busy.value).toBe('')
  })
})
