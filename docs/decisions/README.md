# Decision records

Short records of decisions that are locked in. Each has a status, the context, the decision and the consequences. To change one, add a new record that supersedes it. Number 0017 was never used.

The records below 0041 are history. Current truth is [ARCHITECTURE.md](../../ARCHITECTURE.md) plus the Proposed records in the next table. Those records are not accepted until Spencer says so. A follow-up adds the status line on each old file. This index does not rewrite an old decision.

## Proposed, one per theme

| ADR | Decision | Status |
| --- | --- | --- |
| [0041](0041-static-output-and-publishing.md) | Static output and publishing | Proposed |
| [0042](0042-one-core-and-ai-parity.md) | One core and AI parity | Proposed |
| [0043](0043-access-roles-and-tokens.md) | Access, roles and tokens | Proposed |
| [0044](0044-undo-and-audit.md) | Undo for site content, audit for access | Proposed |
| [0045](0045-mail.md) | Mail: Gmail transport, per-site mailbox | Proposed |
| [0046](0046-multisite-install-and-backups.md) | Multisite, install and backups | Proposed |
| [0047](0047-content-model.md) | Validated blocks, page types, custom CSS | Proposed |
| [0048](0048-plugins.md) | Declarative plugins | Proposed |
| [0049](0049-demo.md) | Public demo and its private agent door | Proposed |
| [0050](0050-liquid-glass.md) | Liquid glass | Proposed |
| [0051](0051-stack-and-dependencies.md) | Stack and dependencies | Proposed |

[0040](https://github.com/unkn0wn1/skewstone/pull/290) (delivery pipeline) is the twelfth live record. It is Proposed on that pull request and is not copied here.

## History

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-nuxt.md) | Nuxt as the framework | Accepted |
| [0002](0002-no-varnish-cloudflare-mandatory.md) | No Varnish; Cloudflare recommended (mandatory half superseded) | Accepted |
| [0003](0003-static-output.md) | Static output served by nginx | Accepted |
| [0004](0004-incremental-publish.md) | Compile once, render only changed pages on publish | Accepted |
| [0005](0005-rollback-and-approval.md) | Rollback follows releases; access is the only rule for publishing (no approvers) | Accepted |
| [0006](0006-site-layer.md) | Custom code lives in a `site/` layer, outside core | Accepted |
| [0007](0007-single-site-install.md) | One site per install, operator role, Cloudflare Access in front of the builder | Superseded in part by 0021 |
| [0008](0008-editor-shape.md) | Editor shape for v1 | Accepted |
| [0009](0009-sqlite-drizzle-and-jobs.md) | SQLite with Drizzle, and a job table instead of a queue service | Accepted |
| [0010](0010-zod-versioned-blocks-structured-rich-text.md) | Zod block schemas with versions, and structured rich text | Accepted |
| [0011](0011-named-tracking-integrations.md) | Tracking through named integrations, not a raw script slot | Accepted |
| [0012](0012-ai-panel-screens-v1.md) | Where the AI panel appears in v1 | Accepted |
| [0013](0013-renditions-at-upload.md) | Image renditions are made at upload time with sharp | Accepted |
| [0014](0014-first-party-vue-editor.md) | Build our own Vue editor, do not depend on Gissen or Page Composer in v1 | Accepted |
| [0015](0015-gmail-workspace-mail.md) | Send mail through Google Workspace and the Gmail API | Accepted |
| [0016](0016-xai-oauth.md) | Optional Sign in with xAI (device code, off by default) | Accepted |
| [0018](0018-agent-gateway.md) | Agent gateway: one REST API and one MCP server; a token acts as its owner (rules only narrow; tokens per person since 0031) | Accepted |
| [0019](0019-custom-css.md) | Custom CSS: author text, sanitiser, prefix at render; CSS follows parent edit right (supersedes admin-only gate; see ADR 0005) | Accepted |
| [0020](0020-plugins.md) | Declarative plugins an admin installs, with no public marketplace | Accepted |
| [0020 addendum](0020-addendum-public-demo.md) | Public demo: one sandbox per visitor, reset of the caller only | Accepted |
| [0021](0021-multisite.md) | Multisite is core: a database file per site, one login with a role per site, plugins unique to each site, domains per site (per-site tokens superseded by 0031; policy and accounts by 0035; token lifecycle by 0036; mail by 0037) | Accepted (amended) |
| [0022](0022-preview-links.md) | Preview links: read-only draft links on a separate host, pinned, off by default (D3 people-only superseded by 0030) | Accepted (amended) |
| [0023](0023-demo-agent-door.md) | A private agent door on the public demo: tailnet only, sandbox-scoped, capped tokens | Accepted |
| [0024](0024-skewstone-com-own-install.md) | skewstone.com runs as its own install on the same host until multisite can host a second site | Accepted |
| [0025](0025-multisite-delivery-plan.md) | Multisite delivery plan: eight stages, smallest first; skewstone.com moves in at stage 7 | Accepted |
| [0026](0026-liquid-glass-preview.md) | Liquid glass components, vendored, on a design preview page only | Proposed |
| [0027](0027-liquid-glass-per-site.md) | Liquid Glass on published sites: per-site toggle, hooks in the markup, one injected runtime | Accepted (amended 6 Dec 2026) |
| [0028](0028-local-backups.md) | Install-wide local backups with checksums; optional encryption with a dedicated backup key; honest run status | Accepted |
| [0029](0029-every-write-undoable.md) | Undo covers site content (pages, blocks, sections, media, brand, nav, page types, publishes). Access settings are audited, not undoable (amended 15 Dec 2026) | Accepted (amended) |
| [0030](0030-preview-links-role-parity.md) | Preview links follow access, not principal kind (supersedes 0022 D3) | Accepted |
| [0031](0031-person-scoped-tokens.md) | An agent token belongs to a person (install.db); each call is for the site in its URL, authorized by `canOnSite`; optional narrowing to sites (supersedes per-site tokens in 0021 and 0018) | Accepted |
| [0032](0032-credential-actions-follow-role.md) | Credential actions follow the role alone; `create_token(owner_user_id)` stays inside the role ceiling; deny rules narrow; step-up considered and deferred | Accepted |
| [0033](0033-page-ot-stays-gui-only.md) | `apply_page_ops`, `undo_page_op` and `list_page_ops` stay GUI-only: the editor's page OT, a deliberate exception to 0005 parity | Accepted |
| [0035](0035-one-policy-path-and-one-account-per-person.md) | One policy path in core; one account per person; install-level sign-in; the operator flag; site admins invite and disable on their own sites (supersedes parts of 0021). Companion notes on pluggable authentication | Accepted |
| [0036](0036-agent-token-lifecycle.md) | A token is the person and can only be narrowed; 90-day expiry unless "never" is chosen at mint time; revoke; pause tokens minted by others when the owner becomes an operator | Accepted |
| [0037](0037-mail-per-site.md) | Mail is per site, with an optional install-level mailer as the fallback (supersedes 0021's install-level mailer) | Accepted |
| [0038](0038-audit-log.md) | The audit log is a first-class, append-only record (access changes, publishes, rollbacks and undos; channel and token id, never a secret) | Accepted |
| [0039](0039-core-operations-layer.md) | One core operations layer: `invoke()` is the one way in and authorises every principal; one REST API generated from the registry serves the GUI, the CLI and any app with the same bodies; no separate agents API; MCP tools come from the same registry and call `invoke()` in process; held by tests (shape decided by Spencer, 15 Dec 2026) | Proposed |
| [0040](0040-delivery-pipeline.md) | Delivery pipeline: CI is the gate, Husky runs the same checks first, staging pulls a green main, content installs are upgraded with a rollback | Proposed |
