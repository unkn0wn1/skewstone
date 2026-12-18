# 0005: Rollback follows releases, and approval rules for small teams

- **Status:** Accepted. The approval rules and the agent amendment below are superseded by the amendment of 2 December 2026, "Access is the only rule".
- **Date:** 2026-11-17
- **Superseded in part (2 Dec 2026):** the approval half is gone. There is no submit, approve, send back or self-approval setting: whoever can edit something publishes it, and a page is live only at a public address (never empty, a bare GUID, or under the reserved `/_test/` prefix, which nothing serves). Releases and site rollback (admin only) stand as written below. See [agent-gateway.md](../agent-gateway.md) and [14-api.md](../14-api.md).

## Context

There were two rollbacks that disagreed. Page rollback works through the database (make an old version the draft, approve it). Site rollback switched the `current` symlink, which left the database thinking newer versions were live, so the next publish would quietly bring them back. Approval rules for small teams were also undecided.

## Decision

### Releases are the record of what is live

- Every release stores a **manifest**: the exact page version ids, site part version ids, brand pack version, theme and render bundle id it was built from.
- **Page rollback** is unchanged: preview an old version, "Restore this version" makes it the new draft, and it goes through normal approval.
- **Site rollback** switches the symlink **and** sets the database "published" pointers to match the release manifest, in one transaction, then purges Cloudflare fully. Drafts newer than the release are kept as drafts, not lost.
- **Emergency rollback:** admins can roll the whole site back to any kept release **without a second person**. It is logged in the audit log with a required reason, and every approver gets an email.
- Media is stored once in a shared, append-only folder outside releases. A media file is only deleted when no kept release and no version uses it.

### Approval rules

- **Editors** can never approve their own work.
- **Approvers and admins** cannot approve their own drafts by default.
- **Self-approval** is a site setting (Settings > Workflow), off by default. The setup wizard asks how many people approve; if the answer is one, it is switched on.
- When self-approval is used, the blocking checks (see [17-testing-and-budgets.md](../17-testing-and-budgets.md) and [04-gui.md](../04-gui.md)) must still pass, and the publish log marks the release "self-approved".
- **Approval is pinned to a version.** The approver approves the exact version they reviewed. If the draft changes after submission, the review is withdrawn and must be resubmitted.

## Consequences

- One source of truth: the release manifest. Database and files cannot drift.
- Incidents can be fixed by one admin in seconds, with an audit trail.
- One-person organisations are not blocked, and larger teams keep a second pair of eyes.

## Amendment, 2026-11-20 ([ADR 0018](0018-agent-gateway.md))

Approval now has a second legitimate source and undo a second shape, both for the agent gateway:

- **Approval by rule.** An agent token with a matching `publish` rule (or an active always-allow) can approve the review for a change it made. The review records `decided_by = agent:<token id>`, the rule in the decision comment, `self_approved = false`, and the audit action `review.approved_by_rule`. The blocking checks still apply and cannot be overridden. A change that touches a money section, or sits on someone else's unpublished work, is never approved by rule.
- **Admin undo of an agent change.** An admin can undo a published agent change in one step. It restores the earlier content as a new change that is published straight away, with the audit action `review.approved_admin_undo`. It is refused if the pages were published again since; the whole-site rollback above is still the tool for that.
- Editors still cannot approve their own work, and approval is still pinned to a version.



## Amendment, 2 December 2026: Publish is the last gate

The two-person review workflow and the self-approval site setting are removed.

- **Publish is the last human gate.** Anyone whose role can publish a thing (approver, admin, or an operator in god mode) publishes it directly. Editors can still edit drafts; they cannot publish. Brand and Design and page types stay admin (and operator) to publish.
- **Custom CSS** still needs `design.css` (admin, or an operator) to go live. That is a permission, not a second person.
- **The assistant cannot publish.** An agent token only publishes when its own confirm-and-rule checks allow it (`via: 'agent'`). If the rules do not allow auto-publish, the change stays waiting and a person with publish rights confirms it. Locked assistant rules are unchanged.
- **Existing data.** A migration withdraws leftover pending reviews and returns in-review targets to their resting state (draft, published, or unpublished). Old `workflow.selfApproval` values are stripped on read (12 Dec 2026: removed from the settings schema entirely). The `reviews` table is kept as the publish log (who published what, including agent publishes by rule). Historical pending/sent-back rows remain readable.
- **The approver role stays.** It is still the ladder step that can publish pages and site parts, unpublish, manage embeds, redirects, and so on. This branch has no separate `plugin.install` permission (plugin install is admin `settings.manage`). The role name is not deleted.
- Page rollback still makes an old version the new draft; a person with publish rights then clicks Publish. Emergency site rollback is unchanged.

## Amendment, 2 December 2026 (second): access is the only rule

This supersedes the amendment above ("Publish is the last gate") where they differ, the agent-gateway amendment of 20 November 2026 (approval by rule, the floor, always-allow), and the SAL-45 rule that an AI must confirm before it publishes. Spencer decided this knowingly.

**The rule.** If a principal can see and edit something, it can draft it **and publish it**. That covers a page, a menu, a banner, the header or footer, a template, the brand, a redirect, or any other site content. There are no approvers.

- **No separate publish right.** The `page.publish`, `page.submit` and `review.decide` rights are gone from `shared/roles.ts`. Publishing a thing needs the right that edits it (`page.edit`, `sitePart.edit`, `template.edit`, `brand.edit`, `redirect.manage`). Taking a page offline is the same right as editing it (`page.unpublish` is `editor`). Editors can therefore publish and unpublish pages.
- **One core, one check.** A human in the builder, the builder's AI assistant and an agent token reach the same services (`publish-now.ts`, `pages.ts`, `site-parts.ts`, `brand.ts`, `templates.ts`, `redirects.ts`) and are checked by the same `can(actor, action)` with the **user's own actor**. The AI acts strictly as its user, never with more access. No route, tool, or UI component has its own permission logic that bypasses or duplicates the core. UI buttons that hide for some roles use the same `can`.
- **The AI-specific locks are removed.** The assistant's publish throw, `submit_for_review` in the never-tools, the `aiSessionId` content guards in the content services, the rollback guard, the agent's confirm-before-publish, `request_publish` and the `goes_to_review` outcome, agent publish and review rules, the money floor, always-allow, the custom CSS publish gate, and the "someone else's unpublished work" floor. An agent's `publish_change` publishes. The assistant has a `publish` tool in the page, template and brand tasks.
- **The core is the only gate, so edit-time rights still bite.** Custom CSS needs `design.css` (admin) to **write**, for every principal, and then publishes with the section. The blocking checks (missing alt text and so on) apply to every publisher. `overrideReason` on a blocking check is open to anyone who may edit.
- **Audit stays.** Every publish writes `publish.requested` (and later `*.published`) with the actor and `via`: `human`, `ai` (an assistant session) or `token` (an agent token acting for its owner). An operator's publishes also carry `operator: true`. The `reviews` table is the publish log: rows are born `approved`, with `decided_by` the person (or `agent:<token id>`) and a comment naming how it was published.
- **Philosophy: responsibility sits with the user, and the API enforces access only.** The server does not decide whether a change is wise. It decides whether the principal may make it, records who did, and makes undo easy. If we want an AI to follow a process (draft, show a preview, confirm before publishing several pages or a delete), we **hint** it in the MCP server instructions and in the tool descriptions (publish, undo, create several pages, remove, bulk edit) as "not enforced, just good practice". It is never checked.
- **No gates for AI (2 Dec 2026, Spencer).** The agent never-list is removed. An agent token has exactly its owner's access, and the only thing that narrows it is the deny rules the owner chose. Gone: the never-list constants in `shared/agent/rules.ts` (`NEVER_BLOCK_TYPES`, `NEVER_PROP_KEYS`), its enforcement in the gateway for `DonationEmbed` and `Embed` sections and the `embed`, `source`, `campaignId` and `badgeHtml` props (including nested ones), the plugin `agent.writable` and `agentNever` enforcement, the `never_list` error code, and the `agent_access`, `agent_can_create` and `skipped_protected_sections` fields. The guidance survives only as soft hints: `get_site` returns `good_practice` suggestions, `list_components` and `get_page` show a plugin author's `plugin_author_hint`, and the MCP instructions say "not enforced, just good practice". Theme, site settings, users, tokens and site-wide code have no agent tool. That is a missing capability, not a locked door, and adding one later would be checked by `can()` like any other. The core still validates content the same for everyone (a donation form still needs a registered embed, block schemas stay strict).
- **What stays, on purpose.** (1) Per-token deny rules, which only narrow a token, chosen by the owner. (2) Token rate limits and auto-pause after repeated blocked attempts (deny rule or forbidden). (3) `edit_component` rejecting a `css` prop, which is routed to `set_block_css` so custom CSS keeps its one write path. Items (3) and (4) of the earlier list (a person approves `update_soul` and `propose_plugin`; non-content `aiSessionId` guards) are removed by the amendment below.
- **Roles, the ladder.** operator (the flag) = everything on every site. admin = site settings, users, menus, brand, installing plugins, plus everything below. editor = page types, plugin settings and content. publisher = content and pages. Each role drafts and publishes whatever it can edit. Built and stored under these names by the fourth amendment below. See [04-gui.md](../04-gui.md#roles).
- **Data.** Migration 0008 returns agent changes waiting in `review` to `open` and clears always-allow switches. Saved agent rules of `publish` or `review` still parse and are dropped on save.

## Amendment, 2 December 2026 (third): full equality of tools

Spencer: "we should have full equality of the tools. I would like a user to be able to ask an agent to update anything and everything, even admin mode." This extends "access is the only rule" from site content to site management.

**The rule.** Whatever a person can do in the builder or the API, an agent token can do for the same person, through the same core service and the same `can(actor, action)` with the owner's own actor, audited with `via`. The only thing that narrows a token is the owner's deny rules (and the rate limits). If the owner is an operator, the token is an operator in the same way (god mode, operator actions).

- **Tools added** ("Manage the site", `server/services/agent/admin-operations.ts`): settings and domain, secrets (write-only), AI personality, agent alerts, mail and Google and xAI connections, users (list, invite, role, operator flag, deactivate), agent tokens (list, update, pause, revoke, pause-all), brand, theme and site-wide CSS (draft and publish), page types, plugins (install from files or from the repository, enable, disable, remove, settings, remove data, decide a pending install), redirects, embeds, deleting, restoring and unpublishing pages, page versions, deleting media, menus and banners (create), releases and rollback, audit log, memory, backups, job status, and, for operator owners, system status. They call the same services the routes call. Shared reads and writes live in `server/services/site-admin.ts`.
- **Gates removed.** `update_soul` applies at once as the owner's own change, and `propose_plugin` is replaced by `install_plugin`, which installs as "Self-installed" like a person's upload. The non-content `aiSessionId` and `actor.agent` guards are gone from Gmail, settings, secrets, email, soul, backups, xAI sign-in, memory, users, tokens and agent alerts. The builder assistant's `remember` saves directly.
- **New deny actions.** `manage_settings`, `manage_users`, `manage_tokens`, `manage_brand`, `manage_plugins`, `manage_redirects`, `manage_pages`, `manage_media`, `manage_backups` and `manage_memory` (plus `rollback_site`, `read_audit` and `operator`). An owner closes an area with a deny rule. Rules scoped to some pages or parts do not apply to these site-wide actions; an unscoped rule does.
- **What stays, on purpose.** (1) Deny rules, rate limits and auto-pause. (2) Secrets are never returned: secrets and the alert signing secret are write-only, alert addresses are shown as host only, and the audit entry for a tool call keeps the tool name and reason but never the input. (3) Replaced 7 Dec 2026: an admin or operator token can mint and rotate tokens (`create_token`, `rotate_token`) and sees the new secret once, never above its own rights ([ADR 0018](0018-agent-gateway.md#amendment-7-december-2026-tokens-mint-tokens)). (4) A token cannot change its own access, rules, limits, expiry or address list, or un-pause itself, because that would undo the owner's own deny rules. It can pause or revoke itself and manage other tokens. (5) Restoring a backup stays the offline `npm run backup -- restore` step, for people too. (6) Replaced 12 Dec 2026: `admin_undo_change` is an ordinary manage tool (`settings.manage` / `can()`), on MCP and REST as well as the builder; a publisher stays forbidden. A token undoes its own changes with `undo_change`. (7) Rules in the core that bind every principal: only an operator grants the operator flag, a plugin that asks for outside origins waits for an operator, the demo-mode limits, and the last-admin rule.
- **Old data.** Pending soul and plugin proposals from before this change can still be approved or rejected by an admin. Nothing creates new ones.
- **Builder assistant.** Its sessions stay bound to one page, template, brand or image (ADR 0012). That is focus, not a permission. Site management goes through an agent token, which has the tools. `NEVER_TOOLS` now lists only what nobody has in the product (run code, fetch a URL for the server, send arbitrary email, write raw HTML).

## Amendment, 2 December 2026 (fourth): the ladder is built; one address rule

Decided by Spencer (2 Dec 2026, 16:53 BKK) when the Kate branch (`test/kate-publisher-usecase`, `fix/no-test-url-reference`) was merged onto main.

- **Ladder:** Operator (the flag, god mode) > Admin > Editor > Publisher. The stored roles are `publisher`, `editor`, `admin` (and `none` with the operator flag). `approver` is gone: migration `0010_role_ladder.sql` makes every approver an admin, active, invited or deactivated. `template.edit` moved down to Editor, `sitePart.edit`, `embed.manage`, `redirect.manage`, `media.delete`, `release.read` and `review.read` moved up to Admin, and pages (edit, publish, take offline, delete and restore from the bin) are open to Publisher.
- **Plugins:** `plugin.configure` (settings and the site's plugin CSS) is Editor and up; `plugin.install` (install, approve, turn on or off, uninstall, remove data) is Admin only. The agent tools follow the same `can()` (`save_plugin_settings`, `set_plugin_css` for editors; `install_plugin` and the rest for admins).
- **One address rule:** a page must have an address before it is published. Any address will do (a placeholder, a test path, a GUID). `sealPageForPublish` refuses with `validation_failed` (`needs_address: true`) when it is unset, so the builder, the API, the assistant and agent tokens all meet the same error. Kate's `confirm_url` / `confirmation_required` step and the "no GUID or reserved `/_test/` address" rule are dropped (that prefix stays reserved and not served).
- **Tools:** main's full-equality admin tools win. Kate's `save_page_type` and her narrower publisher-token variants are dropped (use `define_page_type`, `update_page_type`, `make_page_type_live`). Kept from her branch: a token can be made for another active user (`ownerUserId`), so a publisher's AI acts with her role, and `get_site` lists `can_update` / `cannot_update` for the owner's role.
- **Unchanged:** section and brand CSS stay admin only (`design.css`, ADR 0019). Kate's branch had opened CSS to the edit right; main's rule was kept pending a decision.

## Amendment, 2 December 2026 (fifth): CSS follows the parent edit right

Decided by Spencer (2 Dec 2026, 18:20 BKK). This supersedes the fourth amendment's "Unchanged: section and brand CSS stay admin only" note, and the earlier "Custom CSS needs design.css to write" line in the second amendment.

- **Section (component) CSS** follows `page.edit`. If you can edit the section, you can edit its CSS. Publishers and editors included, plus the assistant and an agent token acting as its owner.
- **Brand (site-wide) CSS** follows `brand.edit`, which stays Admin. It is a field of the brand document, not a separate permission.
- The `design.css` action is removed. Publishing CSS still needs only the right to edit the thing, as in the second amendment.

## Amendment, 2 December 2026 (sixth): Editors do everything except settings

Decided by Spencer (2 Dec 2026, 18:34 BKK).

- **Editor** can do everything except settings: menus, header, footer and banner (`sitePart.edit`); Brand and Design, including site-wide CSS (`brand.edit`); plugins, including install, enable, disable, uninstall and remove data (`plugin.install` and `plugin.configure`); and page types (`template.edit`, already Editor).
- **Admin** can do all of that plus settings (`settings.manage`, users, redirects, releases, emergency rollback, the audit log, site-wide assistant memory, backups and secrets).
- **Operator** is unchanged: the flag is still god mode.
- This supersedes the earlier "only Admin installs plugins" split (fourth amendment) and the fifth amendment's "brand CSS stays Admin". Brand CSS still follows `brand.edit`; that right is now Editor.

## Amendment, 2 December 2026 (seventh): Editors also get forms, media delete, and publish history

Decided by Spencer (2 Dec 2026, 18:52 BKK).

- `embed.manage`, `media.delete` and `review.read` move down to Editor. Publishers still cannot manage forms and embeds, bin media, or read the publish history.
- Settings stay Admin, as in the sixth amendment.

## Amendment, 13 December 2026: no token ban on the admin change screens

- **Root cause.** `requireAdmin` in `server/services/agent/admin.ts` still threw for any `actor.agent` before the role check, so the change list, a change's detail, its preview and the agent audit were person-only even for an admin token. That is a separate rulebook for tokens, which this ADR rules out.
- **Parity.** Those four reads now gate on `settings.manage` / `can()` alone, with the same error for a person and a token. `list_agent_audit` is an `ADMIN_OPERATIONS` read (as `agent_presets` in #179); the GUI calls the shared op. The change list, detail and preview stay builder screens: tokens read their own changes with `list_changes` / `get_change` and undo anyone's with `admin_undo_change`.

## Amendment, 12 December 2026: agent rule presets on MCP

- **Parity.** The ready-made deny-rule presets are the vocabulary Settings uses when creating a token. `agent_presets` is an `ADMIN_OPERATIONS` read gated by `settings.manage` / `can()`, for a person and for a token. The GUI calls the shared op. `list_agent_audit` stays on the admin screen: that list is a separate read and was not part of this change. The admin-screen ban on `requireAdmin` is unchanged, so listing every change, the audit, and the preview stay person-only.

## Amendment, 12 December 2026: in-app notifications on MCP

- **Parity.** Reading the signed-in person's bell is an ordinary read. `list_notifications` lives in `OPERATIONS` with no role gate: the rows are that person's, the same query the builder used. The GUI calls the shared op (`allowGui` / `runGui`); there is no GUI-only twin. A publisher token and an admin token each see only their own rows, matching a session with that id. A principal with role `none` is not forbidden.

## Amendment, 12 December 2026: page briefs on MCP

- **Parity.** The new-page interview is an ordinary content tool. `start_page_brief`, `get_page_brief`, `answer_page_brief` and `build_page_brief` live in `OPERATIONS` with the same `can(actor, 'page.edit')` gate the builder used (`get_page_brief` is a read with that override, because the builder does not use `page.read`). The GUI calls the shared ops (`allowGui` / `runGui`); there is no GUI-only twin. MCP inputs are snake_case and include `reason` on the writes. The builder body stays camelCase (`brief_id`, `saveAsTemplate`) and omits `reason`.
- **Tokens.** A publisher token runs the interview and gets the same draft page as a publisher session. Saving a page type still needs `template.edit` (editor and up); a publisher's `save_as_template` is ignored, on both surfaces. A principal with role `none` is forbidden with the same error as a session with that role. A token that denies `manage_brand` is refused before any page is written when it asks to save a type, the same as `define_page_type`.
- **Undo.** `build_page_brief` does not invent an undo. A token's build and a session's build both compose `create_page` (`runInChange` / `runInChangeAs`, one content change, draft undo). The session row has `tokenId` null. `discard_change` bins the page while the change is open. After Publish has sent that change and it has gone live, `undo_change` takes the page offline. A publish with no such open change is the `publish_page` snapshot (ADR 0029). A saved type is `createTemplateDraft`, the service `define_page_type` runs: a draft, no change row until `publish_page_type`. See ADR 0029. `start_page_brief` and `answer_page_brief` are exempt: a billable model call that stores the interview only. Nothing is published, and the spend cannot be recalled.

## Amendment, 12 December 2026: site domains on MCP

- **Parity.** Listing and changing this site's addresses are ordinary admin tools. `list_domains` and `change_domain` live in `ADMIN_OPERATIONS` with action `manage_settings`, the same `can(actor, 'settings.manage')` gate the builder used. The GUI calls the shared ops (`allowGui` / `runGui`); there is no GUI-only twin. MCP `change_domain` takes an audit `reason` and, when marking an address failed, `fail_reason`. The builder body still sends `reason` as that failure note and omits the audit reason.
- **Tokens.** An admin token may list and add, retarget, or remove addresses on this site over MCP/REST. A publisher token is forbidden exactly like a publisher session. Confirm and fail stay operator-only for every principal (person or token): that is the edge, not an agent ban. The old `actor.agent` throw on domain changes is removed.
- **Undo.** `change_domain` is exempt (ADR 0029). Domain verification and the edge config are external side effects and are not restored by `undo_change`.
- **Left in the builder.** `list_sites` and `create_site` stay GUI-only. Token site scoping is a separate change. (Since done: both are shared ops with ADR 0031.)

## Amendment, 12 December 2026: media crop and alt suggestions on MCP

- **Parity.** Storing a crop and asking the configured model for alt text are ordinary media tools. `approve_media_crop`, `suggest_media_alt` and `suggest_media_alt_batch` live in `OPERATIONS` with the same `can(actor, 'media.upload')` gate the builder used (publisher and up). They have no manage action: an `edit_sections` deny rule does not close them, matching `set_alt_text`. The GUI calls the shared ops (`allowGui` / `runGui`); there is no GUI-only twin. MCP inputs add `reason`. The builder body omits it. Crop fields are already snake_case.
- **Tokens.** A publisher token may crop and request suggestions over MCP/REST. A principal with no content role (`none`, not an operator) is forbidden exactly like a session with that role. Every real membership role may upload, so that is the denial.
- **Undo.** `approve_media_crop` is snapshot (ADR 0029): undo deletes the new crop or puts the previous rectangle back. The suggest ops are exempt. They spend a model call and store nothing until `set_alt_text`.
- **Chat.** `crop_media` stays chat-only. It proposes a rectangle for a person to adjust. It does not store a crop. Storing one is `approve_media_crop`.

## Amendment, 12 December 2026: soul proposals on MCP

- **Parity.** Reading the personality and deciding leftover proposals (rows from before 2 Dec 2026; nothing creates new ones) are ordinary admin tools. `get_soul`, `list_soul_proposals`, `approve_soul_proposal` and `reject_soul_proposal` live in `ADMIN_OPERATIONS` with action `manage_settings`, the same `can(actor, 'settings.manage')` gate the builder used. The GUI calls the shared ops (`allowGui` / `runGui`); there is no GUI-only twin. MCP inputs are snake_case (`current_hash`); the builder body stays `currentHash` and omits `reason`.
- **Tokens.** An admin token may read the full personality and approve or reject a leftover proposal over MCP/REST. A publisher token is forbidden exactly like a publisher session. New personality text still goes through `update_soul`.
- **Undo.** Approve and reject are snapshot (ADR 0029). Undo of an approval restores the prior personality and the proposal's prior status.

## Amendment, 12 December 2026: `admin_undo_change` on MCP

- **Parity.** Full equality of tools (third amendment) covers admin undo. `admin_undo_change` lives in `ADMIN_OPERATIONS` with action `manage_settings`, the same `can(actor, 'settings.manage')` gate the GUI used. The GUI calls the shared op (`allowGui` / `runGui`); there is no GUI-only twin.
- **Tokens.** An admin token may undo another principal's published change over MCP/REST. A publisher token is forbidden exactly like a non-admin session. Own-change undo stays `undo_change`.
- **Root cause.** `requireAdmin` had banned `actor.agent` for every admin-change screen. Undo now uses a `can()`-only gate so tokens are not blocked after the tool is listed.

## Amendment, 18 December 2026: designer, and words versus look

Decided by the maintainer (18 Dec 2026). This does not rewrite the earlier amendments. It states the rule from this date.

- The stored role value `editor` is `designer`. Install migration `0006_role_designer.sql` rewrites memberships. New input does not accept `editor`. A copy of a site file from before migration 0013 still loads: the copy maps `editor` to `designer`.
- `sitePart.content` is publisher. It covers menu items (add, remove, reorder, rename), banner text, link and on/off, and footer words and contact details. Publishing that kind of change uses the same right.
- `sitePart.edit` stays designer. It covers the header, menu photo tiles, banner colour, footer layout and which menus a footer shows, and adding or deleting a site part.
- Section CSS is `block.css`, designer, not `page.edit`. Site-wide CSS stays `brand.edit`.
