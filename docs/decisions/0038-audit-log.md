# 0038: The audit log is a first-class, append-only record

- **Status:** Accepted (Spencer, 15 Dec 2026)
- **Date:** 2026-12-15
- **Touches:** [0005](0005-rollback-and-approval.md) (one operation for the GUI, REST and MCP; a token is its owner), [0009](0009-sqlite-drizzle-and-jobs.md) (the retention job), [0021](0021-multisite.md) (a database file per site, plus `install.db`), [0028](0028-local-backups.md) (a backup copies both), [0029](0029-every-write-undoable.md) (access settings are audited, not undoable), [0031](0031-person-scoped-tokens.md) (a token lives in `install.db` and can reach many sites), [0032](0032-credential-actions-follow-role.md) (a backup key is stored as a fingerprint)

## Context

Spencer agreed on 15 December 2026 that the audit log is a first-class record. The same day's amendment of [ADR 0029](0029-every-write-undoable.md) takes access settings out of undo: users, roles, the operator flag, invites, agent tokens (including pause-all) and account deactivation. Undoing one of those would hand the access back. The log is the safety net. Restoring access is a new change, checked by `can()` like any other operation (ADR 0005).

Today the log is a side effect of `audit()` in `server/services/audit.ts`. The site table and the `install.db` table do not share a shape, nothing refuses an update or a delete, and there is no decision that says what a row must hold. [ADR 0035](0035-one-policy-path-and-one-account-per-person.md), [ADR 0036](0036-agent-token-lifecycle.md) and [ADR 0037](0037-mail-per-site.md) (accepted 15 December 2026) assume the fields this record locks: the actor, the channel (`gui`, `ai`, `token`, `oauth`), the token's id and name, and never any part of the token value. This record adds `system` for work that has no person.

This record supersedes the sentence in ADR 0029's 15 December amendment that said there was no separate audit ADR. It does not change what 0029 makes undoable. It supersedes the sentence in ADR 0031 §5 that puts creating, changing and revoking a token in the site file where the call ran. Use of a token stays in that site file. The credential's own row moves to `install.db`, with the person.

## Decision

### What is recorded

Every access-setting change, always, whether or not the caller supplied a reason:

- an invite, and accepting an invite
- a role change, a membership status change, and deactivating or reactivating the account
- granting or clearing the operator flag
- creating, updating, rotating, revoking or auto-pausing an agent token, and pause-all on a site
- a password set or reset, and a two-factor reset (the fact only)

Every publish, every whole-site rollback, and every undo. The writers that already call `audit()` keep doing so (pages, brand, plugins, media, settings, login, blocked token calls, and the rest). They use the same entry shape.

Each entry holds:

| Field | Meaning |
| --- | --- |
| Actor | The person's identity id. Null when the channel is `system`. |
| Channel | `gui`, `ai`, `token`, `oauth` or `system`. |
| Token | When the channel is `token` or `oauth`: the token id and the token name. Both null for `gui`, `ai` and `system`. |
| Operator | True when the actor is an operator. |
| Operation | The registry op (`update_user`, `publish_page`, `rollback_site`, `undo_change`) or a stable name when there is no op (`invite.accepted`, `auth.login`, `auth.password_reset`, `audit.pruned`, `site.rebuilt`). |
| Site | The site id when the call had one. |
| Target | Type and id of the thing that changed (the person, the token, the page, the release). |
| Changes | The changed fields only, each as `{ before, after }`. A create has `before: null`. A revoke has `after: null`. |
| Reason | The caller's reason, at most 500 characters, the same bound as the MCP `reason` field. Null when none was given. |
| Time | ISO 8601, from `ctx.now()`. |

`gui` is a builder session (today's `viaOf` value `human`, and `Principal.via === 'gui'`). `ai` is the builder assistant. `token` is a minted agent token. `oauth` is an app connection. `details.via` is `oauth`, and `details.agent` holds the connection's id and name. The earlier sentence that those were null assumed there was no local token row. A connector connection is a token row. The 0035 notes describe a different design and are not this channel. `system` is a job, the retention run, or a CLI with no person. Old rows stay readable: `actor_type` `user` reads as `gui`, `ai` as `ai`, `agent` as `token`, `system` as `system`.

A page document, a brand document or a plugin document stays in its own table. The audit entry records the field names and the small values (a role, a status, a hostname, a version id), not a second copy of the document. If the allowlisted before-and-after would exceed 8 KiB, the entry stores the field names and `truncated: true`.

**Never a secret.** No token value, no token prefix, no password, no password hash, no two-factor secret, no invite token, no reset token, no backup key (the fingerprint only, as ADR 0032 already says), no secret value (the secret's name only, as `secret.updated` already does).

Enforced in `audit()`, which is the only writer:

- Each operation has an allowlist of field names (`AUDIT_FIELDS` beside `server/services/audit.ts`). A key outside that list is refused, and nothing is inserted.
- A denied key is refused even if it is added to an allowlist. Denied names, case-insensitive: `password`, `passwordHash`, `secret`, `secretHash`, `totp`, `totpSecret`, `token`, `tokenValue`, `prefix`, `inviteToken`, `resetToken`, `hash`. The exceptions are the exact keys `tokenId` and `tokenName`.
- A string value that starts with `sbt_` is refused.
- `tests/audit-record.test.ts` feeds a password, a hash, a two-factor secret, an invite token, a reset token, a full `sbt_` value and an 8-character prefix, and asserts the throw and an empty table. It also asserts the allowlist contains none of the denied names. The existing token tests that stringify `audit_events` and reject the secret stay.

Raw inserts into either `audit_events` table go through `audit()` so the allowlist applies. That includes sign-in, site create, site import and kit apply, which today write SQL of their own.

### Append-only

No operation updates or deletes an entry. `undo_change` does not rewrite the entry of the write it undoes. The retention job is the only delete, and it cannot update.

Both tables (the site file and `install.db`) get these triggers. ADR 0009 keeps Drizzle columns portable. The triggers are the SQLite enforcement of this record, not a column type. A later Postgres port uses a trigger or a grant with the same rule: the application role may insert, and only the retention path may delete.

```sql
CREATE TRIGGER audit_events_no_update
BEFORE UPDATE ON audit_events
BEGIN
  SELECT RAISE(ABORT, 'audit_events is append-only');
END;

CREATE TRIGGER audit_events_no_delete
BEFORE DELETE ON audit_events
WHEN NOT EXISTS (
  SELECT 1 FROM sqlite_temp_master WHERE type = 'table' AND name = 'audit_prune_permit'
)
BEGIN
  SELECT RAISE(ABORT, 'audit_events is append-only');
END;
```

The retention job, on its own connection, creates `TEMP TABLE audit_prune_permit (ok INTEGER)`, inserts the `audit.pruned` row, deletes rows older than the cutoff, and drops the temp table. The update trigger has no escape. A second connection cannot see the temp table, so its `DELETE` aborts.

`tests/audit-append-only.test.ts` asserts that `UPDATE` aborts, that `DELETE` aborts without the temp table, that `DELETE` of an old row succeeds with the temp table, and that `UPDATE` still aborts with it. A search test fails if any application file runs `UPDATE` or `DELETE` on `audit_events` outside the retention module.

### Where it lives

One row, in the database that owns the subject. The two tables share the columns above.

**The site file** holds an event about that site: a publish, a rollback, an undo, a page, the brand, a plugin, a domain, site settings, pause-all (it is a switch on that site, ADR 0031), a membership change on that site (role, invite onto this site, membership deactivated), and any call a token made on that site. The call's row carries the token id and name. It is not the credential's history.

**`install.db`** holds an event about the install. These outlive one site file, and a token or an operator flag is not a site object:

- a site created, imported or deleted
- the operator flag granted or cleared
- an identity created, deactivated or reactivated (the account, not one membership)
- an agent token created, updated, rotated, revoked or auto-paused
- an invite accepted (the account becomes active; the password is not stored)
- a password set or reset, and a two-factor secret enabled, disabled or reset (the fact only)

An install row stores `site_id` when the call had a site, so a site admin can be shown the rows that touch that site.

This split is the one ADR 0021 already drew (site events in the site file, operator-level events in `install.db`), with the install set named. Content provenance stays in the site file that a site import copies. A token and the operator flag live in `install.db` (ADR 0031, ADR 0021) and reach every site the person can open, so their history lives in that same file and survives replacing any one site database.

Deactivating one membership writes a site row. Deactivating the account writes an install row. Granting the operator flag writes an install row. A password set or reset, and a two-factor change, write an install row: those credentials sit on the identity. Sign-in and a failed two-factor attempt stay in the site file, because they happened on that site. Inviting a new person writes both an install row for the identity and a site row for the membership. Inviting someone who already has an account writes the site row only. Accepting the invite writes the install row. The site file does not get a second copy of an install event.

### Who can read it

Operators read everything. Site admins read entries for sites they administer. An editor or a publisher cannot. The right stays `audit.read`, which is admin in `shared/roles.ts`. An operator passes `can()` for every action.

The AI reads exactly what its token's owner could. The owner is the actor on the call (ADR 0005, ADR 0031). A deny rule of `read_audit` still narrows the token. The same forbidden error is returned for a token and for a session with that role.

One operation for the whole log: `read_audit_log`, implemented by `listAudit`. The GUI, REST (`GET /agent/v1/manage/audit` and the builder route) and MCP already call it through `invoke`. The name stays `read_audit_log`. `list_agent_audit` stays the activity list (agent events on this site, ADR 0005). It calls `listAudit` with that filter, so both readers share the union and the output cap. The builder assistant does not grow a copy of either; site management stays on the token (ADR 0005).

`listAudit` returns one page of one union, newest first:

- For a site admin: every row in this site's table, plus the install rows that touch this site. An install row touches this site when its `site_id` is this site, when it is a token whose reach includes this site (an unrestricted token counts when its owner can open this site), when its target is an identity with a membership here (a deactivation, a password row, a two-factor row), or when it is an operator-flag row (the flag reaches every site).
- For an operator: every row in this site's table, and every install row. Another site's file is read by calling the same operation in that site's context. Operators already open every site. One call stays bounded to one site plus the install table.

Filters: operation, channel, actor id, target type, target id, token id, and a from/to time. Page size defaults to 25 and is at most 100, which is the cap the input schema already has. Changes JSON is at most 8 KiB. One call is at most 100 rows.

### Retention

The default is **400 days** (`AUDIT_RETENTION_DAYS`). Access changes cannot be undone, and a small organisation often notices a bad grant at the next annual look, which can slip a few weeks past the year. Four hundred days keeps a full year plus that slip. It is longer than the 90-day holding of assistant message text ([12-ai-harness.md](../12-ai-harness.md)), because that store is conversation and this one is the access record. It is short enough that a site file does not keep every page edit forever; the content itself remains in versions and releases.

Pruning is a system job (`audit_prune` on the job table, ADR 0009), run daily, once per database file. The channel is `system`. The job inserts `audit.pruned` first, with the cutoff and the count, then deletes rows whose time is older than the cutoff, through the temp-table escape above. The new row is inside the window, so it stays. The next run records the removal of prune rows that have themselves aged out.

Backups include the log. ADR 0028 copies `install.db` and every site database whole, and both copies contain `audit_events`. A later backup format that lists tables still copies both audit tables. Restore puts the log back with the data. Pruning the live database does not rewrite old backups. Backup retention (48 hours, then 14 daily and 8 weekly) is shorter than 400 days, so a backup does not become a second, longer log.

### Not undoable

The log is exempt from undo. No snapshot capture includes audit rows. No op deletes or rewrites one. `describe_op` is unchanged for the writes themselves; those follow ADR 0029.

An undo of site content writes its own entry. The operation is the undo (`undo_change`, or `rollback_site` for an emergency rollback). The target is the change or the release. The reason is the one the caller gave. The earlier entry stays as it was.

## Consequences

- Access settings that ADR 0029 will not undo have a defined record: who, which channel, which token by id and name, what changed, why if a reason was given, and when.
- A secret has no field to land in. The allowlist and `tests/audit-record.test.ts` are the check.
- A site admin investigating one site does not need the other sites' files. An operator does not get a second, unbounded dump of every site file in one response.
- The implementation is a later change. This record does not add the triggers, the job, or the columns. `audit()` still writes today's row. The undo boundary in ADR 0029 is unchanged.

## Follow-ups, checked 15 December 2026

Checked against `main` at `38f767a` (#275) and `d256268` (#284). #284 is the accepted text of 0035–0037 and does not change `audit()`.

One before-and-after is in the code. Clearing the operator flag and setting a role in the same call writes a single `user.operator_cleared` row whose details hold `before: { isOperator, role }` and `after: { isOperator: false, role }` (`server/services/users.ts`, commit `7712286`). Every other access write is still the old shape: `user.updated` stores the patch, `agent.token.updated` stores field names, and pause-all stores nothing.

Still open, and still the work that makes `audit()` match this record:

- Accepting an invite writes no row (`acceptInvite` in `server/services/auth.ts`, `acceptSiteInvite` in `server/services/multisite/invites.ts`).
- A domain change stores the hostname only. The caller's reason is not on the audit row (`changeSiteDomain` in `server/services/multisite/domain-admin.ts`).
- There is no channel column, no allowlist, and no trigger that refuses `UPDATE` or `DELETE`. Preview-link rows still store an 8-character secret prefix.
- A password reset writes no row (`resetPassword` in `server/services/auth.ts`).
- `listAudit` reads the current site file only. There is no retention job.
