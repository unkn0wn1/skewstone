# 0035: One policy path in core, one account per person across sites, operator is god mode for people and tokens

- **Status:** Proposed. Spencer made the decisions below on 14 Dec 2026. It becomes Accepted when this PR is merged.
- **Date:** 2026-12-14
- **Supersedes in part:** [0021](0021-multisite.md), see [What changes from 0021](#what-changes-from-0021).
- **Touches:** [0005](0005-rollback-and-approval.md), [0015](0015-gmail-workspace-mail.md), [0018](0018-agent-gateway.md), [0028](0028-local-backups.md), [0031](0031-person-scoped-tokens.md), [0032](0032-credential-actions-follow-role.md).
- **Number:** 0034 belongs to the open Columns section proposal (PR #270).

## Context

On `main` (`5f1e6e5`):

- **Permission rules live in many places.** The table is `ACTIONS` in `shared/roles.ts`, but decisions are also made in `canOnSite`, `principalOnSite` (`server/services/multisite/principal.ts`), `requireRight` (`server/services/site-admin.ts`), `requireCan` (`server/utils/api.ts`), `requireBackupRight` (`server/services/backup.ts`), the token ceiling helpers in `server/services/agent/tokens.ts`, and inline `isOperator` checks (about 76 uses in 27 server files). The app has 49 `can(`/`isOperator` uses of its own. `invoke()` and `tests/api-v1-thin-adapters.test.ts` already keep most routes thin, but nothing stops a client from deciding.
- **People have two sources of truth.** `install.db` `identities` and `memberships` are the authority, but each site file keeps a `users` row with its own status, password, 2FA and last sign-in. The 14 Dec invite, "pending" and last sign-in bugs come from the copies drifting.
- **Sign-in is tied to a site.** `openSession` (`server/services/sign-in.ts`) resolves the actor on the site in the URL, so a person with no role on site #1 gets a 401 there.
- **The operator flag and a site role can disagree on screen.** `effectiveRole` (`shared/roles.ts`) makes an operator admin everywhere, but the Users screen lets you set Publisher on an operator.
- **Mail is per site in the code**, although 0021 listed it as install level.

## Decision

1. **Core decides; GUI, REST, MCP and chat are thin clients.** They authenticate, parse, call `invoke()` and render. They make no permission decision, read no operator flag and look up no memberships. The browser only shows controls from a `capabilities` list the server sends (in `/auth/me` and `get_site`).
2. **One policy module, `server/services/policy/`.** It is the only code that reads `isOperator`, a membership role or a token's narrowing.
   - `resolvePrincipal(install, identityId, siteId, via, narrowing?)` builds the one `Principal` (today's `principalOnSite` plus token fields).
   - The `Principal` keeps **both** the stored membership role and the effective actor. Today `principalOnSite` returns an `Actor` whose role `actorOf` has already replaced with `admin` for an operator, so the stored role is lost. The two existing `Principal` types (`shared/roles.ts`, `server/services/agent/principal.ts`) merge into this one.
   - `authorise(principal, action, target?)` is the one decision, in this order: (1) identity active, and a membership on the site unless an operator; (2) token narrowing, which can only remove and applies to operator tokens too; (3) **invariants that hold even for operators**: no site role on an operator, the last operator cannot clear their own flag or be disabled, no self-lockout; (4) operator allows all; (5) the role ladder (`ACTIONS` stays as data); (6) target rules for everyone else: role ceiling, site-admin scope, ownership rules such as today's service-level checks. Rule 3 runs before rule 4, otherwise operator-on-operator refusals would be dead code.
   - Each registry operation maps to an action through `operationRight` (`server/services/agent/discovery.ts`), which the policy module takes over, together with `canCallOperation`'s capability list. Today `invoke()` checks rights on the token path only, and the GUI and chat paths rely on the service. Step 2 makes `invoke()` call `authorise` on every path, and services stop importing `can`. Jobs and scripts pass a `Principal` or an audited `system` principal.
   - Operator checks that are not role checks (domain confirm or fail in `multisite/domain-admin.ts`, plugin origin confirmation in `plugins/lifecycle.ts` and `plugins/install.ts`, `create_site`) become named operator-only actions in the same table.
   - Enforced by tests: the thin-adapter test also scans `app/` and the REST and MCP adapters; only the policy module reads the operator flag in decision code (writes, fixtures and the `platform_operator` column are exempt); every mutating operation maps to an action or is annotated `self` or `public`; a parity test gives the same allow or deny on GUI, REST and MCP for each role and operator combination.
3. **One account per person, many sites.** `identities` stores who a person is (including password, 2FA, last sign-in, operator flag). `memberships` stores access. No duplicate accounts per site. The site file `users` row is a foreign key stub (id, email, name) and is never read for status, password, 2FA or last sign-in.
   - **Sign-in is install level:** authenticate the identity, then choose a site from the list it can reach. One admin login, one site switcher limited to reachable sites. An invite link goes to setup, then to the right login.
   - `list_sites` returns every site the identity can reach, with its level on each, and `get_site` carries the same list as `reachable_sites`. For a token, both are cut to its `siteIds`, so a pinned token never sees sites it must not (0031). `get_site` already has `owner_is_operator`, so no new operator field is added.
   - **Removing a membership does not end the session** (it is an install session). The removed site answers 404 as today. `/auth/me` and the site list must be served outside that per-site 404 so the person can still reach the switcher, or a plain "no sites yet" page.
   - Operators edit a person on one account screen with a two-column picker: site on the left, level on the right (None, Publisher, Editor, Admin).
4. **A token is the person.** It has no role or powers of its own. On every call its principal is `resolvePrincipal(owner, site in the URL, token narrowing)`. Raising a person from Publisher to Editor raises their tokens at once; lowering or removing access lowers or stops them. An operator's token carries operator powers. A token's own settings only narrow (read or draft, deny rules, limits, IP list, site list, expiry), as in 0031. A token has no role cap or operator scope: that is not part of this model. An AI key has its owner's rights on that site, minus those narrowings. The minting rules in 0031 and 0032 stay (never above the minter, never for a higher role, never for an operator unless you are one). They say who may mint, not a power stored on the token. `siteIds` still limits an operator token. A token minted by someone else for a person who later becomes an operator is **paused until the owner resumes it**, because the minter holds its secret (proposed, see open points).
5. **Operator is a global god-mode flag** (`identities.platform_operator`): all actions on all sites and all global settings, for people, tokens and the AI. While it is on, the site role is not used, so it cannot silently coexist with one: the UI shows an **Operator** badge and the role control reads "Operator: site role not used", and core refuses to set a site role on an operator (`operator_role_ignored`, "Clear the operator flag first"). The stored role is kept. Only an operator sets or clears the flag, audited as today.
6. **Site admins are site-local.** No Global settings (operators only: sites, backups, system, Cloudflare, plugin trust, people directory). A site admin gets a cut-down Users view of people on sites they administer, showing only memberships on those sites. They can change roles and disable users on their own sites. **Disable removes the membership on that site only**, on site #1 as on any other (today site #1 deactivates the whole identity and signs the person out everywhere; that changes). They cannot create users, add an existing person to a site (both operator only for now), touch an operator, set a role above their own, change or disable themselves, or reset the 2FA of a person who also has access to a site they do not administer (2FA is per identity). These are target rules in the policy module, so the view, REST and MCP agree. MCP `list_users` and `update_user` stay per site (the site in the URL, 0031). The cross-site view is a new core operation, `list_people`, cut to the sites the caller administers and, for a token, to its `siteIds`. Backups and the backup key become operator only (a site #1 admin can run them today, ADR 0028 and 0032).
7. **Mail stays per site.** Each site keeps its own transport and from address. An invite goes through the mailer of the site it was issued for. With no transport, nothing is queued and the response carries the one-time link and `emailConfigured: false`. Password reset is requested logged out on the single admin host, so it has no source site. Proposed rule: use the mailer of the oldest site the person belongs to that has one, give the same response whether or not the account exists, and if none has a mailer an operator issues a link. This sends an install-wide link through one site's sender, which is the cost of per-site mail (open point). `emailConfigured` is from PR #276, not yet on `main`.

## What changes from 0021

| 0021 said | Now | Why |
| --- | --- | --- |
| Install level includes "email delivery", one mailer for invites, resets and system mail. | Mail is per site. | Spencer's decision. It matches the code. |
| `can(principal, siteId, action)`, called wherever a rule is needed. | One `authorise` in a policy module. Clients and services do not decide. | Rules drifted into 52 service files and the browser. |
| People live in install.db, with a people projection in each site file that sign-in, invites and the Users list can read. | The site file row is a stub. Install is the sole authority. | The two copies caused the 14 Dec bugs. |
| One login, "the site chosen by the URL and checked against memberships". | Kept for requests. Sign-in itself is install level with a site switcher. | A person with no role on site #1 could not sign in. |
| Operator is god mode. | Same, now explicit for tokens and AI, and a site role is refused while the flag is on. | A role control that does nothing misleads. |
| `users.manage` (admin) invites people and sets roles. | Site admins change roles and disable on their own sites. Only operators create users or add people. | Spencer's decision, for now. |
| `backups.manage` lets a site #1 admin run install-wide backups and create the backup key (0028, 0032). | Operator only. | Backups hold every site, and a site admin is site-local. |

Not changed: a database file per site, plugins and domains per site, no inheritance between site and install settings, the token rules in 0031 and 0032.

## Consequences

- **Good:** one place to read, test and audit every rule; GUI, REST and MCP cannot disagree; role changes reach tokens at once; one account per person.
- **Cost:** the refactor touches about 52 service files and 27 files with `isOperator`. The parity and grep tests come first.
- **Behaviour changes:** site admins lose invite (GUI and MCP `invite_user`) and, on site #1, backups; disabling a person on site #1 no longer deactivates their account; setting a site role on an operator is refused; sign-in no longer needs a role on site #1; `get_site` and `list_sites` list every reachable site (new fields are additive, `owner_role` keeps its meaning).
- **Risk:** an operator token reaches every site (within its `siteIds`), so revoke is the control. `list_tokens` shows the owner's operator flag.
- **Open points** (assumed here, to confirm): the last-operator guard; pausing tokens minted by others when their owner becomes an operator; the reset-mail rule in decision 7; adding an existing person to a site being operator only.

## Migration outline

No token is migrated (existing operator tokens on Publisher rows are left alone). Each step is its own PR.

1. **In progress elsewhere (not part of this PR):** PR #276 (invite accept, last sign-in, no-mail link), PR #277 (invite link checked on load), install-level sign-in with the site switcher, the operator badge.
2. **Policy module:** add it with the parity, grep and registry tests, route existing checks through it with no behaviour change, add `capabilities`.
3. **One authority for people:** break the write loop (`syncInstallFromSite` in `phase1.ts` overwrites identity fields from the site file, and `ensurePerson` in `multisite/sites.ts` writes status back to the site row) so install writes the stub and never the reverse; the `users` row becomes a stub; a reconcile report (install wins); memberships left `invited` for an active identity become `active`. This step changes stored data, so it takes a backup first.
4. **Site admin scope and the operator rule:** cut-down Users view, operator-only create and add, the refusal, the picker.
5. **Global settings** at `/global` for operators; old `/settings/sites`, `/settings/system` and `/settings/backups` redirect.
6. **Contract,** after a backup and a week's soak (a new migration; the 0013 `copyAccessBeforeDrop` is a precedent for backup-then-drop, not reusable code): drop `users.password_hash`, `users.totp`, `users.last_login_at` and the site file `sessions` and `auth_tokens`.

Duplicate emails: `identities.email` is unique. Only importing a standalone install can create them, and `server/services/multisite/import.ts` already merges by email: the existing account wins, source operators are not promoted, and a membership conflict is updated. Step 3 lists any site file password that differs from its identity.
