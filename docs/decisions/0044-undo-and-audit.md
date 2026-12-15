# 0044: Undo and audit

- **Status:** Proposed
- **Date:** 2026-12-15
- **Supersedes:** [0029](0029-every-write-undoable.md), [0038](0038-audit-log.md)

## Decision

Site data must be reversible. That is content, pages, blocks, sections, media, brand, navigation, page types, menus, settings, domains, the site itself and publishes. The reverse is undo, or, for a large delete, a soft delete kept for 30 days. That window is `bin_cleanup` for pages and media, operator-only `delete_site`, and `remove_plugin_data`. Secrets are an exception to that reversibility. `write_secret` is a one-way overwrite: the old value is not kept, and no prior ciphertext is retained. It is credential-level. Role controls it. The audit row records the name and who, never the value. Every site-data action is also written to the audit log. The gap between that and the code is the table in [0042](0042-one-core-and-ai-parity.md) section 5. Every mutating operation declares `draft`, `snapshot` or `exempt`. `tests/agent-undo-policy.test.ts` walks the registry.

Global and user-level commands need not be reversible. That is users, roles, the operator flag, invites, agent tokens (including pause-all) and account deactivation. Role alone controls them. They are still audited. Undoing one would hand the access back.

Site rollback switches the release symlink and the database pointers together (`rollbackSite` in `server/services/publish.ts`).

The audit log is append-only. One writer. A fixed set of fields. Channel and token id, never a secret. Retention is the only delete. The record covers access changes, publishes, rollbacks and undos.

What runs today is `audit()` in `server/services/audit.ts`. The triggers that refuse update and delete are not in `server/db/`. Four call sites still insert their own SQL: `server/services/sign-in.ts`, `server/services/multisite/sites.ts`, `server/services/multisite/site-templates.ts` and `server/services/multisite/import.ts`.

## Today and target

**Today.** `tests/agent-undo-policy.test.ts` checks the declaration. `audit()` in `server/services/audit.ts` is the writer most calls use. The four raw inserts remain. There are no append-only triggers. Undo is not in the same transaction as every write.

**Target.** Site data is reversible, by undo or by a soft delete kept for 30 days, and audited. The 30 days cover binned pages and media, operator-only `delete_site`, and `remove_plugin_data`. Secrets are the exception: `write_secret` stays a one-way overwrite, audited by name and who, never the value. User-level and global commands stay exempt and audited. Undo and the audit row are written in the write's transaction ([0042](0042-one-core-and-ai-parity.md), plan PR 7). The triggers, the field allowlist and a single writer are the ADR 0038 step in that plan. Site deletion is not a 30-day soft delete today (`discardSite` removes the directory at once).

## Consequences

- The declaration test is the gate for undo.
- The append-only triggers and a ban on raw inserts are the gate for audit. Do not mark that gate enforced until they exist.
