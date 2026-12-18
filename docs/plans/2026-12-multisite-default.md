# Plan: multisite is the only mode (v0.4.0)

**Status:** draft for the maintainer. No code in this document has been applied.
**Date:** 18 Dec 2026.
**Repo:** `/www/skewstone` on `main`. App version in `package.json` is `0.3.0`.
**Decision already made:** a single-site install is a multisite install with one site. Short addresses (`/pages`, `/api/v1/...`, `/agent/mcp`) point at the only site, or at the last site the person used.

This plan turns that decision into pull requests. It follows the code as it is, not the older ADRs where they have drifted. ADR 0021 and ADR 0025 still say site #1 never moves and that the un-prefixed aliases die in a contract step. ADR 0046 retires 0025 as a live stage list. ADR 0035 steps 3 and 6 (one authority for people, then drop the old columns) are accepted and not built. `users.role` and `users.is_operator` are already gone (`server/db/migrations/0013_access_in_install.sql`).

## How it works today

`SITEBUILDER_MULTISITE=1` is the only switch that calls `setMultisite` (`server/plugins/01.database.ts:45-63`). `useMultisite()` is null when the flag is off, and every multisite branch is skipped (`server/services/multisite/state.ts:1-28`).

Site #1 is the database the process opened (`SITEBUILDER_DB_PATH`, default `.data/sitebuilder.db`). `storage_ref = 'legacy'` means that file plus `SITEBUILDER_MEDIA_DIR` and `SITEBUILDER_SITE_ROOT` (`server/services/multisite/site-paths.ts:27-34, 75`). Other sites are `storage_ref = 'v2'` under `<dataRoot>/sites/<id>/{site.db,media,releases}` (`site-paths.ts:64-76`). On Compose those three legacy paths are three host directories (`deploy/docker-compose.yml:17-23`). The shipped nginx server block for the public site is hardcoded at `/var/lib/sitebuilder/site/current` and `/var/lib/sitebuilder/media` (`deploy/nginx.conf.template:61-64, 167`). Generated `sites.conf` skips legacy sites unless `--include-legacy` (`server/services/multisite/edge.ts:7-9, 145`).

`install.db` already exists on every install (`server/services/install-db.ts:1-3`). It holds identities, memberships, the site directory, domains, its own `sessions` and `auth_tokens`, and `agent_tokens` (`server/db/install-migrations.ts`). Roles are read from it always (`server/services/multisite/principal.ts:13-23`). Passwords, two-factor, and the session cookie are not.

With the flag off, sign-in checks `users.password_hash` and writes `sessions` in the site file (`server/services/sign-in.ts:39-59`, `server/services/auth.ts:151-162`). With the flag on, both go to `install.db` (`sign-in.ts:34-54`, `server/services/multisite/install-sessions.ts`). The cookie name is the same, so a hash that exists only on one side looks like a signed-out browser. That is why people sign in again when the flag is flipped (`docs/16-operations.md:80`).

Every start copies site #1 into `install.db` (`01.database.ts:39` → `syncLegacySite` → `syncInstallFromSite`). For an identity that already exists, that copy overwrites `name`, `password_hash`, `status`, and `last_login_at` from the site file (`phase1.ts:137-149`). It does not overwrite an existing membership or the operator flag. Unless the caller passes `skipSessions: true`, it also copies site-file sessions and **deletes install sessions for those people that are not in the site file** (`phase1.ts:166-169`). The boot call does not pass `skipSessions`. `syncPeople` does (`people-access.ts:29`). So a multisite process that has been signing people into `install.db` can drop those sessions on the next start, because the site file never received them. The new code must not prune.

Agent tokens already live in `install.db` (`install-migrations.ts:152-181`, `server/services/agent/token-store.ts`). A site file keeps a stub. `site_ids` is a JSON list or null. Moving a site's file does not change its id, so tokens keep working. What breaks is the URL: with the flag on, `/agent/mcp` is `410` even for the first site (`server/services/multisite/aliases.ts:7-12`, `server/middleware/00.agent-aliases.ts`). `docs/agent-gateway.md` matches that. `docs-site/guide/multisite.md` still says the first site keeps `/agent/mcp`. The code is the 410.

The site switcher is already hidden while fewer than two sites are listed (`app/components/builder/AppShell.vue:118`).

---

## 1. Inventory

Counts are production call sites unless the row says tests. "Branches" means an `if` on the flag, `useMultisite()`, `legacySiteId`, `storage_ref` / `storageRef`, or a read or write of site-file `users` passwords, `sessions`, or `auth_tokens` that the other mode does not do.

**Totals**

| Area | Production files | Branch points (about) |
| --- | ---: | ---: |
| Start-up and paths | 9 | 16 |
| Auth and sessions | 8 | 18 |
| People | 7 | 14 |
| Routing and addresses | 11 | 16 |
| Publish, jobs, edge | 6 | 10 |
| Backup and restore | 4 | 12 |
| Demo | 4 | 8 |
| Agent gateway | 3 | 4 |
| GUI | 6 | 10 |
| Tests and scripts | 28 test files, 4 scripts | fixtures, not product branches |
| **Production** | **58** | **~108** |

A file can sit in two areas. The union of production files that branch is **52**. The six GUI files are in `app/`. The rest are `server/`.

### Start-up and paths

| Where | What it does |
| --- | --- |
| `server/services/multisite/principal.ts:59` `multisiteEnabled` | True only when `SITEBUILDER_MULTISITE=1`. |
| `server/plugins/01.database.ts:28-44` | Opens `SITEBUILDER_DB_PATH`, opens `install.db`, runs `syncLegacySite` (sessions included). Demo mode returns at line 27 before any of this. |
| `server/plugins/01.database.ts:46-63` | If the flag is on and the legacy file has a site, builds the pool and `setMultisite` with `legacySiteId`. Otherwise multisite stays off. |
| `server/services/install-db.ts:36-40` `defaultInstallPath` | `install.db` is `SITEBUILDER_INSTALL_DB` or the file next to the site database. |
| `server/services/install-db.ts:48-52` `syncLegacySite` | Copies the site file into `install.db` only when that file has exactly one `sites` row. Returns false before setup. |
| `server/services/install-db.ts:60-69` `copyAccessBeforeDrop` | Before migration 0013, backs up both files and copies roles. Already shipped. The pattern to copy for the later column drop. |
| `server/services/install-db.ts:82-92` `openSiteWithInstall` | Opens a classic file, migrates it, copies it, links it. Used by seed, tests, restore. |
| `server/services/multisite/site-paths.ts:27-34` `legacySitePaths` | Database file as given; media and release root from env, else next to the file / the file's directory. |
| `server/services/multisite/site-paths.ts:64-77` `v2SitePaths`, `sitePaths` | `legacy` returns the env paths. `v2` returns `<dataRoot>/sites/<id>/`. Anything else throws. |
| `server/services/site-runtime.ts:15-18` `siteIdOfFile` | The one site id in a site file, or null. Two rows throw. |
| `server/services/site-runtime.ts:35-38` `runtimeFromHandle` | Builds the process runtime with **legacy** paths for whatever file was opened. |
| `server/services/site-runtime.ts:53` `legacySiteId` | Alias of `siteIdOfFile`. Not "the legacy storage site"; any single-file id. |
| `server/services/site-pool.ts:34-39` `SitePool.get` | `storage_ref = legacy` returns the process runtime. `v2` opens `sites/<id>/site.db`. |
| `server/services/site-pool.ts:89-96` `activeSites`, `siteBySlug` | Lists active sites, legacy row first. |
| `server/utils/state.ts:26-30` `tryDefaultRuntime` | The process-wide site #1 runtime. Null in demo mode and before setup. |
| `server/services/plugins/load.ts:152-154` `bootPlugins` | `legacySiteId(db)` becomes the default plugin site for calls that have no site. |
| `server/services/plugins/runtime.ts:31` `setDefaultPluginSite` | Stores that default. Site-less plugin calls mean site #1. |
| `server/plugins/04.plugins.ts:13-16` | Polls until the process database is open, then `bootPlugins`. |
| `server/db/install-migrations.ts:28` | `storage_ref` may only be `'legacy'` or `'v2'`. |

### Auth and sessions

| Where | What it does |
| --- | --- |
| `server/services/sign-in.ts:33-40` `findPerson` | Flag on: password check in `install.db`. Flag off: `users` in the site file. |
| `server/services/sign-in.ts:43-63` `openSession` | Flag on: session row in `install.db`, `last_login_at` on the identity. Flag off: `createSession` in the site file and `last_login_at` on `users`. |
| `server/services/auth.ts:151-162` `checkLogin`, `createSession` | Site-file password check and site-file session insert. |
| `server/services/auth.ts:165-177` `getSessionUser` | Resolves the cookie against site-file `sessions`. |
| `server/services/auth.ts:180-186` `revokeSession`, `revokeAllSessions` | Deletes site-file sessions, then `notifySessionsRevoked` (install sessions only if the listener was set, which is only when the flag is on). |
| `server/services/multisite/install-sessions.ts:20-53` | Install password check, install session create, install session read. |
| `server/middleware/api-auth.ts:54-72` | Flag on: cookie → install session → role on this site. Flag off: `getSessionUser` on the site file. |
| `server/middleware/api-auth.ts:66` | On a non-legacy site, writes a `users` stub so foreign keys hold. Site #1 is left alone because the copy runs the other way. |
| `server/api/v1/auth/logout.post.ts:10-12` | Flag on: delete the install session. Flag off: delete the site-file session. |
| `server/services/two-factor.ts:44-45` `activeStore` | `'identity'` when the flag is on, `'user'` when it is off. |
| `server/services/two-factor.ts:80-96` `readRaw`, `writeBoth` | Reads one store. Writes the site-file `users.totp` and, when an identity exists, `identities.totp`. |
| `server/services/two-factor.ts:110-116` `passwordHashOf` | Same split as sign-in. |
| `server/services/auth.ts:88-94` `createAuthToken` | Invite and reset tokens are inserted into the **site file**. |
| `server/services/auth.ts:117-147` `acceptInvite`, `resetPassword` | Writes the new password onto site-file `users`, then `notifyUsersChanged` copies it up. |
| `server/services/multisite/phase1.ts:106-107, 166-172` | Copies site-file sessions and unused auth tokens into `install.db`. Prunes install rows that the site file does not have, unless `skipSessions`. |
| `server/services/multisite/identity-session.ts:18-30` | Signed-in person with no role on this site. Only meaningful when `useMultisite()` is set. |
| `server/services/demo-session.ts:19` | Demo sign-in calls site-file `createSession`. |

### People

| Where | What it does |
| --- | --- |
| `server/services/multisite/phase1.ts:95-181` `syncInstallFromSite` | Mirrors the single site file into `install.db`. Forces `storage_ref = 'legacy'` on that site row (line 134). Overwrites identity fields from `users`. |
| `server/services/people-access.ts:17-29` `isClassicSite`, `syncPeople` | A missing row or `storage_ref = legacy` is a classic site. Classic sites are copied into `install.db` after a people change. `v2` returns immediately. |
| `server/services/people-access.ts:33-53` `writeAccess` | Writes operator flag and membership in `install.db`, after `syncPeople`. |
| `server/services/multisite/principal.ts:37-43` `notifyUsersChanged` | Calls `syncPeople` when the site has an install linked. |
| `server/services/multisite/sites.ts:48-58` `ensurePerson` | Inserts or updates the site-file stub (`id`, email, name, status). Password is null. |
| `server/services/multisite/sites.ts:68-81` `addMember` | Membership in `install.db`, then `ensurePerson` on that site's file (legacy or v2). |
| `server/services/multisite/refresh-person.ts:21-22` | Refreshes stubs on every membership **except** `storage_ref = legacy`. |
| `server/services/users.ts:113-123` `updateUser` | On a non-legacy site, role and status go to `updateMembership` and deactivation does not kill the install session. On site #1, `writeAccess` plus `revokeAllSessions`. Operator flag changes throw unless this is site #1 (line 115). |
| `server/services/site-admin.ts:74-78` `inviteAndNotify` | Non-legacy sites use `inviteToSite` (install.db, one-time link). Site #1 uses `inviteUser` (site file, email). |
| `server/services/multisite/invites.ts:36-94` | Creates the identity and membership in `install.db`. Accept writes `password_hash` only on the identity. |
| `server/api/v1/auth/invite/accept.post.ts:13-20` | Tries the install invite first when the flag is on, then the site-file invite. |
| `server/api/v1/auth/invite/check.post.ts:12-13` | Same split for the read-only check. |
| `server/services/auth.ts:64-83` `createUser` | Inserts a full `users` row (password included) and then `writeAccess`. Still the site #1 create path. |
| `server/db/schema.ts:24-58` | Site file still has `users.password_hash`, `users.totp`, `users.last_login_at`, `users.status`, plus `sessions` and `auth_tokens`. |

Foreign keys that still point at site-file `users` (the stub has to stay): `sessions.user_id`, `auth_tokens.user_id` (both go away with step 6), `ai_sessions.user_id` (`schema.ts:365`), `notifications.user_id` (`401`), `page_briefs.user_id` (`442`), `agent_tokens.owner_user_id` (`468`), `agent_soul_proposals.decided_by` (`547`), `plugins.installed_by` (`594`), `plugin_settings.updated_by` (`624`), `component_settings.updated_by` (`643`), `plugin_proposals.decided_by` (`664`), `preview_links.created_by` (`699`). Pages and versions use `created_by` as text without a foreign key in the lines checked. ADR 0035's stub is id, email, name. The column `status` is still read off the site row in `listUsers` (`site-admin.ts:37`).

### Routing and addresses

| Where | What it does |
| --- | --- |
| `server/plugins/00.site-routes.ts:8-13` | Wraps the h3 handler and calls `routeSiteRequest` before the router. A no-op when `useMultisite()` is null. |
| `server/services/multisite/route.ts:9-35` `routeSiteRequest` | `/api/v1/s/<slug>` and `/agent/s/<slug>` rewrite to `/api/v1` and `/agent` and set `event.context.site`. A builder path `/s/<slug>/...` rewrites to `/pages` unless the preview header is set. |
| `server/middleware/01.site.ts:16-18` | If the route plugin did not pick a site, the process default runtime (site #1, legacy paths) is used. |
| `server/services/multisite/aliases.ts:7-12` `unprefixedAgentRefusal` | With multisite on, `/agent/mcp` and `/agent/v1` are 410, pointing at `/agent/s/<legacySlug>/...`. |
| `server/middleware/00.agent-aliases.ts:6-14` | Applies that refusal. Looks up the slug of `legacySiteId`. |
| `server/middleware/00.access.ts:12` | Cloudflare Access bypass matches `/agent` and `/agent/`. It does not match `/s/<slug>/agent/...`. |
| `nuxt.config.ts:17-25` | Every page except `/login` and `/showcase` is also mounted at `/s/:site/...`. |
| `app/utils/site-scope.ts:7-22` `apiBase` | API calls from a `/s/<slug>` page go to `/api/v1/s/<slug>`. After `setDefaultSiteSlug`, site #1's plain pages do too. Sign-in, invite, password, and `GET /sites` stay unscoped. |
| `app/middleware/auth.global.ts:30-31` | A person with no legacy membership who opens `/pages` is sent to a site they can open. |
| `server/services/multisite/landing.ts:6-10` `landingSlug` | Host's site if they can open it, else the first row. `sitesFor` sorts legacy first (`sites.ts:161`). There is no last-used field. |
| `server/services/auth-me.ts:14-24` | Site list and `landing` only when `useMultisite()` is set. |
| `server/services/agent/change-screen.ts:6-12` | Change links are `/settings/agents/changes/:id` on site #1 and `/s/<slug>/...` otherwise. |
| `server/services/draft-preview.ts:28-32` `previewMediaPrefix` | Plain `/api/v1/preview/media/` when the flag is off. Slug form for every site when it is on, including site #1. |
| `server/services/site-host.ts:12-25` | Flag on: public origin is `install.db` `primary_host`, no `PUBLIC_HOST` fallback. Flag off: `sites.primary_domain`, then `PUBLIC_HOST`. |
| `server/services/multisite/domain-admin.ts:24-25, 48` | Domains screen is read-only when `ctx.siteId === legacySiteId`. Other sites are editable. |
| `app/utils/ai-access.ts:8-10` `mcpUrl` | `/agent/s/<slug>/mcp` when a slug is on the path or passed in. Otherwise `/agent/mcp`. |

### Publish, jobs, edge

| Where | What it does |
| --- | --- |
| `server/plugins/02.worker.ts:65-78` | Drains the process runtime first (site #1), schedules the install backup on that context, then `drainOtherSites` if the flag is on. |
| `server/services/worker-handlers.ts:51-66` `queueUpgradeRerendersFromProcess` | Queues an upgrade re-render for the process runtime and every other active site the pool can open. |
| `server/services/worker-handlers.ts:70-72` `drainOtherSites` | Skips `storage_ref = legacy` so site #1 is not drained twice. |
| `server/services/upgrade-rerender.ts:24-36` | One publish job per distinct site id. Does not know about paths. |
| `server/services/multisite/edge.ts:145-156` | Legacy sites are omitted unless `includeLegacy`. Their nginx root is the legacy mounts. V2 roots are `<sitesRoot>/<id>`. |
| `server/services/multisite/edge-sync.ts:13-18` | Writes `sites.conf` only when `<data>/edge` exists and the flag left a `Multisite` in place. V2 sites root defaults to `/var/lib/sitebuilder/sites`, which Compose does not mount. |
| `server/plugins/05.edge-sync.ts:13-15` | Ticks only when `useMultisite()` is set. |
| `server/services/preview-link-sites.ts:29-43` | Backfill reads legacy links from the process runtime and v2 links by opening `sites/<id>/site.db` read-only. |

### Backup and restore

| Where | What it does |
| --- | --- |
| `server/utils/backup-scope.ts:12-19` | Always passes the process runtime as the legacy source. `dataRoot` is the multisite root or the install file's directory. |
| `server/services/backup.ts:179-190` `installSources` | `legacy` uses the live handle and the legacy paths. `v2` uses `v2SitePaths`. A legacy row with no matching handle is skipped. |
| `server/services/backup.ts:277-308` `runBackup` | Snapshots each site database and its **originals**. The published `releases/` tree and `current` are not in the backup. |
| `server/services/backup-format.ts:22-26` | Manifest records `storageRef: 'legacy' \| 'v2'` per site. |
| `server/services/backup-restore.ts:92-114` | A legacy manifest entry is written to `targets.legacy` (the old db, media, and site root). V2 entries go to `sites/<id>/`. More than one legacy site throws. |
| `server/services/backup-restore.ts:144-149` | Legacy files are opened with `openSiteWithInstall` (which runs `syncLegacySite`). V2 files are opened with an empty `beforeAccessDrop`. |
| `server/services/site-admin.ts:141-155` | Backup right and the backup job receive `legacySiteId`. |

### Demo

| Where | What it does |
| --- | --- |
| `server/services/demo-golden.ts:69-91` | Site #1 is `golden/sitebuilder.db` with media and `site/` beside it. `syncInstallFromSite` marks it legacy. |
| `server/services/demo-golden.ts:97-124` | Lumenvale is provisioned as v2 under `golden/sites/<id>/`. nginx maps point Riverside at `site` and `media`, Lumenvale at `sites/<id>`. |
| `server/services/demo-sandbox.ts:250-272` `openSandbox` | Opens `sandboxes/<id>/sitebuilder.db` and `install.db`, then `syncLegacySite` with `skipSessions: true`. |
| `server/services/demo-multisite.ts:13-30` `ensureSandboxMultisite` | Returns null unless some site has `storage_ref <> 'legacy'`. Site #1's runtime is the sandbox file, not the pool. |
| `server/plugins/02.worker.ts:34-42` | Demo worker drains the sandbox file, then other sites only when `ensureSandboxMultisite` returns a pool. |
| `server/services/demo-session.ts:14-19` | Prefers an install identity, but the session it creates is still `createSession` on the site file. |

### Agent gateway

| Where | What it does |
| --- | --- |
| `server/services/agent/tokens.ts:481-505` `authenticateAgent` | Token row is loaded from `install.db`. `usableOn` checks `site_ids` against the site the URL resolved. A v2 site gets `ensurePerson`; legacy does not. |
| `server/services/agent/token-store.ts:152` | Adoption writes `site_ids` as a one-element JSON array of the site the old row belonged to. |
| `server/middleware/00.agent-aliases.ts` | See routing. This is what a connector hits. |
| `app/utils/ai-access.ts:8-10` | The address the builder shows. |

### GUI

| Where | What it does |
| --- | --- |
| `app/composables/useSession.ts:38-41` `homePath` | A legacy choice, or no choice, is `/pages`. Anything else is `/s/<slug>/pages`. |
| `app/composables/useSession.ts:53` | `setDefaultSiteSlug` is the legacy row's slug, so plain pages call `/api/v1/s/<that slug>` once the session has loaded. |
| `app/components/builder/AppShell.vue:15-18` | The switcher treats "no slug in the path" as the legacy site. Switching to it assigns `/pages`. |
| `app/components/builder/AppShell.vue:118` | One site: the name, no `<select>`. |
| `app/pages/settings/sites.vue:25-26` | Legacy sites link to `/pages`. An empty list says multisite is not switched on. |
| `app/components/settings/agents/AgentTokens.vue:22` | MCP address uses the legacy slug when the page has none. |
| `app/components/users/AiAccess.vue:10-11` | Same. |

### Tests and scripts

These do not branch in production. They will fail or lie if site #1 stops being `storage_ref = legacy` or if `setMultisite` stops taking `legacySiteId`.

Scripts: `scripts/seed.ts:28-35` (creates the first site in the legacy file), `scripts/site.ts:50-51` (finds the legacy id for the pool), `scripts/install-db.ts` (one-shot `syncInstallFromSite`), `scripts/publish-kit.ts` (same), `deploy/quickstart.sh:70` (runs seed inside the container).

Tests that construct a legacy site #1 plus a v2 neighbour, or set the flag: `tests/multisite/stage6.test.ts`, `site-invites.test.ts`, `migrate-phase1.test.ts`, `import.test.ts`, `domains-screen.test.ts`, `can.test.ts`, `site-template.test.ts`, `sites-on-mcp.test.ts`, `redirect-isolation.test.ts`, `corporate-template.test.ts`, `create-site-kit.test.ts`, `provision-every-kit.test.ts`, `edge-sync.test.ts`, `release-and-edge.test.ts`, `person-tokens.test.ts`, `token-adoption.test.ts`, `demo-sandbox-multisite.test.ts`, `tests/backup.test.ts`, `tests/install-db-everywhere.test.ts`, `tests/two-factor.test.ts`, `tests/operator-actions.test.ts`, `tests/api/install-db.test.ts`, `tests/api/multisite-fixture.ts`, `tests/api/mcp-contract.test.ts`, `tests/api/preview-link-media-multisite.test.ts`, `tests/agent-domains-token.test.ts`, `tests/kits/site-kits.test.ts`, `tests/demo-sandbox.test.ts`. `tests/multisite/contract-aliases.test.ts` locks the 410. `tests/multisite/site-paths.test.ts` locks legacy path equality. `tests/user-tokens.test.ts` locks `mcpUrl`.

---

## 2. The data move

Three installs. The move itself is the same function. It runs once on process start, after `install.db` is open and before the pool serves traffic. It is safe to run twice.

### What is not a file move

People, sessions, and tokens do not move with the database file. They already have a home.

| Rows | Where they are now | Where they must end |
| --- | --- | --- |
| Identity (email, name, password hash, status, totp, last sign-in, operator flag) | `install.db.identities`, overwritten from site #1 `users` on every start | `install.db.identities` only. Install wins. The site file stops being a source. |
| Membership (role per site) | `install.db.memberships` | Unchanged. |
| Session hashes | Site file when the flag is off. `install.db` when it is on. Boot currently copies one way and prunes the other. | `install.db.sessions` only. One copy, no prune. |
| Invite and reset token hashes | Site file for site #1. `install.db` for other sites. Boot copies site #1's unused tokens and prunes that site's install tokens. | `install.db.auth_tokens` only. |
| Agent tokens | `install.db.agent_tokens`. `site_ids` unchanged by a file move because the site id does not change. | Unchanged. |
| Site content | The site file: pages, media rows, jobs, plugins, secrets, the one `sites` row, the `users` stub | The same bytes, in `sites/<id>/site.db`. |

Do the session copy in the pull request **before** the file move, while both files are still in place. Order:

1. `PRAGMA wal_checkpoint(TRUNCATE)` on the site file and on `install.db`.
2. Insert site-file `sessions` into `install.db.sessions` (`id` is already the sha-256, `user_id` → `identity_id`). `INSERT OR IGNORE`. Do not delete install rows the site file lacks.
3. Same for unused `auth_tokens` (`used_at IS NULL`): `user_id` → `identity_id`, keep `site_id` and `purpose`.
4. For each site-file `users` row whose id is **not** in `identities`, insert the identity and, if you still have a role to copy, the membership. Migration 0013 already dropped role. There should be no such row on a current install. If there is, stop and report it.
5. For each identity that **is** in both: do not overwrite `password_hash`, `totp`, `name`, `status`, or `last_login_at` when the identity already has a password or a totp blob. The bug today is the overwrite at `phase1.ts:149`. Install wins from this boot on.
6. Write `install_settings` key `sessions_authority` = `install`. Later boots see the key and skip steps 2–5.

A person signed in through the site file stays signed in: the cookie is the raw token, and the stored id is its hash. A person already signed in through `install.db` stays signed in because nothing is pruned.

### Case A. Existing single-site install, flag never set

Compose layout (the one that matters for a real site):

| Live path | What it is |
| --- | --- |
| `/var/lib/sitebuilder/data/sitebuilder.db` (+ `-wal`, `-shm`) | Site #1, including `users`, `sessions`, `auth_tokens`. |
| `/var/lib/sitebuilder/data/install.db` | People, memberships, one `sites` row with `storage_ref = 'legacy'`, domains, agent tokens, and a session copy that boot has been refreshing from the site file. |
| `/var/lib/sitebuilder/media` | Originals and renditions. Separate host directory from `data`. |
| `/var/lib/sitebuilder/site` | `releases/` and `current`. Third host directory. nginx serves this. |

Dev default is the same idea on one disk: `.data/sitebuilder.db`, `.data/install.db`, `.data/media`, and releases under `.data` because `legacySitePaths` uses the database file's directory as the site root when `SITEBUILDER_SITE_ROOT` is unset (`site-paths.ts:28-32`).

Target after the move, same site id (read from the one `sites` row, not invented):

| New path | What it is |
| --- | --- |
| `<dataRoot>/sites/<id>/site.db` | The site file. `dataRoot` is `dirname(install.db)`, unless `SITEBUILDER_SITES_DATA_ROOT` is set. |
| `<dataRoot>/sites/<id>/media` | Originals and renditions. |
| `<dataRoot>/sites/<id>/releases` and `current` | The published tree. `current` is recreated as a relative symlink, the same way a publish does it. |
| `install.db` `sites.storage_ref` | `'v2'`. Slug, name, and id unchanged. |
| `install_settings.layout_moved` | The site id, the stamp, and the source paths. |

`<dataRoot>` on Compose is `/var/lib/sitebuilder/data`, which is **not** the media volume and **not** the site volume. A rename of `sitebuilder.db` stays on the data volume and is atomic. Media and releases are a copy across host directories. Treat them as copies.

### Case B. Flag already on (site #1 still legacy, other sites already v2)

Same function. Differences:

- `install.db.sessions` is the live set. Step 2 adds any site-file sessions that are missing and deletes none. This is the bug fix for `phase1.ts:166-169`.
- Other sites are already `sites/<id>/site.db` with `storage_ref = 'v2'`. The move ignores every row whose `storage_ref` is already `v2` and whose `site.db` passes `PRAGMA integrity_check`.
- Site #1's id is the row with `storage_ref = 'legacy'`. There must be one. Zero means a fresh install (case C) or an install that already moved. Two means stop.
- V2 neighbours are not opened, copied, or checkpointed, except that the pool must not hold site #1's old handle. The move runs before `setMultisite`.
- Edge config today omits the legacy site (`edge.ts:145`). After the flip, the next `sites.conf` write will include site #1 as a normal v2 block. Do that write only after the copy is verified, and do not delete the old media and release trees until nginx has reloaded onto the new root. See the failure section.

### Case C. Fresh install

No site row, no `sitebuilder.db` content. `syncLegacySite` already returns false when the file has no site (`install-db.ts:50`). The move returns immediately.

The first site is created with `provisionSite` (`sites.ts:110-129`), which already inserts `storage_ref = 'v2'` and creates `sites/<id>/site.db`. `scripts/seed.ts` does not do that today. It calls `createSite` into the process file (`seed.ts:35`). That change is a later pull request. Until it ships, a fresh `quickstart.sh` still produces a legacy file, and the move on the **next** start converts it. That is acceptable for one release: case C becomes case A for one boot, then v2.

Do not create an empty `sitebuilder.db` and then move it. Once seed is switched, setup never creates the legacy file.

### The backup

Taken before any destination file is written. Directory:

`<dataRoot>/pre-v2-move-<stamp>/`

`<stamp>` is UTC `YYYYMMDDTHHMMSSZ`, same shape as the 0013 backups.

| Entry | How |
| --- | --- |
| `install.db` | `better-sqlite3` `backup()`, then `journal_mode = DELETE`, same as `runBackup` (`backup.ts:230-238`). |
| `site.db` | The same, from the live site #1 handle. Not a copy of a file that still has a `-wal` beside it. |
| `media/originals/` | File copy of the originals directory. Renditions are derived; copy them too so the public site does not wait on a rendition job, but the checksum that gates the move is the originals plus the database. |
| `releases/` and the `current` target | Copy the release directories the live symlink names, and the previous release if one exists. The install-wide backup does **not** contain this tree (`backup.ts:277-306`). A move that loses `current` takes the public site down, so this backup has to. |
| `MANIFEST.txt` | Relative path, size, sha-256, and the site id. Plus `PRAGMA integrity_check` result and row counts for `sites`, `pages`, `media`, `users`, `sessions`. |

If the backup cannot be written or its checksums do not match the source, stop. The process exits non-zero. Nothing in the live directories has changed. nginx is still pointed at the old root.

This directory is in addition to the normal install backup. Tell the operator to run Settings → Backups, or `scripts/backup.ts`, once before they upgrade, and keep that folder off the machine. The pre-move directory is the one the process itself can roll back to.

### Verify

On the staging directory `<dataRoot>/sites/<id>.partial/`:

1. `PRAGMA integrity_check` on `site.db` is `ok`.
2. Row counts for `sites`, `pages`, `media`, `users`, `jobs`, `plugins` match the source.
3. `sites.id` in the new file equals the install row being moved.
4. Every file in `media/originals` has the same size and sha-256 as the source. Same for each file in the copied release.
5. `current` is a relative symlink, its target stays inside the new directory, and that target exists. `demo-sandbox.ts` already refuses a golden `current` that escapes the sandbox. Use the same check.
6. The new `site.db` is not the same inode as the old one.

Then rename `<id>.partial` to `<id>`. Rename is atomic on the same volume. The staging directory is on `dataRoot`, so this rename does not cross the media volume. The expensive part was the copy into staging.

Then, in one transaction on `install.db`:

- `UPDATE sites SET storage_ref = 'v2' WHERE id = ? AND storage_ref = 'legacy'`.
- Insert `install_settings` `layout_moved` with the id and the stamp.
- If the update changes zero rows, someone else already flipped. Treat that as the idempotent case below, not as success of this copy.

Do not delete the old `sitebuilder.db`, the old media tree, or the old release tree in this process start.

### Idempotent

On every later start:

| State | Action |
| --- | --- |
| No `sites` row | Return. Fresh install. |
| One `legacy` row, no `sites/<id>/site.db` | Run the move. |
| One `legacy` row, and `sites/<id>/site.db` exists | Integrity-check the new file and compare page count and `sites.id`. If they match, flip `storage_ref` and stop. If they differ, stop. Leave the legacy row. Do not overwrite either file. |
| `storage_ref = 'v2'` and `sites/<id>/site.db` integrity is `ok` | Return. If the old `sitebuilder.db` is still a database (has a `sites` table) and its sha-256 matches the new file, replace the old path with a one-line marker `sitebuilder.db.moved` containing the new path. Do not leave a second live database and do not symlink (two names, one WAL). If the old file differs, leave it and log. Do not delete it automatically. |
| `storage_ref = 'v2'` and the new file is missing or fails integrity | Stop. Do not recreate it from a half-written staging dir. The pre-move backup is the recovery. |
| A `sites/<id>.partial` left by a crashed start | Delete the partial directory and run the move again. The old files were not renamed. |

### If it fails halfway

| Failure | What is true | What the process does |
| --- | --- | --- |
| Backup fails | Live files untouched. | Exit. nginx still serves the old root. |
| Copy into `.partial` fails | Live files untouched. Partial dir deleted in `finally` if the flip has not happened. | Exit. Next start tries again. |
| Verify fails | Same. | Exit. Partial removed. |
| Rename of `.partial` to `<id>` fails | Old files live. New dir maybe absent. | Exit. Next start hits the idempotent row. |
| `install.db` update fails after the rename | New tree exists, `storage_ref` still `legacy`. | Exit. Next start sees both, checks they match, and flips. It does not copy again. |
| Process killed after the flip, before nginx is repointed | Builder will open the v2 file. nginx still serves the old release tree, which was not deleted. | Public site stays on the old tree. The builder's next publish would write the v2 tree, which nginx is not serving. So the start that flips `storage_ref` must also write the nginx include (below) **before** it returns, and must refuse to serve until that write succeeds. Publishing stays queued until the include is in place. |
| nginx `-t` fails on the new include | Old include, if any, is still the previous file (write temp, rename, the same as `writeEdgeConfig`). | Do not flip `storage_ref` if the include write failed. Order is: verify, rename into place, write the include to a temp file, then flip, then rename the include into place. If the process dies between flip and include rename, the next start writes the include and does not copy again. |

The public site stays up through a failed move because nginx is not edited until the new tree is verified, and the old tree is not removed in the same start.

nginx cannot hardcode `sites/<id>` in the image. The template includes a file the builder writes, `edge/public-site.conf`, the same pattern as `sites.conf`. Before the move, that file is the current `root` and `alias` (`/var/lib/sitebuilder/site/current`, `/var/lib/sitebuilder/media`). After the flip, the builder rewrites it to `<sitesRoot>/<id>/current` and `<sitesRoot>/<id>/media`. The nginx entrypoint already reloads when a generated file changes, and only after `nginx -t`. Compose must mount `<dataRoot>/sites` read-only into the nginx container at `SITEBUILDER_EDGE_SITES_ROOT` (today that default is `/var/lib/sitebuilder/sites`, and the data volume is not mounted there). That mount is part of the move pull request. Without it the new root is an empty directory inside the nginx container.

Dev and single-volume installs have no nginx container. The builder writes the files and the operator's nginx, if they have one, needs the same include. Document the path in `docs/16-operations.md` and `deploy/nginx.conf.template`.

### What the move does not change

- Site id, slug, page ids, media ids, secret ciphertext (same `SITEBUILDER_SECRET_KEY`).
- `install.db` identities, memberships, domains, agent tokens, backup key.
- The `users` stub inside the site file. Column drop is a later migration, on the file in its new path.
- Other v2 sites.

---

## 3. Pull requests

Five pull requests. Each leaves `main` green and deployable. Merge them in order. Pull requests 2, 3, and 4 all edit process start (`01.database.ts`, demo golden, the pool). They can be **written** at the same time after pull request 1 is merged, but they should not be merged in parallel. Pull request 5 waits until 2, 3, and 4 are in.

The column drop (pull request 4) is the point of no return for a rollback to 0.3.x. ADR 0040 says a migration stays readable by the previous release. Ship 1–3, run them on the internal install, then merge 4.

### PR 1. Install is the authority for people and sessions

**Status:** done. Passwords, sessions, two-factor, invites and resets are read from `install.db` for every site, including site #1. The boot copy inserts site-file sessions and unused tokens and does not prune. `syncInstallFromSite` does not overwrite an identity that already exists, and does not force `storage_ref` back to `legacy`. PR 4 stopped the site-file session mirror.

**Scope.** The flag still decides whether the pool and `/s/<slug>` exist. Sessions, passwords, two-factor, invites, and resets for every site, including site #1, live in `install.db`. Stop `syncInstallFromSite` from overwriting an existing identity. This is ADR 0035 step 3.

**Files.** `phase1.ts`, `install-db.ts`, `people-access.ts`, `sign-in.ts`, `auth.ts` (session and token writes for site #1 move to the install helpers), `api-auth.ts`, `logout.post.ts`, `two-factor.ts`, `invites.ts`, `users.ts` (site #1 password and status writes go to the identity, then the stub is updated), `demo-session.ts`, `01.database.ts` (boot calls the one-time copy with no prune, then sets `sessions_authority`).

**Migration.** No new site-file migration. One `install_settings` key, written by code, not by a SQL migration that would re-run the copy. The copy is the six steps in section 2.

**Tests.** A site-file session hash is accepted after the copy and still accepted on a second boot. An install-only session is **not** deleted on that second boot (locks the prune bug). A password changed in `install.db` is still the password after a boot that used to call `syncInstallFromSite`. Site #1 invite accept writes `identities.password_hash` and does not require the site-file column. Existing `tests/multisite/migrate-phase1.test.ts` expectations that the site file wins have to be reversed on purpose.

**Docs.** `docs/16-operations.md` (the "sign in again" sentence becomes "you do not, from this version"), `docs/13-data-model.md`, `docs/15-security.md` if it still says the session row is per site.

**Risk.** Medium. Every sign-in path. A bad copy locks people out; the test above is the gate. Rollback of this PR was the previous image, which is why the site-file session was still written here. PR 4 stopped that mirror and dropped the tables. Rolling back past PR 4 means restoring the pre-drop backup.

**Size.** L. One engineer who knows this code, the better part of a week, most of it tests.

### PR 2. Remove the flag, and make short addresses work

**Status:** done. `multisiteEnabled()` is always true. `SITEBUILDER_MULTISITE` is ignored. The pool starts once a site exists. `sessions.last_site_id` (install migration `0007`) is the last site a browser session opened. A short address is the only site, that last site, or a token limited to exactly one site. A token for several sites, or no credential, on several sites is refused (410 on `/agent/mcp`, 401 on the API) and the message names `/agent/s/<slug>/mcp`. A legacy-only demo sandbox still returns a multisite install.

**Scope.** `multisiteEnabled()` is always true once a site exists. `SITEBUILDER_MULTISITE` is read nowhere and documented as ignored. The pool always starts. Short addresses resolve. `/agent/mcp` is no longer a blanket 410.

This PR has to land **with** the flag removal. If the pool is always on and the 410 stays as `if (useMultisite())`, every single-site connector breaks on upgrade. Today the 410 is exactly that condition (`aliases.ts:8`).

**Resolution.**

- One active site: `/pages`, `/api/v1/...`, `/agent/mcp`, `/agent/v1/...` are that site. Same as today with the flag off.
- More than one site, and the request has a session: the site is the last one this session opened, if the person can still open it, else `landingSlug` (host, else first). Opening `/s/<slug>/...` or `/api/v1/s/<slug>/...` or `/agent/s/<slug>/...` updates that last site.
- More than one site, no session: see open question 2. The recommendation is in section 4. The code in this PR should follow that recommendation, not invent a third rule.

Store last site on the install session row (`sessions.last_site_id`), not in a cookie alone. The cookie is host-only already (`sb_session`). A column on the session follows the person to a new browser only after they sign in; the first request of a new session uses `landingSlug` until they open a site. That matches "the last site the person used" for a signed-in browser, and it does not outlive the session.

**Files.** `principal.ts` (`multisiteEnabled`), `01.database.ts`, `state.ts` (`useMultisite` definition stays; it is almost always set), `aliases.ts`, `00.agent-aliases.ts`, `route.ts`, `01.site.ts`, `landing.ts`, `install-migrations.ts` (add `sessions.last_site_id`, nullable), `auth-me.ts`, `useSession.ts`, `AppShell.vue`, `ai-access.ts`, `demo-multisite.ts` (a sandbox with only legacy site #1 must still return a `Multisite`, or demo sign-in has no install session after PR 1's mirror is the only site-file write).

**Migration.** `ALTER TABLE sessions ADD last_site_id text REFERENCES sites(id)`. Null means "not chosen yet".

**Tests.** Flag unset, one site: `/agent/mcp` still answers, `/api/v1/pages` still answers, `/pages` still renders. Flag unset, two sites (the old flag is gone, so "two sites" is just two rows): `/agent/mcp` with no session is the recommended refusal; with a session whose `last_site_id` is harbour, it is harbour. A member of only the second site who opens `/pages` still lands on a site they can open (`auth.global.ts:31`). Switcher stays hidden at one site (already `AppShell.vue:118`); add a test so it stays. `contract-aliases.test.ts` changes from "always 410" to "410 only when the alias cannot choose".

**Docs.** `docs/agent-gateway.md`, `docs/14-api.md`, `docs/04-gui.md`, `docs-site/guide/multisite.md`, `docs-site/guide/connect-ai.md`, `docs/how-to/multisite-go-live.md` (the flag steps become "upgrade; the flag is ignored"). Regenerate agent docs if a tool description still says the un-prefixed URL is gone (`admin-operations.ts` list_sites text).

**Risk.** High for connectors if the one-site case is wrong. Medium otherwise. The Access bypass stays valid because the canonical agent URL stays under `/agent/` (section 4).

**Size.** L.

**Depends on.** PR 1.

### PR 3. Move site #1 into the v2 layout

**Status:** done. On start, before the site file is opened, a single legacy site is copied into `sites/<id>/` (database, media originals and renditions, the live release and the previous one). The copy is verified, `storage_ref` becomes `v2`, and `install_settings.layout_moved` records the stamp. `edge/public-site.conf` is renamed into place after the flip. A crash between those two steps finishes the include on the next start and does not copy again. The old files stay. `sitebuilder.db.moved` beside `SITEBUILDER_DB_PATH` names the new database, and the process refuses to open a non-SQLite file there. Publish jobs stay queued until that include exists. A pre-move backup restores onto the old paths; the next start moves again when the trees match and stops when they differ.

**Scope.** The move in section 2, on start, before the pool opens the site. Legacy path code stays, so a failed move with `storage_ref` still `legacy` boots on the old files. nginx include is rewritten only after verify. Old trees are not deleted.

**Files.** New `server/services/multisite/move-site.ts` (the only place that copies bytes). `01.database.ts` calls it. `deploy/nginx.conf.template` includes `edge/public-site.conf` instead of hardcoding the root. `deploy/docker-compose.yml` mounts the data volume's `sites/` into nginx read-only. `deploy/nginx-entrypoint.sh` reloads on that include the same way it reloads on `sites.conf`. `edge.ts` gains the public-site include writer. `backup-restore.ts` is not taught the new layout in this PR beyond "a v2 row restores as v2". Pre-move backups are question 4 and can be a follow-up inside this PR if the maintainer answers before merge. If not, this PR restores a `storage_ref = legacy` backup onto the old paths and the next start moves it again. That is safe and does not need a new answer.

**Migration.** No schema change except the `storage_ref` update and `install_settings.layout_moved`. The CHECK constraint already allows `v2`.

**Tests.** Fixture: a temp dir with a legacy file, media, a release, and `install.db`. Run the move. Files match, `storage_ref` is `v2`, second run changes nothing, a thrown copy leaves the source byte-for-byte and removes `.partial`. A fixture that is already v2 is a no-op. A fixture with one legacy site and one v2 site moves only the legacy site. Integrity failure exits and leaves `storage_ref` as `legacy`. Restore of a backup taken before the move: old paths come back, and a second move call produces v2 again.

**Docs.** `docs/16-operations.md` disk layout, `docs/08-hosting.md`, `deploy/env.example` (`SITEBUILDER_DB_PATH` becomes the pre-move path, not the live one), `docs/how-to/multisite-go-live.md`.

**Risk.** High for the public site if the include and the mount are wrong. The failure table in section 2 is the mitigation. Do not delete old files in this PR. A later boot, or PR 5, deletes them once `layout_moved` is set and the new file has passed integrity on two starts. Put that delete behind a second successful start so a bad nginx reload can be fixed by pointing the include back.

**Size.** L.

**Depends on.** PR 1 (sessions already moved, so the file copy is not also a cutover of who is signed in). PR 2 (the pool is always on, so the process actually opens the v2 file). Merge after PR 2.

### PR 4. Drop the old columns and the site-file session tables

**Status:** done in this pull request. Migration `0019_people_stub` (0019 was still free). It drops, from every site file, `users.password_hash`, `users.totp`, `users.last_login_at`, and the tables `sessions` and `auth_tokens`. The `users` stub keeps `id`, `site_id`, `email`, `name`, `status`, `created_at`. Before the drop, when the file still holds a person or a session, the opener backs up the site file and `install.db` as `.pre-0019-<stamp>.bak` and, if `sessions_authority` is not yet `install`, copies any identity and session the install does not have. A second open does not back up again. Re-running is a no-op because the migration runner records the name.

**Deviation.** The plan said the migration should throw and refuse to serve while any `storage_ref = 'legacy'` site remains. That guard is not in this PR. Fresh installs (`scripts/seed.ts`, `deploy/quickstart.sh`) and the demo golden (Riverside) still create a legacy-layout first site until PR 5, so the guard would stop new installs and the demo. The drop applies to every site database, legacy or v2. Sign-in for a legacy-layout site already reads `install.db` only once that database is linked (`findPerson` / `checkLogin` / `getSessionUser` / `api-auth` use the install session and `identities.password_hash`). The site-file writes were a mirror for rollback. `sessions_authority = install` is set by the one-time copy, or by the backup hook when the columns are still there, or on the next start once the tables are gone and every person is already an identity.

Deleted: site-file `createSession` / `getSessionUser` session fallback, `createAuthToken`'s site-file copy, `mirrorSession`, `touchMirroredSession`, `dropMirroredSession`, `syncPeople`, `isClassicSite`, and `syncInstallFromSite`'s update of an existing identity. `ensurePerson` runs for every site, including the legacy one. `two-factor.ts` writes `identities.totp` only. `listUsers` reads last sign-in and two-factor from identities. Import of a site file tolerates the columns and tables being absent.

**Scope.** ADR 0035 step 6. After a backup (the move already took one; this migration takes another, same shape as `copyAccessBeforeDrop`). Drop from every site file: `users.password_hash`, `users.totp`, `users.last_login_at`, the `sessions` table, the `auth_tokens` table. Delete `syncInstallFromSite`'s identity overwrite, `syncPeople`, `isClassicSite`, site-file `createSession` / `getSessionUser` / `createAuthToken`. Keep the `users` stub: `id`, `site_id`, `email`, `name`, `status`. Status stays as a projection `ensurePerson` writes, because `listUsers` and foreign-key screens still read it. Nothing in auth reads it for a password or a session.

**Files.** `server/db/migrations/0019_people_stub.sql`. `schema.ts`. `auth.ts`, `people-access.ts`, `phase1.ts` (an existing identity is not updated; a person the install has never seen is still inserted), `install-db.ts`, `two-factor.ts` (identity store only), `users.ts`, `site-admin.ts`, `api-auth.ts` (the `legacySiteId` stub skip goes away; every site gets `ensurePerson`). Also `import.ts`, which read the dropped columns.

**Migration.** `copyAccessBeforeDrop` is the precedent: backup both files, then drop. The SQL drops tables `sessions` and `auth_tokens` and the three columns. SQLite column drop is already used in 0013. Re-running is a no-op because the migration runner records the name. There is no `storage_ref = 'legacy'` guard (see Deviation).

**Tests.** A fixture with the old columns opens, the columns are gone, a second open changes nothing, sign-in still works from `install.db`, a `users` row still satisfies an `ai_sessions` insert (pages.`created_by` is text, not a foreign key) and a page can store that id. A fresh seed on an empty directory signs in. `migrate-phase1.test.ts` is the history of the copy: the site file no longer has the tables, and install sessions stay.

**Docs.** `docs/13-data-model.md` (the site file no longer has sessions). ADR 0035 status line: steps 3 and 6 built. `docs/16-operations.md`: rollback of this release is restoring the `.pre-0019-` backup, not redeploying the previous image.

**Risk.** High and not reversible in place. Previous release cannot open a site file that lacks `sessions` if it still selects that table. Soak PR 3 first. Rollback of this PR is restore the pre-drop backup, not a down migration.

**Size.** M. The deletion is mechanical once PR 1 has moved every reader. The risk is the soak, not the diff.

**Depends on.** PR 1 and PR 3. Can be written while PR 3 is in review. Do not merge in the same deploy as PR 3.

### PR 5. Setup creates a v2 site, demo matches, legacy paths deleted

**Status:** done. Seed and quickstart create the first site with `provisionSite` under `sites/<id>/` and do not write `sitebuilder.db`. Quickstart restarts the builder after seed. `legacySiteId` is gone from `Multisite`. `SitePool.get` returns an already-open runtime for that id and does not open a second connection; a `legacy` row with no v2 file is not found. `legacySitePaths` stays, because an unmoved 0.3.x directory still moves on the next start. The boot no longer calls the classic copy. The function is `importClassicSite`: migrations 0013 and 0019, and opening a classic file by hand, still use it, and it does not change `storage_ref` on a row that already exists. PR 3 did not delete the old files. This PR does, on a start after the move, and only after `assertV2Healthy`. The move's own start counts as the first check (`verifiedStarts` 1). A layout written by PR 3 has no count, so two starts of this release are required. A source whose checksum differs is left in place. The data directory itself is never removed.

A process with no site file of its own uses the oldest site as its fallback database, which is also where plugins boot. A short address with no matching host lands on the oldest site the person can open. The worker drains every active site. The daily backup is one job, queued on the site with the lowest id, and the handler skips a job on any other site. A backup reads every site from `v2SitePaths`. A pre-move backup still restores onto the old paths, and the move runs on the next start. Operator grant is an install write from any site, still operator-only. Invites are one path: the token is in `install.db`, mail is sent when the site has a mailer, and otherwise the caller gets the one-time link. Settings, General shows the primary host and refuses to write `sites.primary_domain`. The Domains screen edits every site. The demo golden builds Riverside and Lumenvale under `sites/<id>/`, sandbox meta `layout` is 2 so an old sandbox is evicted, and both public hosts are mapped at `sites/<id>`. The matching nginx change is on the ops branch `multisite-pr5-demo` and has to land before the next public demo release tag.

**Scope.** `scripts/seed.ts` and `deploy/quickstart.sh` create the first site with `provisionSite` into `sites/<id>/`. They do not create `sitebuilder.db`. The switcher rule stays (already hidden). `legacySiteId` leaves `Multisite`. `SitePool.get` no longer has a legacy branch. `legacySitePaths` remains only as the env default for a process that has not moved. Demo golden is rebuilt: Riverside is v2 under `sites/<id>/`, same as Lumenvale. Demo nginx maps both hosts at `sites/<id>`. `ensureSandboxMultisite` always opens the pool when `install.db` has a site.

Operator grant stops being "only on site #1" (`users.ts:115`). It is an install write, allowed from any site, still operator-only. Domains for the moved site use the Domains screen; Settings → General shows the primary host and does not write `sites.primary_domain` as the authority (`site-host.ts`).

**Files.** `seed.ts`, `quickstart.sh`, `state.ts`, `site-pool.ts`, `site-paths.ts`, `site-runtime.ts`, `demo-golden.ts`, `demo-sandbox.ts`, `demo-multisite.ts`, `02.worker.ts` (drain every active site from the pool, including the old site #1; backup schedule stays install-wide and must not require a legacy context), `worker-handlers.ts` (`drainOtherSites` no longer skips legacy), `domain-admin.ts`, `users.ts`, `scripts/site.ts`, `backup.ts` / `backup-scope.ts` (no legacy source; every site is `v2SitePaths`).

**Migration.** None, if PR 4 has dropped the columns. Demo golden is a generated tree, not a migration. Old sandboxes on a running demo are the previous layout until they expire. Bump the sandbox meta version so an old sandbox is evicted rather than opened against the new code. `demo-sandbox.ts` already has meta and idle eviction.

**Tests.** Seed on an empty directory produces `sites/<id>/site.db` and no `sitebuilder.db`. One site: no switcher. Demo golden has zero `storage_ref = 'legacy'` rows. Upgrade re-render queues the only site when it is v2 (`upgrade-rerender` tests). A backup of two v2 sites restores both and does not look for a legacy path.

**Docs.** The rest of the stale "first site is special" sentences in `docs/04-gui.md`, `docs/14-api.md`, `docs-site/guide/multisite.md`, `docs/16-operations.md` invites paragraph (site #1 email versus other-site link). Recommend one invite path: send mail when the site has a mailer, otherwise the one-time link. That is a product change; it is open question 6 if you do not want it inside this PR.

**Risk.** Medium. Demo edge maps are consumed by the private ops nginx. A golden rebuild without a matching ops change breaks the public demo. Call that out in the PR and do not merge it on a Friday. Worker backup scheduling moving off "site #1's context" can skip a night's backup if the job is still inserted into a site file the worker no longer drains. Drain all sites, and keep inserting the backup job on the install, checked from any open site.

**Size.** L, mostly demo and tests.

**Depends on.** PR 2, PR 3, PR 4.

### What is already done and should not be rebuilt

- Switcher hidden at one site (`AppShell.vue:118`).
- `/s/<slug>` page mounting (`nuxt.config.ts:17-25`).
- Tokens in `install.db` (ADR 0031).
- `users.role` and `users.is_operator` dropped (migration 0013).
- Provisioning of sites 2..N as v2 (`provisionSite`).

---

## 4. Open questions

### 1. Agent MCP URL

**Question.** Does each site stay on `/agent/s/<slug>/mcp`, with `/agent/mcp` as the short alias, or do we move the canonical URL to `/s/<slug>/agent/mcp`?

**Recommendation.** Keep `/agent/s/<slug>/mcp` as the canonical per-site URL. `/agent/mcp` becomes the short alias (only site, or last site, per question 2). Do not move MCP under `/s/<slug>/agent/` in v0.4.0.

**Why.** The builder, the docs, and the contract tests already use `/agent/s/<slug>/mcp` (`app/utils/ai-access.ts:8-10`, `tests/api/mcp-contract.test.ts`). Cloudflare Access bypass is `path.startsWith('/agent/')` (`server/middleware/00.access.ts:12`). A URL under `/s/<slug>/agent/` would not match that bypass, and it would match the builder rewrite: `BUILDER_SITE_PAGE` in `route.ts:10` treats `/s/<slug>/...` as a page and rewrites it to `/pages` unless the preview header is set. The API has the same split today (`/api/v1/s/<slug>`, not `/s/<slug>/api/v1`) because of CSRF and existing clients. One prefix for builder **pages** is already `/s/<slug>/...`. API and agent keep their existing site segment.

### 2. Last site, when the call has no session

**Question.** What does "the last site the person used" mean for `/api/v1/...` or `/agent/mcp` when there is no session cookie?

**Recommendation.**

- One active site: that site. No memory required.
- A session cookie: `sessions.last_site_id` if they can still open it, else `landingSlug`.
- A bearer token whose `site_ids` lists exactly one site: that site.
- A bearer token whose `site_ids` is null (every site the person can open) or lists several, and the install has several sites: `410`, body names `/agent/s/<slug>/mcp`. Do not use the owner's last GUI site. Two connectors for one person would fight, and a token that was not pinned would silently change target after the person clicked around the builder.
- No cookie and no token, several sites: `401` on the API, `410` on `/agent/mcp`. Do not guess.

**Why.** The short alias is there so old links and a single-site connector keep working. A token with no single site has no honest "last used". The current 410 text already tells the connector which URL to use (`aliases.ts:11-12`).

### 3. Is `.data/sitebuilder.db` moved, or left in place and re-pointed?

**Question.** Does the live database stay at `SITEBUILDER_DB_PATH` while `storage_ref` starts meaning "v2", or do the bytes move to `sites/<id>/site.db`?

**Recommendation.** Move the bytes. After a verified copy, `sites/<id>/site.db` is the only database the process opens. The old path becomes a marker file (`sitebuilder.db.moved`), not a symlink and not a second database. Media and releases are copied to `sites/<id>/media` and `sites/<id>/releases` as well, including on Compose, where that is a cross-volume copy. nginx is repointed by a generated include, not by a hardcoded root. The old media and site directories stay on disk until a later start has seen a good integrity check, so a bad reload can be pointed back.

**Why.** Leaving the file in place and teaching `v2` to mean "still the env paths" keeps `legacySitePaths` forever. The three Compose mounts (`docker-compose.yml:20-23`) are the cost of actually deleting that code. A re-point that only changes a column would make the next restore and the next backup disagree about where the file is (`backup-restore.ts:92-93` keys off `storageRef`). Same inode under two names is a WAL bug. The marker file is the compromise: operators and scripts that still look at the old path get a sentence, not a database.

### 4. A backup taken before the move, restored after it

**Question.** `restoreBackup` writes `storageRef: 'legacy'` at the old db, media, and site root (`backup-restore.ts:92-93, 109-113`). After this ships, those paths are not the live ones. What should restore do?

**Recommendation.** Restore the files exactly where the manifest says (legacy paths for a legacy entry, `sites/<id>/` for a v2 entry). Do not teach restore a second layout. Then run the same move function before the process serves. It is idempotent, it takes its own backup, and a pre-move manifest becomes a v2 site on the next start. A backup taken after the move is already `v2` and the move returns immediately. Refuse a restore that contains two legacy sites (already thrown, line 94). If the live install has a different site id in that legacy slot, stop and tell the operator. Do not merge two site #1s.

**Why.** The manifest does not store the absolute source path; it stores `storageRef` and the site id (`backup-format.ts:22-29`). Replaying the move keeps one code path. Special-casing "legacy in this backup means v2 on disk" inside restore will drift from the boot move the first time verify rules change.

### 5. When does the column drop ship?

**Question.** Same release as the file move, or the next one?

**Recommendation.** The next merge after the internal install has moved and run for a week. Not the same deploy as PR 3. Tag v0.4.0 after PR 5 if you want the drop inside 0.4.0, but do not deploy PR 3 and PR 4 on the same day.

**Why.** ADR 0040: the previous release has to be able to open the database. PR 3's copied file still has `sessions` and the password columns, so 0.3.x can open it. PR 4 removes them. Rollback of PR 4 is the backup, not the previous image.

**This PR.** The drop is its own pull request, after 1, 2 and 3. Rollback is restoring the `.pre-0019-` backups. It does not refuse a `storage_ref = 'legacy'` site (see the PR 4 deviation): fresh installs and the Riverside golden stay on the legacy layout until PR 5.

### 6. One invite path?

**Question.** Site #1 still emails an invite from the site file. Every other site shows a one-time link (`site-admin.ts:72-85`). After site #1 is not special, which is it?

**Recommendation.** One path. Write the token in `install.db`. Send mail when that site has a mailer. Otherwise return the link, as other sites do now. Do not keep "operators are made on the first site" (`users.ts:115`). Operator changes are an install write from any site.

**Why.** The special case is `ctx.siteId !== legacySiteId`. When that id is gone, the branch either throws for every site or for none. It has to be rewritten anyway. Mailing when mail exists matches what site #1 does on a good day and what the other sites do when mail is missing.

---

## 5. Risks the outline does not already name

1. **Boot prune of install sessions.** `01.database.ts:39` calls `syncLegacySite` without `skipSessions`. `phase1.ts:166-169` deletes install sessions that the site file does not have. Turning the flag on, or deploying PR 1 without removing that prune, signs everyone out on every restart, not once. The outline says people sign in again when the flag flips. The code can do it on every boot.

2. **The public site is a different volume from the database.** ADR 0021's "site #1 never moves" is why `nginx.conf.template` hardcodes `/var/lib/sitebuilder/site/current`. Moving releases without a generated include and a new read-only mount takes the public site down even if the builder is healthy. The install backup does not contain `releases/` (`backup.ts:277-306`), so the pre-move backup in section 2 is not optional.

3. **Publish during the gap.** If `storage_ref` flips before nginx reloads, the next publish writes `sites/<id>/releases` and flips that `current`, while nginx still serves the old tree. The site looks unchanged and the new release is invisible. The flip and the include write have to be one start, and the worker should not publish until the include is in place.

4. **`/agent/mcp` becomes 410 for single-site installs the moment `useMultisite()` is always set,** unless PR 2 changes `aliases.ts` in the same deploy. The docs site and `docs/agent-gateway.md` already disagree. Connectors follow the builder snippet, which is `/agent/mcp` when there is no slug (`ai-access.ts:9-10`).

5. **Access bypass and the page rewrite** make `/s/<slug>/agent/mcp` the wrong canonical URL. Noted in question 1 so it does not get "fixed" as part of "every site at `/s/<slug>/...`".

6. **Operator flag and Domains are keyed on `legacySiteId`,** not on "the first site" as a concept (`users.ts:115`, `domain-admin.ts:25`). Removing the field without a replacement makes operator grant throw on every site, or opens Domains editing for site #1 with no UI decision. Question 6.

7. **Demo golden is a second product.** Riverside is a legacy file on purpose (`demo-golden.ts:69-91`) so the sandbox layout matches nginx maps in the private ops repo. A v2-only golden without an ops change, and without a sandbox meta bump, leaves old sandboxes opening `sitebuilder.db` while the new code expects `sites/<id>/site.db`. `ensureSandboxMultisite` returns null when every site is legacy (`demo-multisite.ts:17`). After PR 1, a null multisite means demo sign-in has nowhere to put a session if the site-file mirror is gone.

8. **Upgrade re-render and the backup job assume a process-wide site #1.** `02.worker.ts:73-75` queues the daily backup on the default runtime. `drainOtherSites` skips legacy (`worker-handlers.ts:72`). If the default runtime disappears in the same deploy as the move, and the pool drain still skips the old id, nobody drains site #1 and the backup does not run. PR 5 has to drain every active site and schedule the backup from the install, not from "whichever file we opened first".

9. **Plugin default site.** `bootPlugins` (`load.ts:153`) sets the process-wide default plugin site from the process database. After there is no process database, a call with no site context loads the wrong registry or none. Find those callers before deleting `tryDefaultRuntime`.

10. **`syncInstallFromSite` forces `storage_ref = 'legacy'`** (`phase1.ts:134`). Any boot that still calls it after the move flips the row back and the pool opens the marker file. PR 1 must stop writing `storage_ref` for a row that is already `v2`. PR 5 should delete the function.

11. **Restore plus move can run twice on the same bytes** if restore writes legacy paths and the next start moves them. That is safe only if restore does not also delete a v2 tree that was the live site. `restoreBackup` moves occupied paths aside (`backup-restore.ts:102-114`). A post-move install's live file is `sites/<id>/site.db`. A pre-move backup's legacy entry does not occupy that path, so restore will not move it aside, and the machine will have the restored legacy file **and** the old v2 tree. The next start's idempotent check (both exist, contents differ) will stop. Say that in the restore log. Do not auto-delete the v2 tree.

12. **Test churn is the whole multisite suite,** not a handful of flag tests. The list in section 1 is the review checklist. `tests/helpers.ts` `setup()` builds one in-memory site file. It keeps working if the site file still has a `users` stub. It breaks if tests start needing an install session and the helper does not open `install.db`. `openSiteWithInstall` already does. Prefer that over a new helper.

13. **Edge sync default path.** `SITEBUILDER_EDGE_SITES_ROOT` defaults to `/var/lib/sitebuilder/sites` (`edge-sync.ts:18`). The data volume is `/var/lib/sitebuilder/data`. A move into `data/sites/<id>` will not be the directory nginx was told about unless the env and the mount change in the same PR. A site created today as v2 may already be pointed at the wrong container path on any install that has not set the env. Worth checking on the internal host before the move, not only after.

14. **WAL and the marker.** Checkpoint before copy. Do not copy `-wal` or `-shm`. Do not symlink the old path at the new file. `01.database.ts:28` still opens `SITEBUILDER_DB_PATH` before the move. The move PR has to notice a marker (or a missing file) and open `sites/<id>/site.db` instead. If it opens the marker as SQLite, start fails after a successful move. That is the bug to test.

15. **Previous-release readability** of PR 4, already in question 5. Stating it here so it is not folded into the move PR for convenience.

---

## Suggested release shape

v0.4.0 headline is "one mode". The deploy that operators feel is PR 2 (flag ignored, short URLs still work) plus PR 3 (files move, public site repointed). PR 1 should be in production before that deploy so the file move is not also a session cutover. PR 4 and PR 5 can be 0.4.0 if the soak fits the calendar, or 0.4.1 if it does not. Either way they are not the same restart as the move.

---

## Decisions (Spencer, 18 Dec 2026)

All six recommendations in section 4 are accepted as written:

1. MCP: `/agent/s/<slug>/mcp` stays canonical; `/agent/mcp` is the short alias.
2. No session: one site → that site; session → `sessions.last_site_id`; token with exactly one site → that site; a token for several sites, or no credential, on a multi-site install → refuse (410 on `/agent/mcp`, 401 on the API) and name the per-site URL. Never use the owner's last builder site for a token.
3. The site #1 bytes move to `sites/<id>/`, with a `sitebuilder.db.moved` marker at the old path. Media and releases are copied. nginx is repointed by a generated include.
4. A pre-move backup restores to the old paths, then the same move runs on the next start.
5. PR 4 (column drop) waits for a week of PR 3 running on the internal builder.
6. One invite path (mail when the site has a mailer, otherwise the link). The operator flag is an install write from any site.

Pace: one PR at a time. Each PR is merged, deployed to the internal builder and verified before the next starts.
