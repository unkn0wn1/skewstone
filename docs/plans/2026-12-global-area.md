# Plan: Global area for operators

**Status:** draft for the maintainer. No code in this document has been applied.
**Date:** 19 Dec 2026.
**Repo:** `/www/skewstone`. Evidence is `origin/main` at `defa69c7` (PRs #421–#423 on top of the multisite series). The working tree on this machine was three commits behind that when the plan was written. Branch from `origin/main`.
**Decisions already made:** install-wide things only. No global brand defaults and no plugins applied to every site (ADR 0025: no inheritance; mail is the only exception, ADR 0037). An install-wide audit view is later. Rights for new work come from `server/services/policy/`. Pages and components take controls from capabilities and affordances. Every user-facing action exists in the GUI and in MCP.

Follows [ADR 0035](../../docs/decisions/0035-one-policy-path-and-one-account-per-person.md) steps 4 and 5, and [ADR 0037](../../docs/decisions/0037-mail-per-site.md). The roadmap entry is "Global area for operators" (18 Dec). Its four PRs become three: the first is already on `main`.

## Problem

Operators manage the install from inside whichever site they happen to have open.

Sites, System and Backups are rows in each site's Settings grid (`app/utils/settings-areas.ts:28-31`). Sites is a create form plus each site's name and slug (`app/pages/settings/sites.vue:19-28`). It does not show address, status or last publish. System reports the database, job queue and last release of the site the request landed on (`server/services/system.ts:41-68`, `app/pages/settings/system.vue:52`). Backups are already install-wide, but the screen lives under Settings (`app/pages/settings/backups.vue:71`) and a site admin may run them when the install has one site (`shared/roles.ts:91` `backups.manage: { admin: true }`, `server/services/backup.ts:505-511`).

There is no `/global`. ADR 0035 step 5 names that address and says the old Settings addresses redirect.

`last_published_at` is no longer the blocker the roadmap described. The column is on `install.db` `sites` (`server/db/install-migrations.ts:32`). A live release, a rollback and a full render write it (`server/services/publish.ts:263`, `:427`, `:594` via `server/services/site-published.ts`). Nothing in the GUI reads it.

There is no way to disable a site. `sites.status` may be `archived` (`server/db/install-migrations.ts:28`) and the edge only serves `active` (`server/services/multisite/edge.ts:142`), but no operation writes `archived`.

The built-in root domain and the Cloudflare zone are process environment, not settings. Root domain is `SITEBUILDER_SITES_ROOT_DOMAIN`, copied onto the pool at boot (`server/plugins/01.database.ts:68`). The zone is `SITEBUILDER_CLOUDFLARE_ZONE_ID` (`server/services/cloudflare.ts:29-30`). The API token is a per-site secret. Integrations says the zone is set at install time (`app/composables/useIntegrations.ts:21`). `install_settings` holds `sessions_authority` and the layout stamp, not the zone or the root.

People are still edited one site at a time. `list_people` does not exist. `list_users` reads the site file's stub (`server/services/site-admin.ts:32-48`). Tokens are listed per site (`server/services/agent/tokens.ts:301-316`, `server/services/agent/token-store.ts:60-63`). Mail is per site only (`server/services/email.ts:54-64`, `server/services/gmail.ts:259-264`). ADR 0037's install fallback is not built.

A person who is signed in and on no site is sent to `/no-sites` and cannot open anything else (`app/middleware/auth.global.ts:26-28`). That person is not an operator. See "What `/global` needs" below.

## What multisite already finished

The roadmap's PR 1 was ADR 0035 step 3: one authority for people, so a later global edit is not overwritten by a copy from a site file. That copy loop is gone. Do not rebuild it.

Done on `origin/main`:

- An identity that already exists is not updated by the classic-file import (`server/services/multisite/phase1.ts:170`). Boot does not copy a site file into `install.db` (`server/plugins/01.database.ts:60-61`). `importClassicSite` remains for a classic file opened by hand and for migrations 0013 and 0019.
- The site file `users` row is a stub: id, site, email, name, status, created time. Password, two-factor, last sign-in, sessions and auth tokens are not on that table (`server/db/schema.ts` `users`). Those live on `identities` and `install.db` `sessions`.
- The operator flag is an install write from any site, still operator-only (`server/services/users.ts:110-116`).
- Invites are one path: the token is in `install.db`, mail goes when that site has a mailer, otherwise the caller gets the link (`server/services/multisite/invites.ts:1-2`, `server/services/site-admin.ts:72-80`).
- Sign-in does not need a membership on a particular site. Someone with no site sees "You're signed in, but you haven't been added to any sites yet…" (`server/services/multisite/identity-session.ts:16-27`, `app/pages/no-sites.vue`).

Still open, and it belongs in this feature, not in a replay of PR 1:

- `list_users` still takes status from the site stub (`server/services/site-admin.ts:34-40`). A membership and a stub can disagree. Global people must read `identities` and `memberships`.
- No `deactivate_account` / `reactivate_account`. No `disabled_by` or time on `memberships` (`server/db/install-migrations.ts:38-47`). No `override_site_disable`. Deactivating on one site sets that membership to `removed` and leaves other sites (`server/services/multisite/sites.ts:89-104`). Putting the membership back needs no confirmation.
- An invite tells the caller whether the email already had an account (`existing: !!found` in `server/services/multisite/invites.ts:49`, returned at `server/services/site-admin.ts:78`). A deactivated account gets a different error (`server/services/multisite/invites.ts:42`). ADR 0035 decision 5 says the response is the same either way, so the invite cannot be used to discover an account.
- `server/services/policy/authorise.ts` is the front door for defined operations, and it only implements the `operator_only` target (`authorise.ts:20-26`). Last-operator, role-on-operator, role ceiling and "not yourself" still live in `server/services/users.ts`, which calls `can()` itself. New operations in this feature declare those rules and policy enforces them. Do not add new `can()` calls in services, pages or composables. Moving every old call site into policy is out of scope.
- `trusted_keys` is created and never read (`server/db/install-migrations.ts:93`). Plugin confirm stays per site (`plugin.approve` on that site's row). This feature does not grow a trust screen.

## Scope

Three pull requests, in order.

1. **`/global` shell.** Sites, System, Backups, and a read-only line for the root domain and the Cloudflare zone. Old addresses redirect. `backups.manage` becomes operator-only, including on a one-site install (ADR 0035). A site can be archived and put back.
2. **People, and tokens across sites.** `list_people`. The operator directory. The site-admin cut-down (ADR 0035 step 4). `deactivate_account` / `reactivate_account`. Site disable recorded, and `override_site_disable` to put it back. Invite responses stop revealing whether the account existed. Tokens listed across the sites the caller may see, with pause and revoke.
3. **Install mailer** (ADR 0037). Same shape as a site mailer. Sites with no mailer fall back to it. The site's mail settings say which one is in use.

## Out of scope

- Global brand defaults, shared plugins, or plugin settings copied onto sites.
- A plugin-trust screen. `trusted_keys` stays unused.
- An install-wide audit view (sign-ins, operator actions, tokens created). Per-site audit stays as it is.
- Deleting a site and its files.
- Editing the root domain or the Cloudflare zone from the GUI. They stay environment variables. The screen shows them.
- Moving the per-site Cloudflare API token, Domains, Integrations (except the mailer sentence in PR 3), Agents, or the per-site "pause all agents" switch. That switch is `sites.settings.agent.paused` (`server/services/agent/tokens.ts:390-396`).
- A new token scope value, and a new agent URL. Global tools are called on `/agent/s/<slug>/mcp`, as `create_site` is today. `/agent/mcp` stays the short alias from the multisite decision.
- OAuth connectors. See the dependency below. `oauth-connectors.md` was not in `/www/skewstone-wt/plans/` when this plan was written.
- Rewriting `users.ts` and `site-admin.ts` onto `defineOperation` beyond the operations this feature adds or replaces.
- Company SSO.

## How a page knows its site, and what `/global` needs

The browser takes the site from the path. `currentSiteSlug` reads `/s/<slug>` (`app/utils/site-scope.ts:7-11`). API calls from that page go to `/api/v1/s/<slug>` (`site-scope.ts:20-22`). With no slug, `apiBase` uses `defaultSlug` from the session, so a page at `/global` would otherwise call whichever site the session last opened.

The server takes the site from the request. `/api/v1/s/<slug>` and `/agent/s/<slug>` set `event.context.site` (`server/services/multisite/route.ts`). A short address uses the only site, the session's last site, or a token limited to one site (`server/services/multisite/short-address.ts`). Middleware then attaches the actor for that site (`server/middleware/api-auth.ts`).

Nuxt mounts every page except `/login` and `/showcase` again under `/s/:site` (`nuxt.config.ts:17-25`). With two or more sites, a plain path is rewritten to `/s/<slug>/…` unless that site is still `storage_ref = legacy` (`app/utils/site-switcher.ts:15-20`). After the v2 move, that rewrite hits every plain path, including a future `/global`.

**`/global` has to opt out of both.** Exclude `/global` (and its children) from `pages:extend`, the same way `/login` is excluded. Exclude `/global` in `plainPathTarget`, so a second site does not turn it into `/s/<slug>/global`. Give it `ssr: false` in `routeRules`, same as `/settings/**`.

**Signed in, on no site.** `identitySession` lists sites with `sitesFor(..., false)` and empty capabilities (`server/services/multisite/identity-session.ts:20-27`). The middleware sends every other path to `/no-sites` (`app/middleware/auth.global.ts:26-28`). That person is not an operator: an operator gets an actor on every site with no membership (`server/services/multisite/principal.ts:14-21`). Leave the redirect as it is. Do not add `/global` to the exception list. `/no-sites` stays a dead end with Sign out.

**An operator with no membership** already opens any site. They reach `/global` from the shell. The session still loads through `/auth/me` on some site, because that is how the cookie becomes an actor. Global reads then use install-level routes. Those routes may run on the site the short address picked; they must not use that site's pages, jobs or settings as the answer.

**Zero sites.** Before seed, there is no runtime to attach an actor. This feature does not special-case an empty install. The operator who can sign in already has a site (seed creates one and marks them operator).

**API shape.** New reads and writes live at `/api/v1/install/…`, listed beside login in `GLOBAL_API` (`app/utils/site-scope.ts:5`) so a `/global` page does not prefix them with a slug. The handler still needs a site runtime for the session, which the short-address resolver supplies when any site exists. The operation reads `install.db` through a repo. It does not treat `ctx.siteId` as the subject unless the input names a site.

**Nav.** The builder shell gains one item, Global, when `capabilities.can('system.read')`. It links to `/global`, not to a site-prefixed path. Site admins do not see it. `system.read` is already operator-only (`shared/roles.ts:90`).

## Design

### PR 1 — the shell, and the screens that move

`/global` is a builder page with the same shell. The heading is Global. The site switcher stays, so the operator can leave for a site. Sections:

| Screen | Address | What it shows |
| --- | --- | --- |
| Sites | `/global/sites` | Every site: name, slug, status, primary host, last publish. Create. Archive and put back. |
| System | `/global/system` | Version, Node, uptime, memory, disk of the data directory. One row per site: database size, queued jobs, recent failures, last publish. Last backup. Root domain and Cloudflare zone, read-only, or "Not set". |
| Backups | `/global/backups` | The current Backups screen, moved. |

Redirects, including the site-prefixed copies:

- `/settings/sites` and `/s/<slug>/settings/sites` → `/global/sites`
- `/settings/system` and `/s/<slug>/settings/system` → `/global/system`
- `/settings/backups` and `/s/<slug>/settings/backups` → `/global/backups`

Remove those three rows from `SETTINGS_AREAS`. A site admin's Settings grid no longer offers them. A bookmark hits the redirect, then the operator check. A site admin who follows the redirect sees the same refusal the API returns ("Only an operator can do that."), not a broken Settings page.

**Sites.** `list_install_sites` reads `install.db`: id, slug, name, status, `primary_host`, `last_published_at`. Include `archived`. `list_sites` stays the switcher and keeps listing sites the person can open. Do not add archived sites to it.

Create stays `create_site` / `POST /api/v1/sites`. The form moves; the operation does not.

Archive sets `sites.status` to `archived`. Restore sets it back to `active`. The edge already ignores anything that is not `active`. Invites and membership writes already refuse an archived site (`server/services/multisite/sites.ts:75`, `invites.ts:53`). Archiving does not delete files, tokens or memberships. The public host stops resolving because the edge include is rewritten, the same way a domain change is. There is no delete.

**System.** `get_system_status` today returns the door site (`server/services/agent/admin-operations.ts:1170-1178` calls `systemStatus`). Change the payload so the screen and the tool agree:

- Keep version, node, uptime, memory, disk, last backup.
- Add `sites`: one entry per site with database size, job counts, recent failures, last publish.
- Keep `databasePath` as the data directory the process is using, and say that in the tool text. It is no longer "this site's file". That is a break for a connector that treated it as one site database. The changelog says so.

Root domain is `useMultisite().rootDomain`. Zone is `SITEBUILDER_CLOUDFLARE_ZONE_ID`. Both are display-only. The sentence on the screen: change them in the environment and restart. The per-site API token stays on Settings → Integrations.

**Backups.** Move the page and the composable. `list_backups`, `create_backup`, `create_backup_key` and the settings write stay the tools. Set `backups.manage` to `{ admin: false }` so only an operator passes `can()`. `requireBackupRight`'s "one site, so an admin may" branch goes away. A one-site install's day-to-day admin loses Backups. The seeded account is an operator, so a normal install does not lose the screen. This matches ADR 0035 step 4 ("Backups and the backup key become operator only") and was not finished by multisite.

**Policy.** `list_install_sites`, `set_site_status` and the install-scoped system read are `defineOperation`s with `operator_only`. `authorise` already implements that target. Backup operations keep their action; the action stops being true for a plain admin.

### PR 2 — People, tokens, and the site-admin cut-down

**Operator People** at `/global/people`.

One grid. Rows are identities. Columns are name, email, status (`invited`, `active`, `deactivated`), last sign-in, two-factor on or off, operator badge, and one cell per site: None, Publisher, Designer, Admin, or Disabled. Disabled means a membership an admin removed, with the admin's name and the time.

Actions, each an operation:

- Add to a site, or change the level. Refuses a site role while the operator flag is on (already the rule in `users.ts`). Clearing the flag and setting a role in one call stays allowed.
- Set or clear the operator flag. The last operator cannot clear their own flag or be deactivated.
- Disable on one site. Writes `removed`, plus who and when. Does not end the install session if they still have another site (today's `users.ts` behaviour, kept).
- Put a site back. Requires `override_site_disable: true`. Without it, 409 naming the admin and the time. The GUI uses the red confirm from ADR 0035. The flag does not reactivate a deactivated account.
- Deactivate the account (`deactivate_account`). Operator only. Sets the identity to `deactivated`, ends every session, pauses every token they own. The last operator cannot be deactivated. Reactivate (`reactivate_account`) does not resume those tokens. Each token is resumed or replaced on purpose, from the tokens screen.
- Reset two-factor. Refused for yourself. Refused when the caller is a site admin and the person also has a membership on a site the caller does not administer. An operator may reset it.

`list_people` is the read. For an operator it is every identity and every membership. For a site admin it is people who have a membership on a site they administer, and only those memberships. A token cuts that again to its `site_ids`. A token with `site_ids` null is not cut.

The site Users page (`/settings/users`) becomes this cut-down for a site admin. It does not move to `/global`. An operator opening a site's Users page gets a link to Global → People and does not get a second editor. Invite stays on the site page for a site admin, and on the global page for an operator (they pick the site).

**Invite response.** For a caller who is not an operator, the reply is the same whether the email is new, already has an account, or is deactivated: the user object the site is allowed to show, and no `existing` flag. A deactivated account is not added and is not described as deactivated. An operator may be told the account is deactivated, because they can reactivate it. "Already on this site" stays a validation error: the caller can already see that row.

**Tokens** at `/global/tokens`.

Rows from `install.db` `agent_tokens`: name, owner, sites (or "every site the owner can open"), access, status, last used. Pause and revoke call `update_token` and `revoke_token`. Those two today refuse a token that is not listed on the door site (`requireAgentToken`, `server/services/agent/tokens.ts:301-305`). For an operator they must find the row by id and then apply the token-scope rule below. A site admin's Settings → Agents list stays `tokensOnSite` for the current site.

The per-site pause-all switch stays on Settings → Agents. The global list pauses one token.

**OAuth dependency.** No connector plan file was present. The roadmap says a connection will be an ordinary token row with `kind: 'oauth'`, a client name and a redirect domain. This PR does not add that column. The list response includes `clientName` and `redirectDomain` as optional, omitted when the columns are absent. The screen renders them only when they are set. Pause, revoke and the owner's right to revoke their own token stay the same operations, so the OAuth work can add fields without a second list. `rotate_token` is unchanged here; the OAuth plan already says it refuses a connection. If the OAuth PR merges first, this PR reads the columns it added instead of inventing them.

**Policy rules this PR implements** in `authorise`, because they are not there yet (`authorise.ts:26` throws for any other target):

- `not_self` for deactivate, site disable, and two-factor reset.
- `role_ceiling` for a membership change.
- `access_invariants`: last operator, no site role while the flag is on, `override_site_disable`, two-factor reset blocked when the person reaches a site the caller does not administer.
- `operator_only` for the flag, `deactivate_account`, `reactivate_account`, and the uncut directory.

The operation declares the rule. The service does not call `can()`.

**Site-admin cut-down, in one place.** ADR 0035 step 4, applied by `list_people` and the same writes:

- They see people on sites they administer, and only those memberships.
- They change roles and disable on those sites, at or below their own level.
- They cannot touch an operator, change or disable themselves, or reset two-factor for someone who also belongs to a site they do not administer.
- They invite onto a site they administer, at or below their own level. Adding someone to any other site, and creating an operator, stay operator-only.
- They do not see `/global`, Backups, System, or tokens outside their sites.

### MCP and token scope

Tokens stay site-scoped. `site_ids` null means every site the owner can open. A list means those sites only. There is no new scope and no `/agent/global`. The caller uses `/agent/s/<slug>/mcp`. The slug is the door. The input names the site or the person when the action is not "this site".

A pinned token cannot widen itself. Install-wide writes require `site_ids` null. Anything else is refused with a plain sentence: this token is limited to named sites.

| Action | Tool | Who | Pinned token |
| --- | --- | --- | --- |
| List sites with status, host, last publish, including archived | `list_install_sites` (new) | Operator | Cut to `site_ids` |
| Create a site | `create_site` (exists) | Operator | Allowed. The new site is not added to the token (already true) |
| Archive or restore a site | `set_site_status` (new) | Operator | Only a site inside `site_ids` |
| Server status | `get_system_status` (changed payload) | Operator | Allowed. It is a read of the install the token's owner already operates |
| Backups | `list_backups`, `create_backup`, `create_backup_key`, settings | Operator, after the right change | Allowed for an operator token. A site-admin token loses them |
| People | `list_people` (new) | Operator, or a site admin cut to their sites, then cut to `site_ids` | Cut |
| Membership on a named site | `update_membership` (new; `update_user` remains the per-site tool) | As `list_people` | Only a site inside `site_ids` |
| Operator flag | on `update_membership` / the existing operator field | Operator | Refused unless `site_ids` is null |
| Deactivate or reactivate the account | `deactivate_account`, `reactivate_account` | Operator | Refused unless `site_ids` is null |
| Invite | `invite_user` (exists) | Site admin on the door site, or an operator | Must be usable on the door site, as today |
| Tokens across sites | `list_all_tokens` (new) | Operator | Tokens whose site list intersects `site_ids`, plus tokens with a null list owned by someone the caller can already see on those sites |
| Pause or revoke one token | `update_token`, `revoke_token` | Operator from the global list; site admin still only tokens listed on the door site | The target token's sites must sit inside the caller's `site_ids` |
| Install mailer (PR 3) | `get_install_mail`, `update_install_mail`, `send_install_mail_test` | Operator | Refused unless `site_ids` is null |

`list_tokens` stays "tokens on this site" for Settings → Agents. `set_agents_paused` stays per site.

Do not put global writes on a token just because the owner is an operator. ADR 0031 narrowing applies to operator tokens. A token pinned to one customer site must not archive another site, deactivate a person everywhere, or change the install mailer.

### PR 3 — the install mailer

ADR 0037, on `/global/mail`.

The install mailer is the same config as a site: transport, from address, reply-to, test send, connection status. v1 transport stays Gmail (`server/services/gmail.ts`). Store it in `install.db`, not in a site file and not in site #1's secrets. A small `install_secrets` table (name, ciphertext), encrypted with `SITEBUILDER_SECRET_KEY`, holds the Gmail tokens and the client secret. Non-secret fields (from address, client id, connected account) go in `install_settings`.

`resolveMailer` (`server/services/email.ts:54`):

- This site has a connected mailer: use it.
- It does not: use the install mailer.
- From address: the site's from address when the transport accepts it, otherwise the install default. If the transport refuses the site address, send from the install default and set reply-to to the site address. The site's mail settings record that this happened.
- Neither mailer: send nothing. An invite still returns the one-time link and `emailConfigured: false`. A reset stays the same response whether or not the account exists.

The site Integrations mail section says which mailer is in use: "This site" or "The install mailer (from …)". That sentence is the only change to the site screen.

Password reset uses the mailer of the site the request was made on, otherwise the install mailer. The Google callback for the install mailer is its own path and writes `install.db`. It must not reuse the site callback, which writes the door site's secret (`short-address.ts` already treats the site callback as site-free and then the default site).

Operator only. A pinned token cannot change it (table above). Test send is the same operation the site uses, aimed at the install mailer.

## Files by layer

New work follows `edit_site_part`: handler, operation, repo, composable, page, policy. A defined operation is the GUI path and the MCP path. Do not import a service from a page. Do not call `can()` outside `server/services/policy/`.

**PR 1**

| Layer | Files |
| --- | --- |
| Handler | `server/api/v1/install/sites.get.ts`, `sites/[id]/status.post.ts`, `system.get.ts`. Backups handlers stay; they already call the services. |
| Operation | `server/services/ops/install/list_install_sites.ts`, `set_site_status.ts`, `get_install_status.ts`. Register them. Point `get_system_status` and the sites screen at these. |
| Repo | `server/repos/install-sites.ts` (list, status, last publish already has a writer). Job and file-size reads stay beside the pool, not in the page. |
| Policy | `operator_only` on the new operations. `shared/roles.ts` `backups.manage` admin false. Delete the one-site exception in `requireBackupRight`. |
| Composable | `app/composables/useGlobalSites.ts`, `useGlobalSystem.ts`. `useBackups.ts` stays; its page moves. |
| Page | `app/pages/global/index.vue`, `sites.vue`, `system.vue`, `backups.vue`. Redirects in the old pages or in the route middleware. |
| Shell | `app/utils/settings-areas.ts`, `app/components/builder/AppShell.vue`, `nuxt.config.ts` (`pages:extend` and `routeRules`), `app/utils/site-switcher.ts`, `app/utils/site-scope.ts`. |

**PR 2**

| Layer | Files |
| --- | --- |
| Handler | `server/api/v1/install/people.get.ts`, `people/[id].patch.ts`, `people/[id]/deactivate.post.ts`, `people/[id]/reactivate.post.ts`. Site Users keeps its route and calls `list_people`. |
| Operation | `server/services/ops/people/list_people.ts`, `update_membership.ts`, `deactivate_account.ts`, `reactivate_account.ts`, `list_all_tokens.ts`. `update_token` / `revoke_token` grow the operator lookup. Invite response change in `inviteToSite` / `inviteAndNotify`, still the existing `invite_user`. |
| Repo | `server/repos/identities.ts`, membership queries, token list across sites. Install migration `0008` adds `disabled_by` and `disabled_at` on `memberships`. |
| Policy | Implement `not_self`, `role_ceiling`, `access_invariants` for these operations only. |
| Composable | `app/composables/usePeople.ts`, `useGlobalTokens.ts`. |
| Page | `app/pages/global/people.vue`, `tokens.vue`. `app/pages/settings/users.vue` becomes the cut-down. |

**PR 3**

| Layer | Files |
| --- | --- |
| Handler | `server/api/v1/install/mail.get.ts`, `mail.patch.ts`, `mail/test.post.ts`, `mail/google/start.post.ts`, `mail/google/callback.get.ts`. |
| Operation | `server/services/ops/install/get_install_mail.ts`, `update_install_mail.ts`, `send_install_mail_test.ts`. |
| Repo | `install_secrets` in `server/db/install-migrations.ts`, `server/repos/install-secrets.ts`. |
| Service | `resolveMailer` and `fromAddress` learn the fallback. Domain services still have no permission checks. |
| Composable | `app/composables/useInstallMail.ts`. `useIntegrations.ts` shows which mailer is in use. |
| Page | `app/pages/global/mail.vue`. |

## Acceptance criteria

- An operator opens `/global` from any site, and from a plain `/pages` when they have several sites. The address stays `/global`, not `/s/<slug>/global`.
- A site admin has no Global item. The three old Settings rows are gone. The redirects land on `/global` and the API returns 403.
- A signed-in person with no sites stays on `/no-sites`. `/global` redirects there.
- Sites shows primary host and last publish. Archiving a site removes it from the edge include and from the switcher. Restore puts it back. Files are still on disk.
- System shows every site's queue and database, plus the root domain and zone as read from the environment.
- A site admin cannot list, run or re-key backups, including when they are the only admin of the only site. An operator can.
- `list_people` for a site admin of site A omits site B's memberships and omits people who are only on B. An operator sees both.
- Disabling on one site leaves the person signed in on another. Re-enabling without `override_site_disable` is 409 and names the admin and the time. With the flag, that membership returns. It does not clear `deactivated` on the identity.
- Deactivate ends sessions and pauses tokens. Reactivate does not resume them. The last operator cannot be deactivated or cleared.
- A non-operator invite looks the same for a new email and an email that already has an account.
- A token pinned to site A cannot archive site B, cannot deactivate an account, and cannot change the install mailer. It can list people and tokens only as the table above allows.
- A site with its own mailer sends as itself. A site without one uses the install mailer, and the site screen says so. With neither, an invite returns the link.
- GUI and MCP use the same operations. A page does not decide from `isOperator`.

## Tests

Targeted vitest, then the pre-push `npm run typecheck` and `npm test`.

- `plainPathTarget` leaves `/global` and `/global/sites` alone when two sites exist, and still prefixes `/settings/general`.
- Route: operator `GET /global` is the shell; site admin following `/settings/sites` is redirected and `GET /api/v1/install/sites` is 403.
- Session fixture with no memberships and no operator flag: `/global` ends at `/no-sites`. An operator with no membership loads `/global`.
- `list_install_sites` includes an archived site and `last_published_at`. `list_sites` does not include the archived site.
- Archive then edge include: the hostname is absent. Restore: it is back.
- `get_system_status` returns one entry per site. It does not report only the door site's queue.
- `backups.manage` is false for an admin and true for an operator, one site and two sites. `create_backup` 403 for the admin.
- `list_people`: operator sees both sites; admin of A does not see B; a token with `site_ids: [A]` matches the admin cut even when the owner is an operator.
- Site disable writes who and when. Re-enable without the flag is 409. With the flag, the membership is active. A deactivated identity stays deactivated.
- Last operator: clear flag and deactivate both fail.
- Two-factor reset fails when the person has a second site the admin does not administer.
- Invite: new email and existing email produce the same JSON keys for a site admin. No `existing: true`.
- Pinned token: `set_site_status` on the other site, `deactivate_account`, and `update_install_mail` are refused. `list_people` is cut.
- Mail: site mailer wins; no site mailer uses the install from-address rule; refused site address falls back and sets reply-to; the site status string names the install mailer; neither mailer yields `emailConfigured: false`.

## Docs and changelog

Each PR updates the docs it changes, in that PR.

- `docs/04-gui.md` and `docs/16-operations.md`: Global, the redirects, archive, operator-only backups. The shell PR also corrects the stale sentence that the first site's Domains list is read-only (`docs/16-operations.md` around the Domains paragraph). The code already sets `editable: true` for every site (`server/services/multisite/domain-admin.ts:44`).
- `docs-site/guide/multisite.md` and `docs-site/guide/vps.md`: Settings → Sites and Settings → Backups become Global. The guide still says the first site emails invites and that the first site's domains are read-only. Those sentences are already wrong on `main`. Fix them in the PR that touches the paragraph.
- `docs-site/guide/connect-ai.md` and `docs/agent-gateway.md` when the token list and the new tools ship. Then `npm run agent-docs` and `npx tsx scripts/docs-site-gen.ts`.
- ADR 0035: mark steps 4 and 5 built in the PR that finishes each. ADR 0037: mark the install mailer built in PR 3.
- One changelog fragment per PR, `changes/unreleased/<slug>.md`, one bullet, plain sentences. The system-status bullet says `databasePath` is now the data directory and per-site figures are in `sites`.

## Risks

- **The plain-path rewrite.** Forgetting `plainPathTarget` or `pages:extend` makes `/global` a site page and the API a site API. The two tests above are the gate.
- **`get_system_status` changes meaning.** Connectors that read one database path need the changelog. Do not leave the old field meaning "whatever site was in the URL" while the screen shows every site.
- **Backup right.** A one-site admin who is not an operator loses Backups. That is the ADR. The seeded operator keeps it. Say it in the PR body.
- **Invite sameness.** Hiding `existing` is not enough if a timing or a validation error still differs. The test compares the response for both emails, including the deactivated case for a non-operator.
- **Token lookup.** Widening `requireAgentToken` without the `site_ids` check lets a pinned operator token act on every token. The pin test is the gate.
- **Gmail callback.** Reusing the site callback would store the install grant on whichever site the short address picked.
- **Archive and the edge.** The status flip and `syncEdgeConfig` have to be one request, or the site stays public after the screen says it is off.
- **Policy half-migrated.** Old `users.ts` checks remain for `update_user`. The new operations must not call them and then also call policy, or the two can drift. New writes go through the new operations only.
- **OAuth lands in parallel.** Optional client fields, no `kind` column in this work. If both PRs add a token column, rebase onto the OAuth migration number.

## Size

| PR | Size | Notes |
| --- | --- | --- |
| 1 Shell, sites, system, backups, archive | M | Mostly moving pages and one new list. The routing opt-out is the sharp part. A few days. |
| 2 People, cut-down, tokens | L | Policy targets, the grid, invite sameness, token lookup. About a week. |
| 3 Install mailer | M | New secret store and the fallback rules. A few days. Depends on PR 1 for the screen. |

The roadmap called the whole feature L, four PRs. PR 1 of that list is done. What remains is still L across three PRs.

## PR split

Ship in order. Each is deployable.

1. **Global shell.** Screens, redirects, archive, operator-only backups, install-scoped system status. No people and no mailer.
2. **People and tokens.** `list_people`, the cut-down, account deactivate, tokens across sites. Depends on the shell for `/global/people` and `/global/tokens`.
3. **Install mailer.** Depends on the shell for `/global/mail`. Can be written against PR 1 while PR 2 is in review. Do not start it from the site Integrations page alone, or the operator has nowhere to set the fallback up.

Copy this file into the first PR as `docs/plans/2026-12-global-area.md`.

## Open questions for the maintainer

**Settled 19 Dec (maintainer):** all four as recommended. 1: archive, files kept. 2: root domain and zone read-only from the environment. 3: a pinned token may not run install-wide writes. 4: do not wait. OAuth has since landed (#432 and #434), so the PR 2 tokens screen reads the real `kind`, client name and redirect domain on the token rows and shows connected apps in the same list.

### 1. Is disabling a site an archive, with the files kept?

**Recommendation.** Yes. `set_site_status` flips `active` and `archived`. The edge drops an archived site. Restore puts it back. Deleting files is a later operation, if you ask for it.

**Why.** `archived` is already in the schema and already excluded by the edge, and nothing writes it. Delete needs a backup story and an undo story this feature does not have. Archive matches "disable" in the roadmap without throwing the site away.

### 2. Should the root domain and the Cloudflare zone be editable in Global?

**Recommendation.** No. Show the environment values, read-only. Changing them stays an environment edit and a restart. The Cloudflare API token stays on each site's Integrations page.

**Why.** Those two are read once at boot from the environment (`01.database.ts:68`, `cloudflare.ts:29`). A second copy in `install_settings` will drift from the process that is actually running. The token is already per site, and purge uses that site's secret (`cloudflare.ts:33-40`). Moving the token into the install would change which credential a publish uses. That is a different feature.

### 3. May a token pinned to one site run install-wide writes?

**Recommendation.** No. Archive and membership edits only for sites inside `site_ids`. Deactivate, the operator flag, and the install mailer require `site_ids` null. Reads are cut to the pin. No new scope value.

**Why.** Tokens are site-scoped today (`install-migrations.ts:166`, `token-store.ts:92-93`). ADR 0031 says narrowing applies to operators. A token made for one customer site should not deactivate people on the others or change mail for the whole install. `create_site` already refuses to add the new site to a pinned token. This follows that rule instead of inventing an install scope the OAuth work would then have to map.

### 4. Should this wait for the OAuth connectors plan?

**Recommendation.** No. Build the tokens screen against today's rows. Carry optional client name and redirect domain, and render them only when present. The OAuth PR owns `kind` and the columns. This PR owns the cross-site list, pause and revoke.

**Why.** The connectors plan file was not there yet. The roadmap already says a connection is a normal token row, so one list can show both. Waiting blocks the operator directory on a parallel plan. Shipping a second "connected apps" list would be the thing that has to be thrown away.
