import { computed, ref, type Ref } from 'vue'
import { api, ApiError } from '../utils/api'
import type { BriefQuestion, PagePlan } from '#shared/page-brief'

export interface NewAssistantBrief {
  id: string
  state: 'interviewing' | 'planned' | 'built'
  prompt: string
  questionCount: number
  question?: BriefQuestion
  plan?: PagePlan
  pageId?: string | null
  templateId?: string | null
  warning?: string
}

export interface NewAssistantStatus {
  enabled: boolean
  available: boolean
  reason: string
  message: string | null
}

type Open = (
  to: string | { path: string; query: { brief: string } },
  options?: { replace: true },
) => unknown

interface State {
  status: Ref<NewAssistantStatus | null>
  loading: Ref<boolean>
  busy: Ref<boolean>
  error: Ref<string>
  warning: Ref<string>
  prompt: Ref<string>
  answer: Ref<string>
  selectedChip: Ref<string>
  brief: Ref<NewAssistantBrief | null>
  saveAsTemplate: Ref<boolean>
  building: Ref<boolean>
  included: Ref<boolean[]>
  open: Open
  canSaveTemplate: () => boolean
  briefQuery: () => unknown
}

function fail(err: unknown, fallback: string) {
  return err instanceof ApiError ? err.message : fallback
}

async function setBrief(state: State, next: NewAssistantBrief) {
  state.brief.value = next
  state.warning.value = next.warning ?? ''
  state.answer.value = ''
  state.selectedChip.value = ''
  state.included.value = next.plan?.sections?.map(() => true) ?? []
  if (state.briefQuery() !== next.id) {
    await state.open({ path: '/pages/new-assistant', query: { brief: next.id } }, { replace: true })
  }
}

async function loadStatus(state: State) {
  state.loading.value = true
  state.error.value = ''
  try {
    const nextStatus = await api<NewAssistantStatus>('/ai/status')
    state.status.value = nextStatus
    const query = state.briefQuery()
    const id = typeof query === 'string' ? query : ''
    if (id && nextStatus.available && nextStatus.enabled) {
      const next = await api<NewAssistantBrief>(`/ai/page-briefs/${id}`)
      state.brief.value = next
      state.warning.value = next.warning ?? ''
      state.included.value = next.plan?.sections?.map(() => true) ?? []
    }
  } catch (err) {
    state.error.value = fail(err, 'Could not check the assistant just then.')
  } finally {
    state.loading.value = false
  }
}

async function startBrief(state: State) {
  const text = state.prompt.value.trim()
  if (!text) {
    state.error.value = 'Say what you want the page to be.'
    return
  }
  state.busy.value = true
  state.error.value = ''
  try {
    const next = await api<NewAssistantBrief>('/ai/page-briefs', { method: 'POST', body: { prompt: text } })
    await setBrief(state, next)
  } catch (err) {
    state.error.value = fail(err, 'The assistant could not start just then.')
  } finally {
    state.busy.value = false
  }
}

function pickChip(state: State, chip: string) {
  state.selectedChip.value = state.selectedChip.value === chip ? '' : chip
}

async function submitAnswer(state: State) {
  const current = state.brief.value
  if (!current) return
  const text = state.answer.value.trim()
  const chip = state.selectedChip.value
  if (!chip && !text) {
    state.error.value = 'Choose a suggestion or write an answer.'
    return
  }
  state.busy.value = true
  state.error.value = ''
  try {
    const next = await api<NewAssistantBrief>(`/ai/page-briefs/${current.id}/answers`, {
      method: 'POST',
      body: {
        questionId: current.question?.id,
        prompt: current.question?.prompt,
        ...(chip ? { chip } : {}),
        ...(text ? { text } : {}),
      },
    })
    await setBrief(state, next)
  } catch (err) {
    state.error.value = fail(err, 'The assistant could not continue just then.')
  } finally {
    state.busy.value = false
  }
}

async function build(state: State) {
  const current = state.brief.value
  if (!current) return
  state.building.value = true
  state.error.value = ''
  try {
    const sections = (current.plan?.sections ?? []).filter((_, i) => state.included.value[i] !== false)
    if (!sections.length) {
      state.error.value = 'Keep at least one section.'
      return
    }
    const next = await api<NewAssistantBrief>(`/ai/page-briefs/${current.id}/build`, {
      method: 'POST',
      body: { saveAsTemplate: state.canSaveTemplate() && state.saveAsTemplate.value, sections },
    })
    await setBrief(state, next)
    if (next.pageId) await state.open(`/pages/${next.pageId}`)
  } catch (err) {
    state.error.value = fail(err, 'The page could not be built just then.')
  } finally {
    state.building.value = false
  }
}

export function useNewAssistant(open: Open, canSaveTemplate: () => boolean, briefQuery: () => unknown) {
  const status = ref<NewAssistantStatus | null>(null)
  const loading = ref(true)
  const busy = ref(false)
  const error = ref('')
  const warning = ref('')
  const prompt = ref('')
  const answer = ref('')
  const selectedChip = ref('')
  const brief = ref<NewAssistantBrief | null>(null)
  const saveAsTemplate = ref(false)
  const building = ref(false)
  const included = ref<boolean[]>([])
  const state: State = {
    status, loading, busy, error, warning, prompt, answer, selectedChip, brief, saveAsTemplate, building, included,
    open, canSaveTemplate, briefQuery,
  }
  const step = computed(() => {
    if (!status.value?.available || !status.value.enabled) return 'unavailable'
    if (!brief.value) return 'prompt'
    if (brief.value.state === 'built' && brief.value.pageId) return 'built'
    if (brief.value.state === 'planned' && brief.value.plan) return 'plan'
    return 'question'
  })
  return {
    status, loading, busy, error, warning, prompt, answer, selectedChip, brief, saveAsTemplate, building, included, step,
    loadStatus: () => loadStatus(state),
    startBrief: () => startBrief(state),
    pickChip: (chip: string) => pickChip(state, chip),
    submitAnswer: () => submitAnswer(state),
    build: () => build(state),
  }
}
