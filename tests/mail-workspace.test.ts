import { describe, expect, it } from 'vitest'
import { AppError } from '../server/services/errors'
import { assertWorkspaceAccount, emailInWorkspaceDomain, parseWorkspaceDomain } from '../server/services/mail-workspace'

describe('mail workspace domain', () => {
  it('clears a blank value, strips a leading @, and lowercases', () => {
    expect(parseWorkspaceDomain(null)).toBeNull()
    expect(parseWorkspaceDomain('')).toBeNull()
    expect(parseWorkspaceDomain('  ')).toBeNull()
    expect(parseWorkspaceDomain('@Example.ORG')).toBe('example.org')
    expect(parseWorkspaceDomain('mail.example.org')).toBe('mail.example.org')
  })

  it('rejects a value that is not a domain', () => {
    expect(() => parseWorkspaceDomain('not a domain')).toThrow(AppError)
    expect(() => parseWorkspaceDomain('localhost')).toThrow(/Workspace domain/)
    expect(() => parseWorkspaceDomain('example')).toThrow(AppError)
  })

  it('matches only an address on that domain', () => {
    expect(emailInWorkspaceDomain('Ada@Example.ORG', 'example.org')).toBe(true)
    expect(emailInWorkspaceDomain('ada@mail.example.org', 'example.org')).toBe(false)
    expect(emailInWorkspaceDomain('ada@example.org.evil.test', 'example.org')).toBe(false)
    expect(() => assertWorkspaceAccount('ada@other.org', 'example.org', 'Global, Mail')).toThrow(/not in example.org/)
    expect(() => assertWorkspaceAccount('ada@example.org', 'example.org', 'Global, Mail')).not.toThrow()
    expect(() => assertWorkspaceAccount('ada@other.org', null, 'Global, Mail')).not.toThrow()
  })
})
