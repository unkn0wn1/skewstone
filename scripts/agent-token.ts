#!/usr/bin/env tsx
// Make, list, revoke and pause agent tokens from the command line. Settings, Agents does the same in the app; this script is for operators and scripts.
// The secret is printed once. Only its hash is stored. See docs/agent-gateway.md.
//
//   npx tsx scripts/agent-token.ts presets
//   npx tsx scripts/agent-token.ts create --name "Claude, emergencies" --preset takedown [--admin you@example.org] [--days 30] [--never] [--ip 203.0.113.0/24]
//   npx tsx scripts/agent-token.ts create --name "Claude, copy" --access draft --rules rules.json
//   npx tsx scripts/agent-token.ts list
//   npx tsx scripts/agent-token.ts revoke agt_...
//   npx tsx scripts/agent-token.ts pause-all | resume-all
//
//   SITEBUILDER_DB_PATH   data-root hint and pre-move path (default .data/sitebuilder.db), not the live database
//   --site <slug-or-id>   which site to act on when the install has more than one
import { readFileSync } from 'node:fs'
import { actorFor } from '../server/services/multisite/principal'
import { can } from '../shared/roles'
import type { ActingAs } from '../server/services/context'
import { createAgentToken, listAgentTokens, revokeAgentToken, setAgentsPaused } from '../server/services/agent/tokens'
import { RULE_PRESETS, presetByKey } from '../shared/agent/presets'
import type { PoolSite } from '../server/services/site-pool'
import { openInstallForScript, openV2Runtime } from './republish'
import { selectOneSite } from './republish-sites'

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const fail = (msg: string): never => {
  console.error(msg)
  return process.exit(2)
}

process.on('uncaughtException', (e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
})

const command = process.argv[2]
if (command === 'presets') {
  for (const p of RULE_PRESETS) console.log(`${p.key.padEnd(12)} ${p.label}: ${p.description}`)
  process.exit(0)
}
if (!command || !['create', 'list', 'revoke', 'pause-all', 'resume-all'].includes(command)) fail('Usage: agent-token.ts presets | create | list | revoke <id> | pause-all | resume-all [--site <slug-or-id>]')

let opened: ReturnType<typeof openInstallForScript>
try {
  opened = openInstallForScript()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(2)
}
process.on('exit', () => {
  try { handle?.pool.closeAll() } catch { /* already closed */ }
  try { opened.install.close() } catch { /* already closed */ }
})
let site: PoolSite
try {
  site = selectOneSite(opened.sites, arg('--site') ?? null)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(2)
}
let handle: ReturnType<typeof openV2Runtime> | undefined
try {
  handle = openV2Runtime(opened.install, opened.dataRoot, site)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(2)
}
const ctx = handle.runtime.ctx()

const adminEmail = (arg('--admin') ?? process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org').toLowerCase()
const identity = opened.install.prepare('SELECT id FROM identities WHERE email = ?').get(adminEmail) as { id: string } | undefined
const adminActor = identity ? actorFor(ctx, identity.id) : null
if (!adminActor || !can(adminActor, 'users.manage')) fail(`No admin with the email ${adminEmail}. Pass --admin you@example.org.`)
const admin: ActingAs = adminActor!

if (command === 'create') {
  const name = arg('--name') ?? fail('Give --name "Claude, emergencies".')
  const presetKey = arg('--preset')
  const preset = presetKey ? (presetByKey(presetKey) ?? fail(`No preset "${presetKey}". Run: agent-token.ts presets`)) : null
  const rules = arg('--rules') ? JSON.parse(readFileSync(arg('--rules')!, 'utf8')) : (preset?.rules ?? [])
  const access = (arg('--access') ?? preset?.access ?? 'draft') as 'read' | 'draft'
  const days = arg('--days')
  const never = process.argv.includes('--never')
  if (never && days) fail('Pass --days or --never, not both. Leaving both out is 90 days.')
  if (days !== undefined && (!/^\d+$/.test(days) || Number(days) < 1)) fail('--days needs a whole number of days, at least 1.')
  const ip = arg('--ip')
  const { token, secret } = createAgentToken(ctx, admin, {
    name: name as string,
    access,
    rules,
    ...(never ? { expiresAt: null } : days ? { expiresInDays: Number(days) } : {}),
    ipAllow: ip ? ip.split(',') : null,
  })
  console.log(`Token "${token.name}" (${token.id}) made for ${adminEmail}. Access: ${token.access}. Rules: ${token.rules.length}. Expires: ${token.expiresAt ?? 'does not expire'}.`)
  console.log('Copy the secret now. It is not stored and cannot be shown again:\n')
  console.log(secret)
  console.log('\nIt acts as that admin, with that admin\'s access, narrowed only by any deny rules. Revoke it any time: agent-token.ts revoke ' + token.id)
} else if (command === 'list') {
  for (const t of listAgentTokens(ctx, admin)) {
    console.log(`${t.id}  ${t.status.padEnd(8)} ${t.access.padEnd(6)} ${t.prefix}…  ${t.name}  (expires ${t.expiresAt ?? 'never'}, last used ${t.lastUsedAt ?? 'never'})`)
  }
} else if (command === 'revoke') {
  const id = process.argv[3] ?? fail('Give the token id.')
  console.log(`Revoked ${revokeAgentToken(ctx, admin, id as string).name}.`)
} else {
  setAgentsPaused(ctx, admin, command === 'pause-all')
  console.log(command === 'pause-all' ? 'All agent access is paused.' : 'Agent access is resumed.')
}
