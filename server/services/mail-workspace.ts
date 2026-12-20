// Optional Google Workspace hosted-domain limit for mail OAuth.
import { AppError } from './errors'

const DOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

/** Empty or blank clears the limit. A leading @ is ignored. */
export function parseWorkspaceDomain(raw: string | null | undefined): string | null {
  if (raw == null) return null
  const value = raw.trim().toLowerCase().replace(/^@/, '')
  if (!value) return null
  if (!DOMAIN.test(value) || value.length > 253) {
    throw new AppError('validation_failed', 'Use a Workspace domain, like example.org.', [{ path: 'googleWorkspaceDomain', message: 'Not a domain name.' }])
  }
  return value
}

export function emailInWorkspaceDomain(email: string, domain: string): boolean {
  return email.trim().toLowerCase().endsWith(`@${domain}`)
}

export function assertWorkspaceAccount(email: string, domain: string | null, where: string): void {
  if (!domain) return
  if (emailInWorkspaceDomain(email, domain)) return
  throw new AppError('validation_failed', `That Google account is not in ${domain}. Connect an account on that Workspace domain, or clear the domain in ${where}.`)
}
