# 0029: Every mutating write is undoable (or explicitly exempt)

- **Status:** Accepted (structure, change log, area PRs, and final rename / `describe_op` undo kind landed). **Amended** 15 December 2026: undo covers site content; access settings are audited, not undoable.
- **Date:** 2026-12-12

## Context

A core product promise is that every change is undoable. Page and site-part content already flow through agent changes: draft, `publish_change`, and `undo_change` (plus admin undo). Many manage writes — settings, brand publish, page types, redirects, embeds, plugin config, media delete/replace, and related builder-only ops — still apply live immediately. `undo_change` cannot reverse them.

ADR 0005 keeps responsibility with the person and makes undo easy. That promise is incomplete while manage writes sit outside the change log.

The amendment of 15 December 2026 narrows the promise to what makes up the site. Access settings are audited, not undone.

## Decision

### Every mutating registry op declares `undo`

Mutating ops (`level` of `draft`, `decide`, or `manage`) must declare an `undo` field on the operation definition. Read ops declare nothing. The type system requires the field on writers; a registry walk test fails if any mutating op omits it.

`undo` is a discriminated union:

| Kind | Meaning |
| --- | --- |
| `{ kind: 'draft' }` | The write already participates in draft → publish → undo (pages, site-part content, brand/page-type drafts, builder OT, and the decide ops of that pipeline). |
| `{ kind: 'snapshot', capture, restore }` | Before `invoke` applies the write, it captures the prior state of **exactly** the touched entity, stores that snapshot in the change log `undo_change` reads, and undo dispatches to `restore`. |
| `{ kind: 'exempt', reason: string }` | Security or irreversible ops, or external side effects that cannot be recalled. They stay audited. |

### Change log

One site-scoped table: `changes` (renamed from `agent_changes`). Under ADR 0005 there is no separate "agent" change — every change is a user change. `token_id` and `session_id` are optional provenance (token / builder chat); `owner_user_id` is required. Rows carry `kind`:

| kind | Meaning |
| --- | --- |
| `content` | Page / site-part drafts, as today (`targets` JSON). |
| `snapshot` | Prior state of a manage write (`snapshot` JSON; shape owned by the op's capture/restore). |

`undo_change` (and admin undo) dispatches on `kind`. Content keeps the existing restore-and-publish path. Snapshot restore is wired per area PR as that area's `TODO(0029)` exemptions go. There is no second change log.

Snapshot undo re-authorizes as the **original op** under the undoer's principal (`can()` / token deny rules for that op), not only as `undo_change`. Owning the change row is not enough: a demoted admin must not restore an `update_settings` they can no longer perform. (`update_user` left the undoable set on 15 December 2026; see the amendment.)

Content undo (`kind: 'content'`) likewise re-authorizes as the original write(s): `page.edit` / `sitePart.edit` / `page.unpublish` as needed, plus the token's deny rules for each recorded action on each target (not merely `undo_change`). Emergency `rollback_site` already requires `site.rollback` on the actor who rolls back.

Note, 18 December 2026: a site-part undo is checked the same way as the write. Menu, banner and footer words need `sitePart.content`. A header, or a change to the look, needs `sitePart.edit`. Section CSS needs `block.css`.

`invoke` does not capture snapshot writes until an area PR lands capture/restore.

### How undo lands (match content)

Verified today for content: `undo_change` restores each target's prior published version into the draft, then **publishes that undo as a new change** (`sendChange`), so the live site reverts within the normal publish path. It refuses if a later publish has overwritten the change. Created pages are taken offline.

Snapshot restores match that outcome for live manage writes: restore the prior entity state and ship it the same way content undo does (for settings-like entities that have no separate draft, restore + queue rebuild / public projection update). For entities that already use draft/publish (brand, page types), undoing a publish restores the prior live version through the same publish path, leaving draft/published pointers consistent. A restored settings (or similar) write that affects the public site marks the site needing rebuild the same way content undo's publish does — not a separate "dirty" flag; the observable state is unpublished-vs-live pointers and/or a queued rebuild.

### Media delete

Media delete and page delete are soft delete into a bin (`deletedAt`). Each write records a **snapshot** change; `undo_change` (or admin undo) restores the item. Browse the media bin with `list_media` (`deleted: true`) and the page bin with `list_pages` (`deleted: true`). There is no separate restore or list-deleted op for either. Undoing a page delete that took a live page offline puts that exact sealed version live again via `publishPage({ versionId })` (same helper as unpublish undo) when the old path is free; unpublished draft edits stay draft. If the old path or parent is taken, restore reuses the bin helper: the page comes back as a draft at a free `-restored` address (`moved: true`) and is not made live (the live URL would change). If the bin row was purged, undo fails with a conflict.

### Exemptions

Only security or irreversible ops (password, TOTP reset, token revoke/rotate/create, OAuth disconnect that revokes a stored credential, preview-link revoke, session-ending kills), and external side effects that cannot be recalled (sending mail, firing a test webhook, starting domain/OAuth verification, billable probe calls). `checkpoint_page` and `add_review_comment` are exempt too: a named checkpoint and a review comment are additive history and conversation, and neither changes the published page or site part. Credential revocation must not be snapshot-undoable: undoing would silently restore a secret or share URL the person chose to revoke. ~~`update_token` is not in that set: it never destroys a secret, and restoring prior access, rules, expiry or paused state is what calling `update_token` again would do (refuses if the token was revoked or rotated since; never un-revokes). `invite_user` is snapshot-undoable while the invite is still unaccepted: undo deactivates via the same `update_user` path and invalidates invite links; the email already sent is not recalled. After accept — or any sign-in for an `active: true` account — undo refuses with a conflict (deactivate with `update_user` instead). Re-inviting the same email reuses the deactivated row.~~ **Superseded 15 December 2026:** users, roles, the operator flag, invites and agent tokens, including `update_user`, `invite_user`, `update_token` and pause-all, are not undoable. See the amendment below. Those credential ops set `revokesCredential: true` on the registry entry, which the type system ties to `undo.kind === 'exempt'` (no hand-kept name list for the exempt check). Each exemption carries a human reason string. Any remaining `TODO(0029)` is a CI failure. The admin undo GUI op is `admin_undo_change` (`admin_undo_agent_change` kept as an alias), since under ADR 0005 every change is a user change.

### Surfaces

The rule covers every op `invoke` can run: MCP/REST `OPERATIONS`, `CHAT_ONLY_OPERATIONS`, and `GUI_ONLY_OPERATIONS`. Helpers may default `{ kind: 'draft' }` for `draft` / `decide` levels; `manage` ops must state `undo` explicitly.

### Rollout

1. Structure (this ADR + required field + registry test that lists TODO gaps). No behaviour change.
2. Generalize the one change log (`agent_changes` → `changes`, optional token/session, `kind` + `snapshot`). No behaviour change.
3. One PR per area, merged green before the next: settings and brand; page types, redirects and embeds; plugins config / enable / disable; media (soft delete via snapshot undo, replace, metadata); anything left. Site-parts / nav content writes already use the draft → publish → undo pipeline (`DRAFT_UNDO`), so they need no separate snapshot area. Each implements capture/restore, removes that area's TODOs, and adds behaviour tests (GUI + MCP principals) plus at least one end-to-end check against the running app where the area is user-visible.
4. Final PR: `TODO(0029)` fails CI; docs and changelog; MCP `describe_op` shows each op's undo kind; rename `admin_undo_agent_change` → `admin_undo_change` (alias kept).

## Consequences

- Agents and people can trust that a mutating tool is reversible, or see an explicit reason when it is not (`describe_op.undo`).
- Any leftover `TODO(0029)` fails CI; the permanent exempt set is listed by reason on each op.
- Snapshot and content undo re-authorize as the original write under the undoer's principal.
- A page brief's build has no undo of its own (12 December 2026). The page is a `create_page` content change on both surfaces: a token row and a session row (`tokenId` null) with the same targets. `discard_change` bins it while the change is open, and `undo_change` after publish takes it offline, refusing if a later publish overwrote it. Publish sends that open change when it is the caller's one open content change for the page. A page type saved from the brief is a `define_page_type` draft: `undo_change` applies only after `publish_page_type`, and a later publish of that type blocks undo of the earlier one. Undoing the page leaves the type. `start_page_brief` and `answer_page_brief` are exempt (a billable interview; nothing is published).
- `publish_page` and `publish_site_part` are snapshots taken at publish, for a session and for a token (13 December 2026). The row stores the prior live version, or that it was not live. `undo_change` puts that version live again, or takes a first publish offline, and refuses if a later publish overwrote it. Draft edits stay in the draft. When the caller already has exactly one open content change that includes the target, Publish sends that change and does not also write a snapshot.
- The builder `edit_site_part` autosave is the draft pipeline, like page OT (13 December 2026). The draft document is the record until publish. `publish_site_part` is the snapshot `undo_change` restores. An autosave does not open a content change.

## Amendment, 15 December 2026: undo covers site content; access settings are audited

Spencer decided this on 15 December 2026. It narrows the promise in Context to what makes up the site, and it supersedes the Exemptions sentences that made `update_token` and `invite_user` snapshot-undoable. Credential exemptions already in Exemptions (password, TOTP reset, token create, rotate and revoke, and the rest of that list) stand. This amendment does not move mail setup or domains onto the list below.

Who did what is [ADR 0038](0038-audit-log.md) (accepted 15 December 2026). The stored row is still the one `audit()` writes today (`server/services/audit.ts`): actor, action, time and target, until the follow-ups in 0038 land. [ADR 0005](0005-rollback-and-approval.md), [ADR 0018](0018-agent-gateway.md) and [ADR 0021](0021-multisite.md) already require that record for publishes, token calls and operator actions. [ADR 0035](0035-one-policy-path-and-one-account-per-person.md) and [ADR 0036](0036-agent-token-lifecycle.md) point here for the trail. This amendment does not depend on 0038 for the undo boundary.

### Undoable

Everything that makes up the site:

- pages
- blocks
- sections
- media
- brand
- nav (header, footer, menus and the banner)
- page types
- publishes

The undo is there so that if someone messes up a site or loses content, an operator, an admin or an AI can look at it and restore it. Publish of a page, a site part or the brand stays a snapshot, as in the consequences above. Draft content stays on the draft pipeline.

### Not undoable

Access settings:

- users
- roles
- the operator flag
- invites
- agent tokens, including pause-all (`set_agents_paused`)

These are audited instead. The record says who changed what, when and why. Undoing an access change is a security hazard, because undoing a revoke quietly gives the access back. Restoring access is a deliberate new change, made by someone allowed to make it, and authorised by the token's role like any other operation ([ADR 0005](0005-rollback-and-approval.md): the AI and a user follow one rule).

The operator flag is static. It must be cleared before a person's site role can change. Core refuses that change with a 409 otherwise. A request that clears the flag and sets the role together is that deliberate change, not an undo.

Ops in this set declare `{ kind: 'exempt', reason }`. Ones that already revoke a secret (`create_token`, `rotate_token`, `revoke_token`, `reset_user_totp`) keep `revokesCredential: true`. The others are exempt without that flag. `describe_op` shows the reason. `undo_change` does not restore them.

`update_user`, `invite_user`, `update_token` and `set_agents_paused` are not undoable, and each writes an audit entry. An older snapshot row is refused with a 409, and the changes list hides Undo through the server's `undoable` flag.

### How a later setting joins this list

Other settings, such as mail setup and domains, can join the not-undoable list later, one at a time. Each joins by an amendment to this record that adds that one setting to the list above and says why. A setting stays undoable until an amendment names it. Sending mail and starting domain verification stay exempt for the external-side-effect reasons already in Exemptions; that is not the same as putting mail setup or domains on this list.

## Update, 17 December 2026

Discarding an open change that created a page and pages inside it puts menus and other edits back first, then removes the inner pages before the pages that contain them. Undoing a published change takes those pages offline in the same order. A page that still has a page inside it that this change did not create is still refused.
