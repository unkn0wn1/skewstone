# 0046: Multisite, install and backups

- **Status:** Proposed
- **Date:** 2026-12-15
- **Supersedes:** [0007](0007-single-site-install.md), [0021](0021-multisite.md), [0028](0028-local-backups.md)
- **Retires, as plans:** [0024](0024-skewstone-com-own-install.md), [0025](0025-multisite-delivery-plan.md)

## Decision

One install, many sites. One SQLite file per site, plus `install.db`. One login, a role per site. Plugins belong to the site. Domains belong to the site. The install is Compose.

One site per install is no longer the rule. Cloudflare Access in front of the builder is recommended, not required.

Backups are install-wide. One run copies `install.db` and every site file, with checksums. Encryption uses a dedicated backup key and is optional. A run reports what it actually did. Restore is an offline command.

skewstone.com is still its own install on the same host. Moving it onto this install, and per-site domains after that, is unfinished work. It is not a standing architecture rule, and the stage list that tracked it is not a live decision. Tokens do not live in the site file. They live in `install.db` ([0043](0043-access-roles-and-tokens.md)).

## Today and target

**Today.** One install, many site files, `install.db`, a role per site, and install-wide backups are in `server/services/multisite/` and `server/services/backup.ts`. skewstone.com is still its own install (`deploy/skewstone-www/`).

**Target.** The constitution and the backup rule are the target, and they are built. Moving skewstone.com onto this install is unfinished work, not a rule of this record.

## Consequences

- Backup tests and the multisite tests are the gates.
- A test cannot see which machine hosts skewstone.com. Do not add one.
- Delivery of upgrades is [0040](https://github.com/unkn0wn1/skewstone/pull/290).
