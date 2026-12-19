// Seed a local install: the first site under sites/<id>/, its first admin, site parts and a draft home page.
// Safe to run twice. Usage: npm run seed
//   SITEBUILDER_DB_PATH   used only to find the data directory (default .data/sitebuilder.db). No sitebuilder.db is created.
//   SITEBUILDER_SITES_DATA_ROOT  data directory when set
//   SEED_SITE_NAME        site name (default "Example charity")
//   SEED_ADMIN_EMAIL      first admin's email (default admin@example.org)
//   SEED_ADMIN_PASSWORD   first admin's password; if unset a random one is printed once
//   SEED_SAMPLE_PAGES     set to 1 to also add the Winter appeal demo page
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { hashPassword } from '../server/services/auth'
import { openInstallDb } from '../server/services/multisite/phase1'
import { loadMigrationsFromDir } from '../server/db/migrations-fs'
import { pages, siteParts } from '../server/db/schema'
import type { ActingAs, ServiceCtx } from '../server/services/context'
import { actorFor } from '../server/services/multisite/principal'
import { setMultisite } from '../server/services/multisite/state'
import { addMember, provisionSite } from '../server/services/multisite/sites'
import { activeSites, SitePool } from '../server/services/site-pool'
import { applyPageOps, createPage } from '../server/services/pages'
import { createEmbed, listEmbeds } from '../server/services/site'
import { createSitePart, publishUntouchedStarterPart } from '../server/services/site-parts'
import { CallToAction, Hero, Quote } from '../shared/blocks/library'
import { richTextFromParagraphs } from '../shared/richtext'

const hinted = process.env.SITEBUILDER_DB_PATH ?? '.data/sitebuilder.db'
const dataRoot = process.env.SITEBUILDER_SITES_DATA_ROOT ?? (hinted === ':memory:' ? '.data' : dirname(hinted))
const hintedFile = hinted === ':memory:' ? '.data/sitebuilder.db' : hinted
const installPath = process.env.SITEBUILDER_INSTALL_DB ?? join(dirname(hintedFile), 'install.db')
if (installPath !== ':memory:') mkdirSync(dirname(installPath), { recursive: true })
const files = loadMigrationsFromDir()
const install = openInstallDb(installPath)
const pool = new SitePool({
  cap: 4,
  dataRoot,
  install,
  migrations: () => files,
  opened: () => null,
  hasPendingJobs: () => false,
})
setMultisite({ install, pool, dataRoot, rootDomain: process.env.SITEBUILDER_SITES_ROOT_DOMAIN ?? null })
const now = () => new Date()
const log = (msg: string) => console.log(`seed: ${msg}`)
const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@example.org').toLowerCase()
const siteName = process.env.SEED_SITE_NAME ?? 'Example charity'

let adminId = (install.prepare('SELECT id FROM identities WHERE email = ?').get(email) as { id: string } | undefined)?.id
if (!adminId) {
  const password = process.env.SEED_ADMIN_PASSWORD ?? randomBytes(12).toString('base64url')
  adminId = `usr_${randomBytes(16).toString('hex')}`
  install
    .prepare("INSERT INTO identities (id, email, name, password_hash, status, platform_operator, created_at, last_login_at) VALUES (?, ?, 'Admin', ?, 'active', 1, ?, NULL)")
    .run(adminId, email, hashPassword(password), now().toISOString())
  log(`created admin ${email}`)
  if (!process.env.SEED_ADMIN_PASSWORD) log(`generated password (shown once, change it after signing in): ${password}`)
} else {
  log(`admin ${email} already exists`)
}

const live = activeSites(install)
if (live.length === 0) {
  const made = provisionSite(install, pool, dataRoot, { name: siteName, adminIdentityId: adminId }, { now })
  log(`created site ${made.slug} at sites/${made.siteId}/`)
} else if (!install.prepare("SELECT 1 FROM memberships WHERE identity_id = ? AND site_id = ? AND status = 'active'").get(adminId, live[0]!.id)) {
  addMember(install, pool, live[0]!.id, adminId, 'admin', { now })
}

const site = activeSites(install)[0]
if (!site) throw new Error('seed: no site')
const ctx: ServiceCtx = pool.get(site).ctx(now)
const actor: ActingAs = actorFor(ctx, adminId)!

const haveParts = new Map(ctx.db.select({ key: siteParts.key, id: siteParts.id }).from(siteParts).all().map((p) => [p.key, p.id]))
const STARTER_PARTS = [['header', 'header', 'Header', true], ['footer', 'footer', 'Footer', true], ['menu', 'main', 'Main menu', true], ['banner', 'banner', 'Banner', false]] as const
for (const [kind, key, label, livePart] of STARTER_PARTS) {
  const existing = haveParts.get(key)
  if (!existing) {
    createSitePart(ctx, kind, key, label, actor, { live: livePart })
    log(`added site part ${label}${livePart ? ' (live)' : ''}`)
  } else if (livePart && publishUntouchedStarterPart(ctx, existing)) {
    log(`made the untouched starter ${label} live`)
  }
}

if (!ctx.db.select({ id: pages.id }).from(pages).where(eq(pages.slug, '')).get()) {
  const { page } = createPage(ctx, actor, { title: 'Home', template: 'home', slug: '' })
  applyPageOps(ctx, actor, page.id, page.draftRevision, [
    { op: 'add_block', block: { type: 'Hero', props: { heading: siteName.slice(0, 80), subheading: 'Change this text, then publish.', layout: 'text' } } },
  ])
  log('added draft Home page')
}

if (process.env.SEED_SAMPLE_PAGES === '1' && !listEmbeds(ctx).some((e) => e.provider === 'virtuous')) {
  createEmbed(ctx, actor, { provider: 'virtuous', name: 'Example donation form', config: { formId: 'example-form' } })
  log('added sample Virtuous embed')
}

if (process.env.SEED_SAMPLE_PAGES === '1' && !ctx.db.select({ id: pages.id }).from(pages).where(eq(pages.slug, 'winter-appeal')).get()) {
  const { page } = createPage(ctx, actor, { title: 'Winter appeal', template: 'campaign', slug: 'winter-appeal' })
  applyPageOps(ctx, actor, page.id, page.draftRevision, [
    { op: 'add_block', block: { type: 'Hero', props: { ...Hero.sample, heading: 'Keep them warm this winter', subheading: 'Your gift pays for blankets, food and treatment.' } } },
    { op: 'add_block', block: { type: 'RichText', props: { content: richTextFromParagraphs(['Every night this winter, injured street animals need a warm, safe place to recover. A gift of any size helps us keep the hospital open.']) } } },
    { op: 'add_block', block: { type: 'Quote', props: { ...Quote.sample } } },
    { op: 'add_block', block: { type: 'CallToAction', props: { ...CallToAction.sample } } },
  ])
  log('added sample page Winter appeal')
}

const siteFile = pool.get(site).paths.db
pool.closeAll()
install.close()
log(`done (${siteFile})`)
