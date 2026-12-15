import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PagePlan } from '#shared/page-brief'
import { ApiError, api } from '../app/utils/api'
import { useNewAssistant, type NewAssistantBrief, type NewAssistantStatus } from '../app/composables/useNewAssistant'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)
const open = vi.fn()

const statusOn: NewAssistantStatus = { enabled: true, available: true, reason: 'ok', message: null }
const statusOff: NewAssistantStatus = {
  enabled: false,
  available: false,
  reason: 'off',
  message: "The assistant isn't switched on yet.",
}

const hero = { type: 'hero', purpose: 'Open the appeal' }
const story = { type: 'story', purpose: 'Tell the story' }
const donate = { type: 'donate', purpose: 'Ask for a gift' }

function planned(sections: PagePlan['sections'] = [hero, story, donate]): PagePlan {
  return {
    title: 'Winter blankets',
    template: 'appeal',
    purpose: 'Raise money for blankets',
    audience: 'Existing supporters',
    usage: 'campaign',
    cta: { kind: 'donation' },
    tone: 'primary',
    sections,
    summary: 'A winter blanket appeal.',
  }
}

function brief(over: Partial<NewAssistantBrief> = {}): NewAssistantBrief {
  return {
    id: 'brief_1',
    state: 'interviewing',
    prompt: 'A winter blanket appeal',
    questionCount: 0,
    question: {
      id: 'audience',
      prompt: 'Who is this for?',
      chips: ['Existing supporters', 'New visitors'],
      allowFreeText: true,
    },
    ...over,
  }
}

function screenOf(briefQuery: () => unknown = () => '', canSaveTemplate: () => boolean = () => false) {
  return useNewAssistant(open, canSaveTemplate, briefQuery)
}

afterEach(() => {
  open.mockReset()
  apiMock.mockReset()
})

describe('useNewAssistant', () => {
  it('starts on the unavailable step with an empty brief', () => {
    const screen = screenOf()
    expect(screen.loading.value).toBe(true)
    expect(screen.busy.value).toBe(false)
    expect(screen.building.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.warning.value).toBe('')
    expect(screen.prompt.value).toBe('')
    expect(screen.answer.value).toBe('')
    expect(screen.selectedChip.value).toBe('')
    expect(screen.brief.value).toBeNull()
    expect(screen.saveAsTemplate.value).toBe(false)
    expect(screen.included.value).toEqual([])
    expect(screen.status.value).toBeNull()
    expect(screen.step.value).toBe('unavailable')

    screen.status.value = statusOn
    expect(screen.step.value).toBe('prompt')
    screen.brief.value = brief()
    expect(screen.step.value).toBe('question')
    screen.brief.value = brief({ state: 'planned', plan: planned() })
    expect(screen.step.value).toBe('plan')
    screen.brief.value = brief({ state: 'planned' })
    expect(screen.step.value).toBe('question')
    screen.brief.value = brief({ state: 'built', pageId: 'page_1', plan: planned() })
    expect(screen.step.value).toBe('built')
    screen.brief.value = brief({ state: 'built', pageId: null, plan: planned() })
    expect(screen.step.value).toBe('question')
    screen.brief.value = brief({ state: 'built', pageId: '', plan: planned() })
    expect(screen.step.value).toBe('question')
    screen.status.value = { ...statusOn, enabled: false }
    expect(screen.step.value).toBe('unavailable')
    screen.status.value = { ...statusOn, available: false }
    expect(screen.step.value).toBe('unavailable')
    screen.status.value = null
    expect(screen.step.value).toBe('unavailable')
  })

  it('loads the status, and a brief only when the address has an id and the assistant is on', async () => {
    let query: unknown = ''
    const screen = screenOf(() => query)
    screen.error.value = 'Earlier problem.'
    screen.answer.value = 'Keep this'
    screen.selectedChip.value = 'Existing supporters'
    let resolveStatus: (value: NewAssistantStatus) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveStatus = resolve }))
    const pending = screen.loadStatus()
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.brief.value).toBeNull()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/ai/status')

    resolveStatus(statusOn)
    await pending
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(screen.status.value).toEqual(statusOn)
    expect(screen.brief.value).toBeNull()
    expect(screen.warning.value).toBe('')
    expect(screen.included.value).toEqual([])
    expect(screen.answer.value).toBe('Keep this')
    expect(screen.selectedChip.value).toBe('Existing supporters')
    expect(screen.step.value).toBe('prompt')
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(open).not.toHaveBeenCalled()

    query = 'brief_1'
    const withPlan = brief({ state: 'planned', plan: planned(), warning: 'You can uncheck a section.' })
    apiMock.mockResolvedValueOnce(statusOn).mockResolvedValueOnce(withPlan)
    screen.included.value = [false]
    await screen.loadStatus()
    expect(apiMock).toHaveBeenNthCalledWith(2, '/ai/status')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/ai/page-briefs/brief_1')
    expect(screen.brief.value).toEqual(withPlan)
    expect(screen.warning.value).toBe('You can uncheck a section.')
    expect(screen.included.value).toEqual([true, true, true])
    expect(screen.answer.value).toBe('Keep this')
    expect(screen.selectedChip.value).toBe('Existing supporters')
    expect(screen.step.value).toBe('plan')
    expect(screen.loading.value).toBe(false)
    expect(open).not.toHaveBeenCalled()

    query = ['brief_1']
    screen.included.value = [false, true, false]
    apiMock.mockResolvedValueOnce(statusOn)
    await screen.loadStatus()
    expect(apiMock).toHaveBeenCalledTimes(4)
    expect(screen.brief.value).toEqual(withPlan)
    expect(screen.included.value).toEqual([false, true, false])
    expect(screen.warning.value).toBe('You can uncheck a section.')

    query = 'brief_9'
    apiMock.mockResolvedValueOnce({ ...statusOn, enabled: false, message: 'Paused.' })
    await screen.loadStatus()
    expect(apiMock).toHaveBeenCalledTimes(5)
    expect(screen.status.value).toEqual({ ...statusOn, enabled: false, message: 'Paused.' })
    expect(screen.brief.value).toEqual(withPlan)
    expect(screen.step.value).toBe('unavailable')

    query = null
    apiMock.mockResolvedValueOnce(statusOff)
    await screen.loadStatus()
    expect(apiMock).toHaveBeenCalledTimes(6)
    expect(screen.status.value).toEqual(statusOff)
    expect(screen.brief.value).toEqual(withPlan)
    expect(screen.loading.value).toBe(false)
    expect(open).not.toHaveBeenCalled()
  })

  it('shows the server message when the status check fails, and a plain line for anything else', async () => {
    const screen = screenOf(() => 'brief_1')
    const kept = brief()
    screen.status.value = statusOn
    screen.brief.value = kept
    screen.warning.value = 'Still here'
    screen.included.value = [true]
    apiMock.mockRejectedValueOnce(new ApiError(503, 'ai_unavailable', 'The assistant is down.'))
    await screen.loadStatus()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/ai/status')
    expect(screen.error.value).toBe('The assistant is down.')
    expect(screen.loading.value).toBe(false)
    expect(screen.status.value).toEqual(statusOn)
    expect(screen.brief.value).toEqual(kept)
    expect(screen.warning.value).toBe('Still here')
    expect(screen.included.value).toEqual([true])

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.loadStatus()
    expect(screen.error.value).toBe('Could not check the assistant just then.')
    expect(screen.loading.value).toBe(false)
    expect(screen.status.value).toEqual(statusOn)
    expect(screen.brief.value).toEqual(kept)
  })

  it('shows the server message when the brief fails to load, and keeps the status already stored', async () => {
    const screen = screenOf(() => 'brief_1')
    const kept = brief({ id: 'brief_old' })
    screen.brief.value = kept
    screen.warning.value = 'Old warning'
    screen.included.value = [false]
    apiMock.mockResolvedValueOnce(statusOn).mockRejectedValueOnce(new ApiError(404, 'not_found', 'That brief is gone.'))
    await screen.loadStatus()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/ai/status')
    expect(apiMock).toHaveBeenNthCalledWith(2, '/ai/page-briefs/brief_1')
    expect(screen.error.value).toBe('That brief is gone.')
    expect(screen.status.value).toEqual(statusOn)
    expect(screen.brief.value).toEqual(kept)
    expect(screen.warning.value).toBe('Old warning')
    expect(screen.included.value).toEqual([false])
    expect(screen.loading.value).toBe(false)

    apiMock.mockResolvedValueOnce(statusOn).mockRejectedValueOnce(new Error('offline'))
    await screen.loadStatus()
    expect(screen.error.value).toBe('Could not check the assistant just then.')
    expect(screen.status.value).toEqual(statusOn)
    expect(screen.brief.value).toEqual(kept)
    expect(screen.warning.value).toBe('Old warning')
    expect(screen.included.value).toEqual([false])
    expect(screen.loading.value).toBe(false)
  })

  it('does not start until the prompt has text', async () => {
    const screen = screenOf()
    screen.error.value = 'Earlier problem.'
    screen.brief.value = brief()
    await screen.startBrief()
    screen.prompt.value = '   '
    await screen.startBrief()
    expect(apiMock).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('Say what you want the page to be.')
    expect(screen.busy.value).toBe(false)
    expect(screen.prompt.value).toBe('   ')
    expect(screen.brief.value).toEqual(brief())
  })

  it('posts the trimmed prompt, stores the brief, and opens it when the address is different', async () => {
    let query: unknown = null
    const screen = screenOf(() => query)
    screen.status.value = statusOn
    screen.prompt.value = '  A winter blanket appeal  '
    screen.answer.value = 'Old answer'
    screen.selectedChip.value = 'Existing supporters'
    screen.warning.value = 'Old warning'
    screen.error.value = 'Earlier problem.'
    screen.included.value = [false]
    const next = brief({ id: 'brief_9', warning: 'Tell me who it is for.', plan: planned([hero]) })
    let resolveStart: (value: NewAssistantBrief) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveStart = resolve }))
    const pending = screen.startBrief()
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.answer.value).toBe('Old answer')
    expect(screen.brief.value).toBeNull()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/ai/page-briefs', { method: 'POST', body: { prompt: 'A winter blanket appeal' } })
    expect(open).not.toHaveBeenCalled()

    resolveStart(next)
    await pending
    expect(screen.brief.value).toEqual(next)
    expect(screen.warning.value).toBe('Tell me who it is for.')
    expect(screen.answer.value).toBe('')
    expect(screen.selectedChip.value).toBe('')
    expect(screen.included.value).toEqual([true])
    expect(screen.prompt.value).toBe('  A winter blanket appeal  ')
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.step.value).toBe('question')
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith({ path: '/pages/new-assistant', query: { brief: 'brief_9' } }, { replace: true })

    query = 'brief_9'
    open.mockClear()
    const same = brief({ id: 'brief_9', questionCount: 1, warning: undefined })
    screen.prompt.value = 'Again'
    screen.answer.value = 'typed'
    apiMock.mockResolvedValueOnce(same)
    await screen.startBrief()
    expect(apiMock).toHaveBeenLastCalledWith('/ai/page-briefs', { method: 'POST', body: { prompt: 'Again' } })
    expect(open).not.toHaveBeenCalled()
    expect(screen.brief.value).toEqual(same)
    expect(screen.warning.value).toBe('')
    expect(screen.answer.value).toBe('')
    expect(screen.busy.value).toBe(false)

    query = null
    const emptyId = brief({ id: '' })
    screen.prompt.value = 'Blank id'
    apiMock.mockResolvedValueOnce(emptyId)
    await screen.startBrief()
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith({ path: '/pages/new-assistant', query: { brief: '' } }, { replace: true })
  })

  it('shows the server message when starting fails, and a plain line for anything else', async () => {
    const screen = screenOf()
    const kept = brief()
    screen.brief.value = kept
    screen.prompt.value = 'A winter blanket appeal'
    screen.answer.value = 'keep'
    screen.included.value = [true]
    apiMock.mockRejectedValueOnce(new ApiError(422, 'validation_failed', 'Say a little more.'))
    await screen.startBrief()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/ai/page-briefs', { method: 'POST', body: { prompt: 'A winter blanket appeal' } })
    expect(screen.error.value).toBe('Say a little more.')
    expect(screen.busy.value).toBe(false)
    expect(screen.brief.value).toEqual(kept)
    expect(screen.answer.value).toBe('keep')
    expect(screen.prompt.value).toBe('A winter blanket appeal')
    expect(screen.included.value).toEqual([true])
    expect(open).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.startBrief()
    expect(screen.error.value).toBe('The assistant could not start just then.')
    expect(screen.busy.value).toBe(false)
    expect(screen.brief.value).toEqual(kept)
    expect(open).not.toHaveBeenCalled()

    const next = brief({ id: 'brief_9' })
    apiMock.mockResolvedValueOnce(next)
    open.mockRejectedValueOnce(new Error('navigation failed'))
    await screen.startBrief()
    expect(screen.brief.value).toEqual(next)
    expect(screen.answer.value).toBe('')
    expect(screen.error.value).toBe('The assistant could not start just then.')
    expect(screen.busy.value).toBe(false)
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith({ path: '/pages/new-assistant', query: { brief: 'brief_9' } }, { replace: true })
  })

  it('selects a chip, replaces it, and clears it when it is chosen again', () => {
    const screen = screenOf()
    screen.pickChip('Existing supporters')
    expect(screen.selectedChip.value).toBe('Existing supporters')
    screen.pickChip('New visitors')
    expect(screen.selectedChip.value).toBe('New visitors')
    screen.pickChip('New visitors')
    expect(screen.selectedChip.value).toBe('')
  })

  it('does not send an answer until a brief has a chip or some text', async () => {
    const screen = screenOf()
    screen.answer.value = 'People who already give'
    screen.selectedChip.value = 'Existing supporters'
    screen.error.value = 'Earlier problem.'
    await screen.submitAnswer()
    expect(apiMock).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('Earlier problem.')
    expect(screen.busy.value).toBe(false)
    expect(screen.answer.value).toBe('People who already give')

    screen.brief.value = brief()
    screen.answer.value = '   '
    screen.selectedChip.value = ''
    await screen.submitAnswer()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('Choose a suggestion or write an answer.')
    expect(screen.busy.value).toBe(false)
    expect(screen.answer.value).toBe('   ')
    expect(screen.brief.value).toEqual(brief())
  })

  it('posts the question, the chip, and the trimmed text, then opens the next brief', async () => {
    let query: unknown = 'brief_1'
    const screen = screenOf(() => query)
    const current = brief()
    screen.brief.value = current
    screen.status.value = statusOn
    screen.selectedChip.value = 'Existing supporters'
    screen.answer.value = '  People who already give  '
    screen.error.value = 'Earlier problem.'
    screen.warning.value = 'Old warning'
    const next = brief({ id: 'brief_1', questionCount: 1, state: 'planned', plan: planned(), warning: 'Here is the plan.' })
    let resolveAnswer: (value: NewAssistantBrief) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveAnswer = resolve }))
    const pending = screen.submitAnswer()
    expect(screen.busy.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.answer.value).toBe('  People who already give  ')
    expect(screen.selectedChip.value).toBe('Existing supporters')
    expect(screen.brief.value).toEqual(current)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/ai/page-briefs/brief_1/answers', {
      method: 'POST',
      body: {
        questionId: 'audience',
        prompt: 'Who is this for?',
        chip: 'Existing supporters',
        text: 'People who already give',
      },
    })
    expect(open).not.toHaveBeenCalled()

    resolveAnswer(next)
    await pending
    expect(screen.brief.value).toEqual(next)
    expect(screen.warning.value).toBe('Here is the plan.')
    expect(screen.answer.value).toBe('')
    expect(screen.selectedChip.value).toBe('')
    expect(screen.included.value).toEqual([true, true, true])
    expect(screen.step.value).toBe('plan')
    expect(screen.busy.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(open).not.toHaveBeenCalled()

    query = 'brief_1'
    screen.brief.value = brief({ question: undefined })
    screen.answer.value = ''
    screen.selectedChip.value = 'New visitors'
    const chipOnly = brief({ id: 'brief_2', questionCount: 1 })
    apiMock.mockResolvedValueOnce(chipOnly)
    await screen.submitAnswer()
    expect(apiMock).toHaveBeenLastCalledWith('/ai/page-briefs/brief_1/answers', {
      method: 'POST',
      body: { questionId: undefined, prompt: undefined, chip: 'New visitors' },
    })
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith({ path: '/pages/new-assistant', query: { brief: 'brief_2' } }, { replace: true })
    expect(screen.brief.value).toEqual(chipOnly)
    expect(screen.selectedChip.value).toBe('')
    expect(screen.busy.value).toBe(false)

    query = 'brief_2'
    open.mockClear()
    screen.brief.value = brief({ id: 'brief_2' })
    screen.answer.value = 'Just the story'
    screen.selectedChip.value = ''
    apiMock.mockResolvedValueOnce(brief({ id: 'brief_2', questionCount: 2 }))
    await screen.submitAnswer()
    expect(apiMock).toHaveBeenLastCalledWith('/ai/page-briefs/brief_2/answers', {
      method: 'POST',
      body: { questionId: 'audience', prompt: 'Who is this for?', text: 'Just the story' },
    })
    expect(open).not.toHaveBeenCalled()
  })

  it('shows the server message when an answer fails, and a plain line for anything else', async () => {
    const screen = screenOf()
    const kept = brief()
    screen.brief.value = kept
    screen.answer.value = 'People who already give'
    screen.included.value = [true]
    apiMock.mockRejectedValueOnce(new ApiError(409, 'invalid_state', 'That question was already answered.'))
    await screen.submitAnswer()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/ai/page-briefs/brief_1/answers', {
      method: 'POST',
      body: { questionId: 'audience', prompt: 'Who is this for?', text: 'People who already give' },
    })
    expect(screen.error.value).toBe('That question was already answered.')
    expect(screen.busy.value).toBe(false)
    expect(screen.brief.value).toEqual(kept)
    expect(screen.answer.value).toBe('People who already give')
    expect(screen.included.value).toEqual([true])
    expect(open).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.submitAnswer()
    expect(screen.error.value).toBe('The assistant could not continue just then.')
    expect(screen.busy.value).toBe(false)
    expect(screen.brief.value).toEqual(kept)
    expect(screen.answer.value).toBe('People who already give')
    expect(open).not.toHaveBeenCalled()

    apiMock.mockResolvedValueOnce(brief({ id: 'brief_2' }))
    open.mockRejectedValueOnce(new Error('navigation failed'))
    await screen.submitAnswer()
    expect(screen.brief.value).toEqual(brief({ id: 'brief_2' }))
    expect(screen.answer.value).toBe('')
    expect(screen.error.value).toBe('The assistant could not continue just then.')
    expect(screen.busy.value).toBe(false)
    expect(open).toHaveBeenCalledWith({ path: '/pages/new-assistant', query: { brief: 'brief_2' } }, { replace: true })
  })

  it('does not build until a brief keeps at least one section', async () => {
    const screen = screenOf()
    screen.error.value = 'Earlier problem.'
    screen.building.value = false
    await screen.build()
    expect(apiMock).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('Earlier problem.')
    expect(screen.building.value).toBe(false)

    const plannedBrief = brief({ state: 'planned', plan: planned() })
    screen.brief.value = plannedBrief
    screen.included.value = [false, false, false]
    screen.saveAsTemplate.value = true
    await screen.build()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('Keep at least one section.')
    expect(screen.building.value).toBe(false)
    expect(screen.brief.value).toEqual(plannedBrief)
    expect(screen.included.value).toEqual([false, false, false])
    expect(screen.saveAsTemplate.value).toBe(true)

    screen.brief.value = brief({ state: 'planned' })
    screen.included.value = []
    await screen.build()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('Keep at least one section.')
    expect(screen.building.value).toBe(false)

    screen.brief.value = brief({ state: 'planned', plan: planned([]) })
    await screen.build()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('Keep at least one section.')
    expect(screen.building.value).toBe(false)
  })

  it('posts the checked sections and the template choice, then opens the new page', async () => {
    let query: unknown = ''
    let allowSave = false
    const screen = screenOf(() => query, () => allowSave)
    screen.status.value = statusOn
    const plan = planned()
    screen.brief.value = brief({ state: 'planned', plan })
    screen.included.value = [true, false]
    screen.saveAsTemplate.value = true
    screen.error.value = 'Earlier problem.'
    screen.answer.value = 'typed'
    screen.selectedChip.value = 'Existing supporters'
    const built = brief({
      id: 'brief_2',
      state: 'built',
      pageId: 'page_9',
      templateId: 'tpl_1',
      plan: planned([hero]),
      warning: 'Draft saved.',
    })
    let resolveBuild: (value: NewAssistantBrief) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveBuild = resolve }))
    const pending = screen.build()
    expect(screen.building.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.brief.value?.id).toBe('brief_1')
    expect(screen.included.value).toEqual([true, false])
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/ai/page-briefs/brief_1/build', {
      method: 'POST',
      body: { saveAsTemplate: false, sections: [hero, donate] },
    })
    expect(open).not.toHaveBeenCalled()

    resolveBuild(built)
    await pending
    expect(screen.brief.value).toEqual(built)
    expect(screen.warning.value).toBe('Draft saved.')
    expect(screen.answer.value).toBe('')
    expect(screen.selectedChip.value).toBe('')
    expect(screen.included.value).toEqual([true])
    expect(screen.saveAsTemplate.value).toBe(true)
    expect(screen.building.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.step.value).toBe('built')
    expect(open).toHaveBeenNthCalledWith(1, { path: '/pages/new-assistant', query: { brief: 'brief_2' } }, { replace: true })
    expect(open).toHaveBeenNthCalledWith(2, '/pages/page_9')
    expect(open).toHaveBeenCalledTimes(2)

    query = 'brief_2'
    allowSave = true
    open.mockClear()
    screen.brief.value = brief({ id: 'brief_2', state: 'planned', plan })
    screen.included.value = [false, true, true]
    screen.saveAsTemplate.value = false
    const again = brief({ id: 'brief_2', state: 'built', pageId: 'page_8', plan: planned([story, donate]) })
    apiMock.mockResolvedValueOnce(again)
    await screen.build()
    expect(apiMock).toHaveBeenLastCalledWith('/ai/page-briefs/brief_2/build', {
      method: 'POST',
      body: { saveAsTemplate: false, sections: [story, donate] },
    })
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith('/pages/page_8')
    expect(screen.included.value).toEqual([true, true])
    expect(screen.building.value).toBe(false)

    screen.brief.value = brief({ id: 'brief_2', state: 'planned', plan })
    screen.included.value = [true, true, true]
    screen.saveAsTemplate.value = true
    apiMock.mockResolvedValueOnce(brief({ id: 'brief_2', state: 'built', pageId: null, plan }))
    await screen.build()
    expect(apiMock).toHaveBeenLastCalledWith('/ai/page-briefs/brief_2/build', {
      method: 'POST',
      body: { saveAsTemplate: true, sections: [hero, story, donate] },
    })
    expect(open).toHaveBeenCalledTimes(1)
    expect(screen.brief.value?.pageId).toBeNull()
    expect(screen.building.value).toBe(false)
  })

  it('shows the server message when a build fails, and a plain line for anything else', async () => {
    let query: unknown = 'brief_1'
    const screen = screenOf(() => query, () => true)
    const plan = planned()
    const kept = brief({ state: 'planned', plan })
    screen.brief.value = kept
    screen.included.value = [true, true, true]
    screen.saveAsTemplate.value = true
    screen.answer.value = 'keep'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'Keep a title.'))
    await screen.build()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/ai/page-briefs/brief_1/build', {
      method: 'POST',
      body: { saveAsTemplate: true, sections: [hero, story, donate] },
    })
    expect(screen.error.value).toBe('Keep a title.')
    expect(screen.building.value).toBe(false)
    expect(screen.brief.value).toEqual(kept)
    expect(screen.included.value).toEqual([true, true, true])
    expect(screen.saveAsTemplate.value).toBe(true)
    expect(screen.answer.value).toBe('keep')
    expect(open).not.toHaveBeenCalled()

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.build()
    expect(screen.error.value).toBe('The page could not be built just then.')
    expect(screen.building.value).toBe(false)
    expect(screen.brief.value).toEqual(kept)
    expect(screen.saveAsTemplate.value).toBe(true)
    expect(open).not.toHaveBeenCalled()

    const moved = brief({ id: 'brief_4', state: 'built', pageId: 'page_4', plan })
    apiMock.mockResolvedValueOnce(moved)
    open.mockRejectedValueOnce(new Error('navigation failed'))
    await screen.build()
    expect(screen.brief.value).toEqual(moved)
    expect(screen.answer.value).toBe('')
    expect(screen.error.value).toBe('The page could not be built just then.')
    expect(screen.building.value).toBe(false)
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith({ path: '/pages/new-assistant', query: { brief: 'brief_4' } }, { replace: true })

    query = 'brief_4'
    screen.brief.value = brief({ id: 'brief_4', state: 'planned', plan })
    screen.included.value = [true, true, true]
    screen.error.value = ''
    const stayed = brief({ id: 'brief_4', state: 'built', pageId: 'page_5', plan })
    apiMock.mockResolvedValueOnce(stayed)
    open.mockRejectedValueOnce(new Error('navigation failed'))
    await screen.build()
    expect(apiMock).toHaveBeenLastCalledWith('/ai/page-briefs/brief_4/build', {
      method: 'POST',
      body: { saveAsTemplate: true, sections: [hero, story, donate] },
    })
    expect(open).toHaveBeenCalledTimes(2)
    expect(open).toHaveBeenLastCalledWith('/pages/page_5')
    expect(screen.brief.value).toEqual(stayed)
    expect(screen.error.value).toBe('The page could not be built just then.')
    expect(screen.building.value).toBe(false)
  })
})
