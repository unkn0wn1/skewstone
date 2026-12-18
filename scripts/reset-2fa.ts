#!/usr/bin/env tsx
// Turn off two-factor sign-in for one person. For an operator who is locked out of the builder.
//
//   npm run reset-2fa -- someone@example.org
//
// Clears the encrypted secret on the install.db identity. Prints the email only.
// SITEBUILDER_DB_PATH finds the data directory (default .data/sitebuilder.db). It is the
// pre-move path, not the live database. The site is opened from sites/<id>/.
import { resetTwoFactorByEmail } from '../server/services/two-factor'
import { openInstallForScript, openV2Runtime } from './republish'

const emailArg = process.argv[2]
if (typeof emailArg !== 'string' || !emailArg.includes('@')) {
  console.error('Usage: npm run reset-2fa -- <email>')
  process.exit(1)
}
const email = emailArg

let opened: ReturnType<typeof openInstallForScript>
try {
  opened = openInstallForScript()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
const site = opened.sites.find((row) => row.status === 'active')
if (!site) {
  opened.install.close()
  console.error('This install has no site yet.')
  process.exit(1)
}
let handle: ReturnType<typeof openV2Runtime>
try {
  handle = openV2Runtime(opened.install, opened.dataRoot, site)
} catch (error) {
  opened.install.close()
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
let cleared = false
try {
  cleared = resetTwoFactorByEmail(handle.runtime.ctx(), email)
} finally {
  handle.pool.closeAll()
  opened.install.close()
}
if (!cleared) {
  console.error(`No account for ${email}.`)
  process.exit(1)
}
console.log(`Two-factor sign-in is off for ${email.trim().toLowerCase()}.`)
