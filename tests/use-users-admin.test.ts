import { watch, type Ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from '../app/utils/api'
import { useUsersAdmin, type UserItem } from '../app/composables/useUsersAdmin'

vi.mock('../app/utils/api', async () => {
  const actual = await vi.importActual<typeof import('../app/utils/api')>('../app/utils/api')
  return { ...actual, api: vi.fn() }
})

const apiMock = vi.mocked(api)

function user(over: Partial<UserItem> = {}): UserItem {
  return {
    id: 'usr_1',
    email: 'ada@example.org',
    name: 'Ada',
    role: 'designer',
    isOperator: false,
    status: 'active',
    lastLoginAt: null,
    affordances: { changeRole: true, resetTotp: false, deactivate: true },
    ...over,
  }
}

const ada = user()
const grace = user({ id: 'usr_2', email: 'grace@example.org', name: 'Grace', role: 'publisher' })

async function errorWhile(error: Ref<string>, run: () => Promise<void>): Promise<string[]> {
  const seen: string[] = []
  const stop = watch(error, (value) => { seen.push(value) }, { flush: 'sync' })
  try {
    await run()
  } finally {
    stop()
  }
  return seen
}

const already = 'They already have an account, so they can sign in and open this site now.'
const sendLink = 'Invited. Send them the link below (it works once, for 7 days).'
const noMail = 'Invited, but this install cannot send email, so none was sent. Send them the link below yourself (it works once, for 7 days).'
const emailed = 'Invite sent. They will get an email with a link to set up their account.'

afterEach(() => {
  apiMock.mockReset()
})

describe('useUsersAdmin', () => {
  it('loads users, and clears an earlier error while it waits', async () => {
    let resolveLoad: (value: { items: UserItem[] }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveLoad = resolve }))
    const screen = useUsersAdmin()
    expect(screen.loading.value).toBe(true)
    expect(screen.items.value).toEqual([])
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.inviting.value).toBe(false)
    expect(screen.inviteName.value).toBe('')
    expect(screen.inviteEmail.value).toBe('')
    expect(screen.inviteRole.value).toBe('designer')
    expect(screen.inviteLink.value).toBe('')

    screen.error.value = 'Earlier problem.'
    screen.saved.value = 'Kept.'
    screen.items.value = [grace]
    const pending = screen.load()
    expect(screen.loading.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('Kept.')
    expect(screen.items.value).toEqual([grace])
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/users')

    resolveLoad({ items: [ada, grace] })
    await pending
    expect(screen.items.value).toEqual([ada, grace])
    expect(screen.loading.value).toBe(false)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('Kept.')
  })

  it('shows the server message when loading fails, and a plain line for anything else', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(500, 'internal', 'Users are down.'))
    const screen = useUsersAdmin()
    screen.items.value = [ada]
    screen.saved.value = 'Kept.'
    await screen.load()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/users')
    expect(screen.error.value).toBe('Users are down.')
    expect(screen.items.value).toEqual([ada])
    expect(screen.saved.value).toBe('Kept.')
    expect(screen.loading.value).toBe(false)

    apiMock.mockResolvedValueOnce({ items: [grace] })
    await screen.load()
    expect(screen.items.value).toEqual([grace])
    expect(screen.error.value).toBe('')

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.load()
    expect(screen.error.value).toBe('Could not load users.')
    expect(screen.items.value).toEqual([grace])
    expect(screen.loading.value).toBe(false)
    expect(screen.saved.value).toBe('Kept.')
  })

  it('does not invite until the name and the email have text', async () => {
    const screen = useUsersAdmin()
    screen.error.value = 'keep'
    screen.saved.value = 'kept'
    screen.inviteRole.value = 'admin'
    screen.inviteName.value = '   '
    screen.inviteEmail.value = 'ada@example.org'
    await screen.invite()
    screen.inviteName.value = 'Ada'
    screen.inviteEmail.value = '  '
    await screen.invite()
    screen.inviteName.value = ''
    screen.inviteEmail.value = ''
    await screen.invite()
    expect(apiMock).not.toHaveBeenCalled()
    expect(screen.error.value).toBe('keep')
    expect(screen.saved.value).toBe('kept')
    expect(screen.inviting.value).toBe(false)
    expect(screen.inviteRole.value).toBe('admin')
    expect(screen.inviteLink.value).toBe('')
  })

  it('posts the trimmed invite, stores the link, and reloads the list', async () => {
    let resolvePost: (value: { inviteUrl: string }) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePost = resolve }))
    apiMock.mockResolvedValueOnce({ items: [ada] })
    const screen = useUsersAdmin()
    screen.loading.value = false
    screen.inviteName.value = '  Ada Lovelace  '
    screen.inviteEmail.value = '  ada@example.org  '
    screen.inviteRole.value = 'admin'
    screen.error.value = 'old'
    screen.saved.value = 'old'
    screen.inviteLink.value = 'old-link'

    const pending = screen.invite()
    expect(screen.inviting.value).toBe(true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.inviteName.value).toBe('  Ada Lovelace  ')
    expect(screen.inviteEmail.value).toBe('  ada@example.org  ')
    expect(screen.inviteRole.value).toBe('admin')
    expect(screen.inviteLink.value).toBe('old-link')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/users', {
      method: 'POST',
      body: { name: 'Ada Lovelace', email: 'ada@example.org', role: 'admin' },
    })

    resolvePost({ inviteUrl: 'https://example.org/invite#token' })
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(2, '/users')
    expect(screen.items.value).toEqual([ada])
    expect(screen.inviteLink.value).toBe('https://example.org/invite#token')
    expect(screen.inviteName.value).toBe('')
    expect(screen.inviteEmail.value).toBe('')
    expect(screen.inviteRole.value).toBe('designer')
    expect(screen.saved.value).toBe(sendLink)
    expect(screen.error.value).toBe('')
    expect(screen.inviting.value).toBe(false)
    expect(screen.loading.value).toBe(false)
  })

  it('chooses the invite message from the account, the link, and whether email can be sent', async () => {
    const screen = useUsersAdmin()
    screen.loading.value = false
    screen.inviteName.value = 'Ada'
    screen.inviteEmail.value = 'ada@example.org'

    apiMock.mockResolvedValueOnce({ existing: true, inviteUrl: 'https://example.org/in' }).mockResolvedValueOnce({ items: [] })
    await screen.invite()
    expect(screen.saved.value).toBe(already)
    expect(screen.inviteLink.value).toBe('https://example.org/in')

    screen.inviteName.value = 'Ada'
    screen.inviteEmail.value = 'ada@example.org'
    apiMock.mockResolvedValueOnce({ inviteUrl: 'https://example.org/link', emailConfigured: false }).mockResolvedValueOnce({ items: [ada] })
    await screen.invite()
    expect(screen.saved.value).toBe(noMail)
    expect(screen.inviteLink.value).toBe('https://example.org/link')

    screen.inviteName.value = 'Ada'
    screen.inviteEmail.value = 'ada@example.org'
    apiMock.mockResolvedValueOnce({ inviteUrl: 'https://example.org/link', emailConfigured: true }).mockResolvedValueOnce({ items: [] })
    await screen.invite()
    expect(screen.saved.value).toBe(sendLink)

    screen.inviteName.value = 'Ada'
    screen.inviteEmail.value = 'ada@example.org'
    apiMock.mockResolvedValueOnce({ existing: false }).mockResolvedValueOnce({ items: [] })
    await screen.invite()
    expect(screen.saved.value).toBe(emailed)
    expect(screen.inviteLink.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(8)
  })

  it('keeps the invite message when the reload fails', async () => {
    const screen = useUsersAdmin()
    screen.inviteName.value = 'Ada'
    screen.inviteEmail.value = 'ada@example.org'
    screen.inviteRole.value = 'publisher'
    screen.items.value = [grace]
    apiMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiError(503, 'unavailable', 'Users are down.'))
    await screen.invite()
    expect(apiMock).toHaveBeenNthCalledWith(1, '/users', { method: 'POST', body: { name: 'Ada', email: 'ada@example.org', role: 'publisher' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/users')
    expect(screen.saved.value).toBe(emailed)
    expect(screen.error.value).toBe('Users are down.')
    expect(screen.inviteLink.value).toBe('')
    expect(screen.inviteName.value).toBe('')
    expect(screen.inviteEmail.value).toBe('')
    expect(screen.inviteRole.value).toBe('designer')
    expect(screen.items.value).toEqual([grace])
    expect(screen.inviting.value).toBe(false)
    expect(screen.loading.value).toBe(false)
  })

  it('shows the server message when an invite fails, and a plain line for anything else', async () => {
    const screen = useUsersAdmin()
    screen.inviteName.value = 'Ada'
    screen.inviteEmail.value = 'ada@example.org'
    screen.inviteRole.value = 'admin'
    screen.inviteLink.value = 'keep-link'
    screen.items.value = [grace]
    apiMock.mockRejectedValueOnce(new ApiError(422, 'invalid', 'That email is already invited.'))
    await screen.invite()
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/users', { method: 'POST', body: { name: 'Ada', email: 'ada@example.org', role: 'admin' } })
    expect(screen.error.value).toBe('That email is already invited.')
    expect(screen.saved.value).toBe('')
    expect(screen.inviteName.value).toBe('Ada')
    expect(screen.inviteEmail.value).toBe('ada@example.org')
    expect(screen.inviteRole.value).toBe('admin')
    expect(screen.inviteLink.value).toBe('keep-link')
    expect(screen.items.value).toEqual([grace])
    expect(screen.inviting.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.invite()
    expect(screen.error.value).toBe('Could not invite that person.')
    expect(screen.inviteName.value).toBe('Ada')
    expect(screen.inviteRole.value).toBe('admin')
    expect(screen.items.value).toEqual([grace])
    expect(screen.inviting.value).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('does not change a role that is already set', async () => {
    const screen = useUsersAdmin()
    const person = user({ role: 'designer' })
    screen.items.value = [person]
    screen.error.value = 'keep'
    screen.saved.value = 'kept'
    await screen.changeRole(person, 'designer')
    expect(apiMock).not.toHaveBeenCalled()
    expect(person.role).toBe('designer')
    expect(screen.error.value).toBe('keep')
    expect(screen.saved.value).toBe('kept')
    expect(screen.items.value).toEqual([person])
  })

  it('patches the role and records it on that person', async () => {
    let resolvePatch: (value: Record<string, never>) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePatch = resolve }))
    const screen = useUsersAdmin()
    const person = user()
    screen.items.value = [person, grace]
    screen.error.value = 'old'
    screen.saved.value = 'old'

    const pending = screen.changeRole(person, 'admin')
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(person.role).toBe('designer')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/users/usr_1', { method: 'PATCH', body: { role: 'admin' } })

    resolvePatch({})
    await pending
    expect(person.role).toBe('admin')
    expect(screen.items.value).toEqual([person, grace])
    expect(screen.saved.value).toBe("Updated Ada's role.")
    expect(screen.error.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(1)
  })

  it('reloads after a role change fails, and shows the reload failure', async () => {
    const screen = useUsersAdmin()
    const person = user()
    screen.items.value = [person]
    screen.saved.value = 'old'
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'You cannot change that role.')).mockResolvedValueOnce({ items: [grace] })
    const server = await errorWhile(screen.error, () => screen.changeRole(person, 'admin'))
    expect(server).toEqual(['You cannot change that role.', ''])
    expect(apiMock).toHaveBeenNthCalledWith(1, '/users/usr_1', { method: 'PATCH', body: { role: 'admin' } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/users')
    expect(person.role).toBe('designer')
    expect(screen.items.value).toEqual([grace])
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.loading.value).toBe(false)

    screen.items.value = [person]
    apiMock.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('still offline'))
    const plain = await errorWhile(screen.error, () => screen.changeRole(person, 'publisher'))
    expect(plain).toEqual(['Could not change that role.', '', 'Could not load users.'])
    expect(apiMock).toHaveBeenNthCalledWith(3, '/users/usr_1', { method: 'PATCH', body: { role: 'publisher' } })
    expect(apiMock).toHaveBeenNthCalledWith(4, '/users')
    expect(person.role).toBe('designer')
    expect(screen.items.value).toEqual([person])
    expect(screen.error.value).toBe('Could not load users.')
    expect(screen.saved.value).toBe('')
    expect(screen.loading.value).toBe(false)
  })

  it('turns the operator flag on or off, and sends a role when one is given', async () => {
    let resolvePatch: (value: Record<string, never>) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePatch = resolve }))
    apiMock.mockResolvedValueOnce({ items: [user({ isOperator: true })] })
    const screen = useUsersAdmin()
    screen.loading.value = false
    const person = user({ name: 'Ada' })
    screen.items.value = [person]
    screen.error.value = 'old'
    screen.saved.value = 'old'

    const pending = screen.saveOperator(person, true)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.items.value).toEqual([person])
    expect(person.isOperator).toBe(false)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/users/usr_1', { method: 'PATCH', body: { isOperator: true } })

    resolvePatch({})
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(2, '/users')
    expect(screen.items.value).toEqual([user({ isOperator: true })])
    expect(screen.saved.value).toBe('Ada is now an operator.')
    expect(screen.error.value).toBe('')
    expect(screen.loading.value).toBe(false)
    expect(person.isOperator).toBe(false)

    apiMock.mockResolvedValueOnce({}).mockResolvedValueOnce({ items: [user({ role: 'publisher' })] })
    await screen.saveOperator(person, false, 'publisher')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/users/usr_1', { method: 'PATCH', body: { isOperator: false, role: 'publisher' } })
    expect(apiMock).toHaveBeenNthCalledWith(4, '/users')
    expect(screen.saved.value).toBe('Ada is no longer an operator.')
    expect(screen.items.value).toEqual([user({ role: 'publisher' })])
    expect(screen.error.value).toBe('')
    expect(screen.loading.value).toBe(false)
  })

  it('reloads after an operator change fails, and shows the reload failure', async () => {
    const screen = useUsersAdmin()
    const person = user({ isOperator: true })
    screen.items.value = [person]
    apiMock.mockRejectedValueOnce(new ApiError(409, 'conflict', 'Choose a site role first.')).mockResolvedValueOnce({ items: [ada] })
    const server = await errorWhile(screen.error, () => screen.saveOperator(person, false))
    expect(server).toEqual(['Choose a site role first.', ''])
    expect(apiMock).toHaveBeenNthCalledWith(1, '/users/usr_1', { method: 'PATCH', body: { isOperator: false } })
    expect(apiMock).toHaveBeenNthCalledWith(2, '/users')
    expect(person.isOperator).toBe(true)
    expect(screen.items.value).toEqual([ada])
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(screen.loading.value).toBe(false)

    apiMock.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('still offline'))
    const plain = await errorWhile(screen.error, () => screen.saveOperator(person, true, 'admin'))
    expect(plain).toEqual(['Could not change the operator setting.', '', 'Could not load users.'])
    expect(apiMock).toHaveBeenNthCalledWith(3, '/users/usr_1', { method: 'PATCH', body: { isOperator: true, role: 'admin' } })
    expect(apiMock).toHaveBeenNthCalledWith(4, '/users')
    expect(screen.error.value).toBe('Could not load users.')
    expect(screen.saved.value).toBe('')
    expect(person.isOperator).toBe(true)
    expect(screen.loading.value).toBe(false)
  })

  it('patches the account status and records it', async () => {
    let resolvePatch: (value: Record<string, never>) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolvePatch = resolve }))
    const screen = useUsersAdmin()
    const person = user()
    screen.items.value = [person]
    screen.error.value = 'old'
    screen.saved.value = 'old'

    const pending = screen.setStatus(person, 'deactivated')
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(person.status).toBe('active')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/users/usr_1', { method: 'PATCH', body: { status: 'deactivated' } })

    const deactivated = { ...person, status: 'deactivated' as const }
    apiMock.mockResolvedValueOnce({ items: [deactivated] })
    resolvePatch({})
    await pending
    expect(apiMock).toHaveBeenNthCalledWith(2, '/users')
    expect(screen.items.value).toEqual([deactivated])
    expect(screen.loading.value).toBe(false)
    expect(screen.saved.value).toBe('Ada is deactivated.')
    expect(screen.error.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(2)

    apiMock.mockResolvedValueOnce({})
    apiMock.mockResolvedValueOnce({ items: [person] })
    await screen.setStatus(person, 'active')
    expect(apiMock).toHaveBeenNthCalledWith(3, '/users/usr_1', { method: 'PATCH', body: { status: 'active' } })
    expect(apiMock).toHaveBeenNthCalledWith(4, '/users')
    expect(screen.items.value).toEqual([person])
    expect(screen.saved.value).toBe('Ada can sign in again.')
    expect(screen.error.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(4)
  })

  it('shows the server message when a status change fails, and a plain line for anything else', async () => {
    const screen = useUsersAdmin()
    const person = user({ status: 'active' })
    screen.items.value = [person]
    apiMock.mockRejectedValueOnce(new ApiError(403, 'forbidden', 'You cannot deactivate yourself.'))
    await screen.setStatus(person, 'deactivated')
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/users/usr_1', { method: 'PATCH', body: { status: 'deactivated' } })
    expect(screen.error.value).toBe('You cannot deactivate yourself.')
    expect(screen.saved.value).toBe('')
    expect(person.status).toBe('active')
    expect(screen.items.value).toEqual([person])

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.setStatus(person, 'deactivated')
    expect(screen.error.value).toBe('Could not update that account.')
    expect(person.status).toBe('active')
    expect(screen.items.value).toEqual([person])
    expect(apiMock).toHaveBeenCalledTimes(2)
  })

  it('turns two-factor sign-in off', async () => {
    let resolveReset: (value: Record<string, never>) => void = () => {}
    apiMock.mockReturnValueOnce(new Promise((resolve) => { resolveReset = resolve }))
    const screen = useUsersAdmin()
    const person = user({ totpEnabled: true })
    screen.items.value = [person]
    screen.error.value = 'old'
    screen.saved.value = 'old'

    const pending = screen.resetTotp(person)
    expect(screen.error.value).toBe('')
    expect(screen.saved.value).toBe('')
    expect(person.totpEnabled).toBe(true)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/users/usr_1/totp/reset', { method: 'POST', body: {} })

    resolveReset({})
    await pending
    expect(person.totpEnabled).toBe(false)
    expect(screen.items.value).toEqual([person])
    expect(screen.saved.value).toBe('Two-factor sign-in is off for Ada.')
    expect(screen.error.value).toBe('')
    expect(apiMock).toHaveBeenCalledTimes(1)
  })

  it('shows the server message when a two-factor reset fails, and a plain line for anything else', async () => {
    const screen = useUsersAdmin()
    const person = user({ totpEnabled: true })
    screen.items.value = [person]
    apiMock.mockRejectedValueOnce(new ApiError(404, 'not_found', 'That person is gone.'))
    await screen.resetTotp(person)
    expect(apiMock).toHaveBeenCalledTimes(1)
    expect(apiMock).toHaveBeenCalledWith('/users/usr_1/totp/reset', { method: 'POST', body: {} })
    expect(screen.error.value).toBe('That person is gone.')
    expect(screen.saved.value).toBe('')
    expect(person.totpEnabled).toBe(true)
    expect(screen.items.value).toEqual([person])

    apiMock.mockRejectedValueOnce(new Error('offline'))
    await screen.resetTotp(person)
    expect(screen.error.value).toBe('Could not reset two-factor sign-in.')
    expect(person.totpEnabled).toBe(true)
    expect(screen.items.value).toEqual([person])
    expect(apiMock).toHaveBeenCalledTimes(2)
  })
})
