import { computed, ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { SoulView } from './useAiPersonality'

export interface SoulProposalsProposal {
  id: string
  agentLabel: string
  reason: string
  text?: string
  strippedLength: number
  limit: number
  stale: boolean
  status: string
  createdAt: string
}

interface ProposalList {
  proposals: SoulProposalsProposal[]
  currentHash: string | null
  currentText: string
}

export function useSoulProposals(draft: () => string, saved: () => string, onApplied: (view: SoulView) => void) {
  const proposals = ref<SoulProposalsProposal[]>([])
  const currentHash = ref<string | null>(null)
  const currentText = ref('')
  const loadError = ref('')
  const actionError = ref('')
  const notes = ref<Record<string, string>>({})
  const confirmed = ref(new Set<string>())
  const busy = ref('')
  const busyAction = ref<'approve' | 'reject' | ''>('')
  const pending = computed(() => proposals.value.filter((proposal) => proposal.status === 'pending' && typeof proposal.text === 'string'))
  const dirty = computed(() => draft() !== saved())

  async function load(keepActionError = false) {
    loadError.value = ''
    if (!keepActionError) actionError.value = ''
    try {
      const list = await api<ProposalList>('/settings/soul/proposals')
      proposals.value = list.proposals
      currentHash.value = list.currentHash
      currentText.value = list.currentText
      const ids = new Set(list.proposals.map((proposal) => proposal.id))
      confirmed.value = new Set([...confirmed.value].filter((id) => ids.has(id)))
      for (const proposal of list.proposals) if (notes.value[proposal.id] === undefined) notes.value[proposal.id] = ''
    } catch (err) {
      loadError.value = err instanceof ApiError ? err.message : 'Could not load personality proposals.'
    }
  }

  async function approve(proposal: SoulProposalsProposal) {
    if (dirty.value && !confirmed.value.has(proposal.id)) {
      confirmed.value = new Set(confirmed.value).add(proposal.id)
      return
    }
    busy.value = proposal.id
    busyAction.value = 'approve'
    actionError.value = ''
    try {
      const body = proposal.stale ? { overwrite: true, currentHash: currentHash.value } : {}
      const view = await api<SoulView>(`/settings/soul/proposals/${proposal.id}/approve`, { method: 'POST', body })
      confirmed.value = new Set()
      onApplied(view)
      await load()
    } catch (err) {
      actionError.value = err instanceof ApiError ? err.message : 'Could not approve the proposal.'
      if (err instanceof ApiError && err.status === 409) await load(true)
    } finally {
      busy.value = ''
      busyAction.value = ''
    }
  }

  async function reject(proposal: SoulProposalsProposal) {
    busy.value = proposal.id
    busyAction.value = 'reject'
    actionError.value = ''
    try {
      const note = notes.value[proposal.id]?.trim()
      await api(`/settings/soul/proposals/${proposal.id}/reject`, { method: 'POST', body: note ? { note } : {} })
      notes.value = { ...notes.value, [proposal.id]: '' }
      await load()
    } catch (err) {
      actionError.value = err instanceof ApiError ? err.message : 'Could not reject the proposal.'
    } finally {
      busy.value = ''
      busyAction.value = ''
    }
  }

  return {
    proposals, currentHash, currentText, loadError, actionError, notes, confirmed,
    busy, busyAction, pending, dirty, load, approve, reject,
  }
}
