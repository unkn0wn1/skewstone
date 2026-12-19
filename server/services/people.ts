// People across the install. Reads identities and memberships. No permission checks: policy decides.
import { ROLES, type Role } from '../../shared/roles'
import {
  clearTotp,
  deleteMembership,
  disableMembership,
  findIdentity,
  findMembership,
  findSiteNamed,
  identityName,
  listIdentities,
  countActiveOperators,
  listActiveSiteIds,
  listMemberships,
  listMembershipsFor,
  listSitesNamed,
  pauseTokensOwnedBy,
  restoreMembership,
  setIdentityStatus,
  setOperatorFlag,
  upsertMembership,
  type IdentityRow,
  type MembershipRow,
} from '../repos/identities'
import { installDb } from '../repos/install-link'
import { audit } from './audit'
import { revokeAllSessions } from './auth'
import type { ActingAs, ServiceCtx } from './context'
import { AppError, notFound } from './errors'
import { ensurePerson } from './multisite/sites'
import { useMultisite } from './multisite/state'
import { peopleAffordances } from './policy/affordances'
import { callerAdminSites } from './policy/people-rules'
import { cutToPin, tokenSitePin } from './token-pin'
import { totpEnabledFlag } from './two-factor'
import type { Principal } from './agent/principal'

export interface MembershipView {
  siteId: string
  slug: string
  name: string
  role: Exclude<Role, 'none'> | 'none'
  status: 'none' | 'invited' | 'active' | 'removed'
  disabledBy: string | null
  disabledByName: string | null
  disabledAt: string | null
}

export interface PersonView {
  id: string
  email: string
  name: string
  status: IdentityRow['status']
  lastLoginAt: string | null
  totpEnabled: boolean
  isOperator: boolean
  memberships: MembershipView[]
}

function installOf(ctx: ServiceCtx) {
  return installDb(ctx.db)
}

function siteRole(role: Role | undefined): Exclude<Role, 'none'> | undefined {
  return role && (ROLES as readonly string[]).includes(role) ? (role as Exclude<Role, 'none'>) : undefined
}

function membershipView(ctx: ServiceCtx, row: MembershipRow): MembershipView {
  const site = findSiteNamed(installOf(ctx), row.siteId)
  return {
    siteId: row.siteId,
    slug: site?.slug ?? row.siteId,
    name: site?.name ?? row.siteId,
    role: row.role,
    status: row.status,
    disabledBy: row.disabledBy,
    disabledByName: row.disabledBy ? identityName(installOf(ctx), row.disabledBy) : null,
    disabledAt: row.disabledAt,
  }
}

function personView(ctx: ServiceCtx, person: IdentityRow, memberships: MembershipRow[]): PersonView {
  return {
    id: person.id,
    email: person.email,
    name: person.name,
    status: person.status,
    lastLoginAt: person.lastLoginAt,
    totpEnabled: totpEnabledFlag(person.totp),
    isOperator: person.platformOperator,
    memberships: memberships.map((row) => membershipView(ctx, row)),
  }
}

function visibleSites(ctx: ServiceCtx, principal: Principal): string[] | 'all' {
  const admin = callerAdminSites(principal, ctx)
  const pin = tokenSitePin(ctx, principal)
  if (admin === 'all') return pin ?? 'all'
  return pin ? admin.filter((id) => pin.includes(id)) : admin
}

export function listPeopleFor(ctx: ServiceCtx, principal: Principal, siteId?: string) {
  const visible = visibleSites(ctx, principal)
  if (siteId && visible !== 'all' && !visible.includes(siteId)) return { people: [], sites: [] }
  const listed = listPeople(ctx, visible, siteId)
  const sites = visible === 'all' ? listed.sites : cutToPin(listed.sites, visible)
  return {
    sites,
    people: listed.people.map((person) => withAffordances(ctx, principal, person)),
  }
}

function sitesFor(ctx: ServiceCtx, visible: string[] | 'all'): { id: string; slug: string; name: string }[] {
  const listed = listSitesNamed(installOf(ctx)).map(({ id, slug, name }) => ({ id, slug, name }))
  return visible === 'all' ? listed : cutToPin(listed, visible)
}

function withAffordances(ctx: ServiceCtx, principal: Principal, person: PersonView) {
  const install = installOf(ctx)
  const operators = countActiveOperators(install)
  const admin = callerAdminSites(principal, ctx)
  const otherSite = admin !== 'all' && listActiveSiteIds(install, person.id).some((id) => !admin.includes(id))
  return { ...person, affordances: peopleAffordances(principal.actor, person, operators, otherSite) }
}

/** One person, with the same site cut as list_people. Hidden people look missing. */
export function getPersonFor(ctx: ServiceCtx, principal: Principal, identityId: string) {
  const visible = visibleSites(ctx, principal)
  const person = findIdentity(installOf(ctx), identityId)
  if (!person) throw notFound('That person')
  const memberships = listMembershipsFor(installOf(ctx), person.id).filter((row) => visible === 'all' || visible.includes(row.siteId))
  if (visible !== 'all' && memberships.length === 0) throw notFound('That person')
  return { person: withAffordances(ctx, principal, personView(ctx, person, memberships)), sites: sitesFor(ctx, visible) }
}

export function listPeople(ctx: ServiceCtx, visibleSiteIds: string[] | 'all', siteId?: string): { people: PersonView[]; sites: { id: string; slug: string; name: string }[] } {
  const install = installOf(ctx)
  const sites = listSitesNamed(install).filter((site) => visibleSiteIds === 'all' || visibleSiteIds.includes(site.id))
  const allowed = new Set((siteId ? sites.filter((site) => site.id === siteId) : sites).map((site) => site.id))
  const memberships = listMemberships(install).filter((row) => allowed.has(row.siteId))
  const byPerson = new Map<string, MembershipRow[]>()
  for (const row of memberships) {
    const list = byPerson.get(row.identityId) ?? []
    list.push(row)
    byPerson.set(row.identityId, list)
  }
  const people = listIdentities(install)
    .filter((person) => (visibleSiteIds === 'all' && !siteId) || byPerson.has(person.id))
    .map((person) => personView(ctx, person, byPerson.get(person.id) ?? []))
  return { people, sites: sites.map(({ id, slug, name }) => ({ id, slug, name })) }
}

function project(ctx: ServiceCtx, identityId: string, siteId: string): void {
  const ms = useMultisite()
  const person = findIdentity(installOf(ctx), identityId)
  const site = findSiteNamed(installOf(ctx), siteId)
  if (!ms || !person || !site || site.status === 'archived') return
  const rt = ms.pool.get({ id: site.id, slug: site.slug, storageRef: site.storageRef, status: site.status as 'active' })
  ensurePerson(rt.ctx(ctx.now), { id: person.id, email: person.email, name: person.name, status: person.status === 'deactivated' ? 'deactivated' : person.status })
}

export function changeMembership(ctx: ServiceCtx, actor: ActingAs, input: {
  identity_id: string
  site_id: string
  role?: Role
  status?: 'active' | 'removed'
  is_operator?: boolean
  override_site_disable?: boolean
}): PersonView {
  const install = installOf(ctx)
  const person = findIdentity(install, input.identity_id)
  if (!person) throw notFound('That person')
  const site = findSiteNamed(install, input.site_id)
  if (!site || site.status === 'deleted') throw notFound('That site')
  if (site.status === 'archived') throw new AppError('invalid_state', 'That site is archived.')
  if (input.is_operator !== undefined) setOperatorFlag(install, person.id, input.is_operator)
  const namedRole = siteRole(input.role)
  if (input.role && !namedRole) deleteMembership(install, person.id, input.site_id)
  else if (input.status === 'removed') {
    if (!findMembership(install, person.id, input.site_id)) throw notFound('That membership')
    disableMembership(install, person.id, input.site_id, actor.id, ctx.now().toISOString())
  } else if (namedRole || input.status === 'active') {
    const current = findMembership(install, person.id, input.site_id)
    const role = namedRole ?? current?.role
    if (!role) throw new AppError('invalid_state', 'This person has no role on this site yet. Give them one first.')
    if (!current) upsertMembership(install, { identityId: person.id, siteId: input.site_id, role, status: 'active', invitedBy: actor.id, createdAt: ctx.now().toISOString() })
    else restoreMembership(install, person.id, input.site_id, role)
    project(ctx, person.id, input.site_id)
  }
  if (input.is_operator === false && namedRole) {
    audit(ctx, actor, 'user.operator_cleared', { type: 'user', id: person.id }, { via: 'update_membership', role: input.role, siteId: input.site_id })
  } else {
    audit(ctx, actor, 'user.updated', { type: 'user', id: person.id }, { siteId: input.site_id, role: input.role, status: input.status, isOperator: input.is_operator })
    if (input.is_operator !== undefined) audit(ctx, actor, input.is_operator ? 'user.operator_granted' : 'user.operator_cleared', { type: 'user', id: person.id }, { via: 'update_membership' })
  }
  const next = findIdentity(install, person.id)!
  return personView(ctx, next, listMembershipsFor(install, person.id))
}

export function deactivateAccount(ctx: ServiceCtx, actor: ActingAs, identityId: string): PersonView {
  const install = installOf(ctx)
  const person = findIdentity(install, identityId)
  if (!person) throw notFound('That person')
  setIdentityStatus(install, identityId, 'deactivated')
  revokeAllSessions(ctx, identityId)
  pauseTokensOwnedBy(install, identityId, `Paused because the account was deactivated at ${ctx.now().toISOString()}.`)
  audit(ctx, actor, 'user.deactivated', { type: 'user', id: identityId })
  return personView(ctx, findIdentity(install, identityId)!, listMembershipsFor(install, identityId))
}

export function reactivateAccount(ctx: ServiceCtx, actor: ActingAs, identityId: string): PersonView {
  const install = installOf(ctx)
  const person = findIdentity(install, identityId)
  if (!person) throw notFound('That person')
  setIdentityStatus(install, identityId, 'active')
  audit(ctx, actor, 'user.reactivated', { type: 'user', id: identityId })
  return personView(ctx, findIdentity(install, identityId)!, listMembershipsFor(install, identityId))
}

export function resetPersonTotp(ctx: ServiceCtx, actor: ActingAs, identityId: string): void {
  const person = findIdentity(installOf(ctx), identityId)
  if (!person) throw notFound('That person')
  clearTotp(installOf(ctx), identityId)
  audit(ctx, actor, 'auth.totp_reset', { type: 'user', id: identityId })
}
