import { afterEach, describe, expect, it, vi } from 'vitest'
import { tokenReachSentence, tokenWorksOn, type AgentTokenItem } from '../app/utils/agents'
import { ApiError, api } from '../app/utils/api'
import { useAgentTokenForm } from '../app/composables/useAgentTokens'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function token(over: Partial<AgentTokenItem> = {}): AgentTokenItem {
  return {
    id: 'agt_1',
    name: 'Claude Code',
    prefix: 'sbt_abcd',
    access: 'draft',
    status: 'active',
    pausedReason: null,
    rules: [],
    limits: {},
    ipAllow: null,
    expiresAt: '2026-06-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    lastUsedAt: null,
    lastUsedIp: null,
    ...over,
  }
}

function formOf(current: () => AgentTokenItem | undefined = () => undefined, scope?: () => { allowAllSites: boolean }) {
  const saved = vi.fn()
  const form = useAgentTokenForm(current, saved, scope)
  return { form, saved }
}

afterEach(() => {
  apiMock.mockReset()
})

describe('useAgentTokenForm', () => {
  it('starts a new token at 90 days and posts the trimmed name, access, addresses and expiry', async () => {
    const { form, saved } = formOf()
    expect(form.name.value).toBe('')
    expect(form.access.value).toBe('draft')
    expect(form.days.value).toBe('90')
    expect(form.never.value).toBe(false)
    expect(form.keepExpiry.value).toBe(true)
    expect(form.ips.value).toBe('')
    expect(form.busy.value).toBe(false)
    expect(form.error.value).toBe('')

    form.name.value = '  Night editor  '
    form.access.value = 'read'
    form.days.value = '  45 '
    form.ips.value = '203.0.113.7,  198.51.100.0/24'
    form.error.value = 'Earlier problem.'
    let resolveSave: (value: { secret: string }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))
    const pending = form.save()
    expect(form.busy.value).toBe(true)
    expect(form.error.value).toBe('')
    expect(saved).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens', {
      method: 'POST',
      body: { name: 'Night editor', access: 'read', ipAllow: ['203.0.113.7', '198.51.100.0/24'], expiresInDays: 45, siteIds: null },
    })

    resolveSave({ secret: 'sbt_once' })
    await pending
    expect(saved).toHaveBeenCalledTimes(1)
    expect(saved).toHaveBeenCalledWith('Made "Night editor".', 'sbt_once')
    expect(form.name.value).toBe('  Night editor  ')
    expect(form.access.value).toBe('read')
    expect(form.days.value).toBe('  45 ')
    expect(form.ips.value).toBe('203.0.113.7,  198.51.100.0/24')
    expect(form.keepExpiry.value).toBe(true)
    expect(form.busy.value).toBe(false)
    expect(form.error.value).toBe('')
  })

  it('omits the expiry number when days are blank, and sends expiresAt null when the token does not expire', async () => {
    const blank = formOf()
    blank.form.days.value = '   '
    blank.form.name.value = 'Blank days'
    apiMock.mockResolvedValueOnce({ secret: 'sbt_blank' })
    await blank.form.save()
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens', {
      method: 'POST',
      body: { name: 'Blank days', access: 'draft', ipAllow: null, siteIds: null },
    })
    expect(blank.saved).toHaveBeenCalledWith('Made "Blank days".', 'sbt_blank')
    expect(blank.form.busy.value).toBe(false)
    expect(blank.form.error.value).toBe('')

    const { form, saved } = formOf()
    form.name.value = 'Permanent'
    form.never.value = true
    form.days.value = '12'
    apiMock.mockResolvedValueOnce({ secret: 'sbt_never' })
    await form.save()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens', {
      method: 'POST',
      body: { name: 'Permanent', access: 'draft', ipAllow: null, expiresAt: null, siteIds: null },
    })
    expect(saved).toHaveBeenCalledWith('Made "Permanent".', 'sbt_never')
    expect(form.days.value).toBe('12')
    expect(form.never.value).toBe(true)
    expect(form.keepExpiry.value).toBe(true)
    expect(form.busy.value).toBe(false)
    expect(form.error.value).toBe('')
  })

  it('starts an edit from the token and patches without changing expiry while that stays ticked', async () => {
    const item = token({ access: 'read', ipAllow: ['203.0.113.7', '198.51.100.0/24'] })
    const { form, saved } = formOf(() => item)
    expect(form.name.value).toBe('Claude Code')
    expect(form.access.value).toBe('read')
    expect(form.days.value).toBe('')
    expect(form.never.value).toBe(false)
    expect(form.keepExpiry.value).toBe(true)
    expect(form.ips.value).toBe('203.0.113.7, 198.51.100.0/24')
    expect(form.busy.value).toBe(false)
    expect(form.error.value).toBe('')

    const emptyAddresses = formOf(() => token({ ipAllow: [] }))
    expect(emptyAddresses.form.ips.value).toBe('')

    form.name.value = '  Claude Code  '
    form.access.value = 'draft'
    form.never.value = true
    form.days.value = '3'
    form.error.value = 'Earlier problem.'
    let resolveSave: (value: unknown) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveSave = resolve }))
    const pending = form.save()
    expect(form.busy.value).toBe(true)
    expect(form.error.value).toBe('')
    expect(saved).not.toHaveBeenCalled()
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens/agt_1', {
      method: 'PATCH',
      body: { name: 'Claude Code', access: 'draft', ipAllow: ['203.0.113.7', '198.51.100.0/24'], siteIds: null },
    })

    resolveSave({})
    await pending
    expect(saved).toHaveBeenCalledTimes(1)
    expect(saved).toHaveBeenCalledWith('Saved "Claude Code".')
    expect(form.name.value).toBe('  Claude Code  ')
    expect(form.never.value).toBe(true)
    expect(form.days.value).toBe('3')
    expect(form.keepExpiry.value).toBe(true)
    expect(form.busy.value).toBe(false)
    expect(form.error.value).toBe('')
  })

  it('patches a new expiry only after the edit stops keeping the current one', async () => {
    const { form, saved } = formOf(() => token())
    form.keepExpiry.value = false
    form.never.value = true
    form.days.value = '3'
    apiMock.mockResolvedValueOnce({})
    await form.save()
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens/agt_1', {
      method: 'PATCH',
      body: { name: 'Claude Code', access: 'draft', ipAllow: null, expiresAt: null, siteIds: null },
    })
    expect(saved).toHaveBeenCalledWith('Saved "Claude Code".')

    form.never.value = false
    form.days.value = ' 14 '
    apiMock.mockResolvedValueOnce({})
    await form.save()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens/agt_1', {
      method: 'PATCH',
      body: { name: 'Claude Code', access: 'draft', ipAllow: null, expiresInDays: 14, siteIds: null },
    })

    form.days.value = '   '
    apiMock.mockResolvedValueOnce({})
    await form.save()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens/agt_1', {
      method: 'PATCH',
      body: { name: 'Claude Code', access: 'draft', ipAllow: null, siteIds: null },
    })
    expect(saved).toHaveBeenCalledTimes(3)
    expect(form.busy.value).toBe(false)
    expect(form.error.value).toBe('')
    expect(form.keepExpiry.value).toBe(false)
    expect(form.days.value).toBe('   ')
  })

  it('sends no address list when the box is blank, and splits commas and spaces', async () => {
    const { form } = formOf(() => token({ ipAllow: ['10.0.0.1'] }))
    expect(form.ips.value).toBe('10.0.0.1')
    form.ips.value = '  ,  '
    apiMock.mockResolvedValueOnce({})
    await form.save()
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens/agt_1', {
      method: 'PATCH',
      body: { name: 'Claude Code', access: 'draft', ipAllow: null, siteIds: null },
    })

    form.ips.value = '203.0.113.7 198.51.100.0/24'
    apiMock.mockResolvedValueOnce({})
    await form.save()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens/agt_1', {
      method: 'PATCH',
      body: { name: 'Claude Code', access: 'draft', ipAllow: ['203.0.113.7', '198.51.100.0/24'], siteIds: null },
    })
    expect(form.ips.value).toBe('203.0.113.7 198.51.100.0/24')
    expect(form.busy.value).toBe(false)
    expect(form.error.value).toBe('')
  })

  it('reads the token when saving and leaves the typed fields as they are', async () => {
    let current: AgentTokenItem | undefined
    const created = formOf(() => current)
    expect(created.form.days.value).toBe('90')
    created.form.name.value = '  Night editor  '
    created.form.access.value = 'read'
    current = token({ id: 'agt_9', name: 'Day editor', access: 'draft' })
    apiMock.mockResolvedValueOnce({})
    await created.form.save()
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens/agt_9', {
      method: 'PATCH',
      body: { name: 'Night editor', access: 'read', ipAllow: null, siteIds: null },
    })
    expect(created.saved).toHaveBeenCalledWith('Saved "Night editor".')
    expect(created.form.name.value).toBe('  Night editor  ')
    expect(created.form.days.value).toBe('90')

    current = undefined
    apiMock.mockResolvedValueOnce({ secret: 'sbt_new' })
    await created.form.save()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens', {
      method: 'POST',
      body: { name: 'Night editor', access: 'read', ipAllow: null, expiresInDays: 90, siteIds: null },
    })
    expect(created.saved).toHaveBeenLastCalledWith('Made "Night editor".', 'sbt_new')

    let editing: AgentTokenItem | undefined = token({ id: 'agt_2', name: 'Kept' })
    const edited = formOf(() => editing)
    expect(edited.form.name.value).toBe('Kept')
    expect(edited.form.days.value).toBe('')
    editing = undefined
    edited.form.ips.value = '203.0.113.7'
    apiMock.mockResolvedValueOnce({ secret: 'sbt_open' })
    await edited.form.save()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens', {
      method: 'POST',
      body: { name: 'Kept', access: 'draft', ipAllow: ['203.0.113.7'], siteIds: null },
    })
    expect(edited.saved).toHaveBeenCalledWith('Made "Kept".', 'sbt_open')
    expect(edited.form.name.value).toBe('Kept')
    expect(edited.form.days.value).toBe('')
    expect(edited.form.busy.value).toBe(false)
    expect(edited.form.error.value).toBe('')
  })

  it('shows the server message when a save fails, and a plain line for anything else', async () => {
    const created = formOf()
    created.form.name.value = 'Night editor'
    created.form.access.value = 'read'
    created.form.days.value = '30'
    created.form.ips.value = '203.0.113.7'
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That name is already in use.'))
    await created.form.save()
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens', {
      method: 'POST',
      body: { name: 'Night editor', access: 'read', ipAllow: ['203.0.113.7'], expiresInDays: 30, siteIds: null },
    })
    expect(created.form.error.value).toBe('That name is already in use.')
    expect(created.saved).not.toHaveBeenCalled()
    expect(created.form.name.value).toBe('Night editor')
    expect(created.form.access.value).toBe('read')
    expect(created.form.days.value).toBe('30')
    expect(created.form.ips.value).toBe('203.0.113.7')
    expect(created.form.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await created.form.save()
    expect(created.form.error.value).toBe('Could not save that token.')
    expect(created.saved).not.toHaveBeenCalled()
    expect(created.form.name.value).toBe('Night editor')
    expect(created.form.busy.value).toBe(false)

    const edited = formOf(() => token())
    edited.form.keepExpiry.value = false
    edited.form.days.value = '7'
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'Sign in again.'))
    await edited.form.save()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens/agt_1', {
      method: 'PATCH',
      body: { name: 'Claude Code', access: 'draft', ipAllow: null, expiresInDays: 7, siteIds: null },
    })
    expect(edited.form.error.value).toBe('Sign in again.')
    expect(edited.saved).not.toHaveBeenCalled()
    expect(edited.form.days.value).toBe('7')
    expect(edited.form.keepExpiry.value).toBe(false)
    expect(edited.form.busy.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await edited.form.save()
    expect(edited.form.error.value).toBe('Could not save that token.')
    expect(edited.saved).not.toHaveBeenCalled()
    expect(edited.form.days.value).toBe('7')
    expect(edited.form.busy.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(4)
  })

  it('sends every site when that is chosen, and the named list when it is not', async () => {
    const open = formOf()
    expect(open.form.allSites.value).toBe(true)
    open.form.name.value = 'Laptop'
    apiMock.mockResolvedValueOnce({ secret: 'sbt_all' })
    await open.form.save()
    expect(apiMock).toHaveBeenCalledWith('/agent/tokens', {
      method: 'POST',
      body: { name: 'Laptop', access: 'draft', ipAllow: null, expiresInDays: 90, siteIds: null },
    })

    const limited = formOf()
    limited.form.name.value = 'One site'
    limited.form.allSites.value = false
    limited.form.siteIds.value = []
    await limited.form.save()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(limited.form.error.value).toBe('Pick at least one site.')
    expect(limited.saved).not.toHaveBeenCalled()

    limited.form.siteIds.value = ['site_riverside', 'site_harbour']
    apiMock.mockResolvedValueOnce({ secret: 'sbt_some' })
    await limited.form.save()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens', {
      method: 'POST',
      body: { name: 'One site', access: 'draft', ipAllow: null, expiresInDays: 90, siteIds: ['site_riverside', 'site_harbour'] },
    })

    const pinned = formOf(() => token({ siteIds: ['site_riverside'], ownerUserId: 'usr_me' }), () => ({ allowAllSites: true }))
    expect(pinned.form.allSites.value).toBe(false)
    expect(pinned.form.siteIds.value).toEqual(['site_riverside'])
    pinned.form.allSites.value = true
    apiMock.mockResolvedValueOnce({})
    await pinned.form.save()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens/agt_1', {
      method: 'PATCH',
      body: { name: 'Claude Code', access: 'draft', ipAllow: null, siteIds: null },
    })

    const theirs = formOf(() => token({ siteIds: null, ownerUserId: 'usr_other' }), () => ({ allowAllSites: false }))
    expect(theirs.form.allSites.value).toBe(true)
    apiMock.mockResolvedValueOnce({})
    await theirs.form.save()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens/agt_1', {
      method: 'PATCH',
      body: { name: 'Claude Code', access: 'draft', ipAllow: null },
    })
    theirs.form.allSites.value = false
    theirs.form.siteIds.value = ['site_harbour']
    apiMock.mockResolvedValueOnce({})
    await theirs.form.save()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens/agt_1', {
      method: 'PATCH',
      body: { name: 'Claude Code', access: 'draft', ipAllow: null, siteIds: ['site_harbour'] },
    })

    const operatorOwned = formOf(() => token({ siteIds: ['site_riverside'], ownerUserId: 'usr_ops', ownerIsOperator: true }), () => ({ allowAllSites: true }))
    operatorOwned.form.allSites.value = true
    apiMock.mockResolvedValueOnce({})
    await operatorOwned.form.save()
    expect(apiMock).toHaveBeenLastCalledWith('/agent/tokens/agt_1', {
      method: 'PATCH',
      body: { name: 'Claude Code', access: 'draft', ipAllow: null, siteIds: null },
    })
  })

  it('names every site, or all of yours, in the sentence a person reads before saving', () => {
    expect(tokenWorksOn(null)).toBe('All your sites')
    expect(tokenWorksOn(null, [], false)).toBe('All sites its owner can open')
    expect(tokenWorksOn(['site_a', 'site_b'], [{ id: 'site_a', name: 'Riverside' }])).toBe('Riverside, site_b')
    expect(tokenReachSentence({ allSites: true, siteNames: [] })).toContain('all your sites')
    expect(tokenReachSentence({ allSites: true, siteNames: [], own: false })).toContain('its owner can open')
    expect(tokenReachSentence({ allSites: false, siteNames: ['Riverside'] })).toBe('This token will work only on Riverside. It will not follow a site you join later.')
    expect(tokenReachSentence({ allSites: false, siteNames: [] })).toContain('Pick at least one site')
  })
})
