import type Database from 'better-sqlite3'
import { audit } from '../audit'
import type { ServiceCtx } from '../context'
import { opensEverySite, principalOnSite } from '../multisite/principal'
import { sitesFor } from '../multisite/sites'
import { loopbackHost } from './redirect'
import { issuerOrigin } from './issuer'
import { issueConnection } from './connection'
import { deleteTransaction, transactionById, type OAuthTransaction } from './store'
import { errorRedirect, successRedirect } from './outcome'

export interface ConsentSite {
  id: string
  name: string
  role: string
  marked: boolean
}

export interface ConsentView {
  clientName: string
  redirectHost: string
  loopback: boolean
  personName: string
  operator: boolean
  sites: ConsentSite[]
  choices: Array<'read' | 'draft'>
  refused: string | null
}

function choicesOf(scope: string | null): Array<'read' | 'draft'> {
  const asked = new Set((scope ?? '').split(/\s+/))
  return asked.has('draft') ? ['read', 'draft'] : ['read']
}

function load(install: Database.Database, id: string, now: Date): OAuthTransaction | null {
  const tx = transactionById(install, id)
  if (!tx || tx.expiresAt <= now.toISOString()) return null
  return tx
}

export function describeConsent(install: Database.Database, id: string, person: { id: string; name: string }, now: Date): ConsentView | null {
  const tx = load(install, id, now)
  if (!tx) return null
  const operator = opensEverySite(install, person.id)
  const allowed = principalOnSite(install, person.id, tx.siteId)
  const sites = sitesFor(install, person.id, operator).map((site) => ({
    id: site.id,
    name: site.name,
    role: site.role,
    marked: site.id === tx.siteId,
  }))
  const refused = allowed ? null : 'You cannot open the site in this address. Use an address for a site you can open.'
  return {
    clientName: tx.clientName || 'An unnamed app',
    redirectHost: tx.redirectHost,
    loopback: loopbackHost(tx.redirectHost),
    personName: person.name,
    operator,
    sites,
    choices: choicesOf(tx.scope),
    refused,
  }
}

export function denyConsent(ctx: ServiceCtx, install: Database.Database, id: string, personId: string, now: Date): string | null {
  const tx = load(install, id, now)
  const issuer = issuerOrigin()
  if (!tx || !issuer) return null
  deleteTransaction(install, id)
  const actor = principalOnSite(install, personId, tx.siteId)
  if (actor) audit(ctx, actor, 'agent.oauth.denied', { type: 'oauth_client', id: tx.clientId }, { clientHost: tx.redirectHost, via: 'oauth' })
  const outcome = errorRedirect(tx.redirectUri, 'access_denied', 'The person cancelled.', tx.state ?? undefined, issuer)
  return outcome.type === 'redirect' ? outcome.location : null
}

export function allowConsent(ctx: ServiceCtx, install: Database.Database, id: string, person: { id: string; name: string }, access: 'read' | 'draft', now: Date): string | null {
  const tx = load(install, id, now)
  const issuer = issuerOrigin()
  if (!tx || !issuer) return null
  const view = describeConsent(install, id, person, now)
  if (!view || view.refused || !view.choices.includes(access)) return null
  const actor = principalOnSite(install, person.id, tx.siteId)
  if (!actor) return null
  const code = issueConnection(ctx, install, tx, actor, access, now)
  deleteTransaction(install, id)
  return successRedirect(tx.redirectUri, code, tx.state, issuer)
}
