# API contract

**Draft, but the basis for the v1 code.** The builder's HTTP API (`/api/v1`), served by Nitro. It is a **thin adapter**: most routes call `invoke(ctx, guiPrincipal(actor), name, raw)` and do not hold business logic. The same registry ops back MCP, agent REST and builder chat ([02-architecture.md](02-architecture.md#one-middle-tier), [12-ai-harness.md](12-ai-harness.md#tools)). Permanent HTTP exceptions (auth, binary upload/stream, OAuth, AI SSE) are listed in `server/api/v1/ALLOWLIST.md` and enforced by `tests/api-v1-thin-adapters.test.ts`. Entities are in [13-data-model.md](13-data-model.md).

## Conventions

- Base path **`/api/v1`**. JSON in and out, UTF-8. On an install with several sites ([16-operations.md](16-operations.md#multisite)) every route except sign-in, sign-out, invite, password, health, the demo checks and the Google mail return is also under **`/api/v1/s/<slug>/`** (for example `/api/v1/s/harbour/pages`). `/api/v1` alone is the only site, or, for a signed-in browser, the last site that session opened (or the landing site). A site the person is not a member of answers 404. With no session and several sites, `/api/v1` answers 401 and names the site in the address. The agent gateway uses `/agent/s/<slug>/mcp` and `/agent/s/<slug>/v1/…`. `/agent/mcp` is the only site, or a token limited to exactly one site. A token for several sites, or a call with no token, answers 410 and the message names `/agent/s/<slug>/mcp`. One AI token works on every site its person can open, with their role there, unless it is limited to some sites (`siteIds`); see [ADR 0031](decisions/0031-person-scoped-tokens.md).
- **Auth:** a session cookie (`sb_session`, `HttpOnly`, `Secure`, `SameSite=Strict`). No tokens in local storage. An `Authorization: Bearer` header on `/api/v1` is refused; API tokens use the `/agent` door. `GET /openapi.json` (signed in) is the operation list for this door.
- **CSRF:** cookies are `SameSite=Strict`, and every request that changes something must have an `Origin` header matching the builder's own origin.
- **Validation:** Zod on the op's input inside `invoke` (routes do not re-implement domain checks).
- **Permissions:** `can()` inside `invoke` for every principal. The GUI hiding a button is never the protection. **Access is the only rule** ([ADR 0005](decisions/0005-rollback-and-approval.md)): there is no separate publish permission, so whoever may edit a thing may publish it, and a human, the assistant and an agent token are all checked by the same core with the user's own rights. Section CSS (`set_block_css`) needs `block.css` as well as `page.edit`, so it is designers and up. Site-wide CSS is a field of the brand and follows `brand.edit` (designers and up).
- **Lists** take `page` and `pageSize` (default 25, maximum 100) and return `{ items, page, pageSize, total }`.
- **Times** are ISO 8601 UTC.
- **Ids** are prefixed strings ([13-data-model.md](13-data-model.md#conventions)).

## Errors

One shape for every error, written so the GUI can show `message` to a person as is, and the AI can read `fields` and fix its call.

```json
{
  "error": {
    "code": "validation_failed",
    "message": "The heading is too long. Keep it under 80 characters.",
    "fields": [{ "path": "ops.0.props.heading", "message": "Must be 80 characters or fewer." }]
  }
}
```

| Status | `code` | When |
| --- | --- | --- |
| 400 | `validation_failed` | Body or query failed validation, or a section failed its schema or template rules |
| 401 | `unauthenticated` | No valid session |
| 403 | `forbidden` | Role, task or target does not allow it. For an AI token, also: its owner has no access to this site, or the token is limited to other sites |
| 403 | `csrf` | Missing or wrong `Origin` |
| 404 | `not_found` | No such thing on this site |
| 410 | `gone` | The short agent address cannot choose one site. The message names `/agent/s/<slug>/mcp` |
| 409 | `conflict` | Someone else changed the same thing since `baseRevision` (body includes `current` and `conflicts`) |
| 409 | `invalid_state` | For example publishing while a publish is already in flight |
| 429 | `rate_limited` | Too many attempts (sign-in, the two-factor code, AI messages). An agent token also sends `retryAfterSeconds`: seconds until the oldest counted call leaves the window (a minute for reads and edits), rounded up, at least 1. The message names the same number. A publish is not refused for ordinary volume; the only publish 429 is the server ceiling of 300 an hour |
| 500 | `internal` | Something broke. A reference id is included and logged |

## Endpoints (v1)

### Auth and users

| Method and path | Who | Does |
| --- | --- | --- |
| `POST /auth/login` | Anyone | Email and password. Sets the session cookie, or returns `{ twoFactorRequired: true, challenge }` when that person has two-factor on (no cookie yet). The public demo never asks for a code. Rate limited |
| `POST /auth/login/totp` | Challenge from login | `{ challenge, code }`: a 6-digit code or a recovery code. Sets the session cookie. Rate limited separately from the password |
| `GET /auth/totp` | Signed in | `{ enabled }` |
| `POST /auth/totp/start` | Signed in | Begins enrolment. Returns the base32 secret and the `otpauth://` URI. Not on the public demo |
| `POST /auth/totp/confirm` | Signed in | `{ code }`. Turns two-factor on and returns 8 recovery codes, once |
| `POST /auth/totp/disable` | Signed in | `{ password }` or `{ code }`. Turns two-factor off |
| `POST /auth/logout` | Signed in | Ends the session |
| `GET /auth/me` | Signed in | Current user, role, operator flag, and `capabilities` (the actions the person holds on this site) |
| `POST /auth/invite/check` | Invite token | `{ token }`. Says `{ valid: true }` if the link still works, without using it up. A used, expired or unknown link gets the same `400 validation_failed` ("This link has expired or was already used.") as accept. The invite page calls it on load |
| `POST /auth/invite/accept` | Invite token | Set name and password |
| `POST /auth/password/reset-request` | Anyone | Always answers the same way, emails a link if the account exists |
| `POST /auth/password/reset` | Reset token | New password, ends other sessions |
| `GET /users` | Admin | List users. Each item includes `totpEnabled`. The ciphertext is never returned |
| `POST /users/:id/totp/reset` | Admin | Turn off another person's two-factor sign-in. Resetting yourself is `409 invalid_state` (turn it off from your own account) |
| `POST /users` | Admin | Invite a user with a role. The token is stored in `install.db` for every site. When the site has a mailer the invite is emailed; otherwise the reply carries `inviteUrl` (a one-time `/invite#token=…` link, valid 7 days, shown once) and `emailConfigured: false`. Someone who already has an account is added and can sign in. `isOperator: true`, or the role `none` (an operator with no site role), needs an operator and is accepted from any site: anyone else gets 403 |
| `PATCH /users/:id` | Admin | Change role or status. Setting or clearing `isOperator`, or setting the role `none`, needs an operator: anyone else gets 403, including on their own account. A site role on someone who is an operator is refused with 409 `invalid_state` (an operator has full access on every site, so the role would be ignored); clear `isOperator` first, or in the same request |
| `GET /users/:id/tokens` | Admin, or the person | A person's AI tokens that are not revoked (metadata only, never a secret) |
| `POST /users/:id/tokens` | Admin, or the person for themselves | Issue an AI token that acts as that person. Body `{ name?, access?: "read" \| "draft" }`. The secret is in the reply once, and `token.expiresAt` is 90 days from now. A deactivated person gets none. Your own token, and a token for an operator, work on every site that person can open. A token for anyone else is limited to this site |
| `POST /agent/tokens` | Signed in for yourself; Admin for someone else | Create a token. Leaving expiry out is 90 days (`expiresInDays` is a number of days; `expiresAt: null` does not expire). `siteIds` limits it to some of its owner's sites. Left out, your own token and a token for an operator follow that person; a token for anyone else is limited to this site. Its maker needs management rights on every site in a named list |
| `PATCH /agent/tokens/:id` | Admin | Change a token, `siteIds` included. Changing someone else's token needs management rights on every site it reaches, before and after, and it stays limited. An operator's token is the exception: another operator may set `siteIds: null` so it follows that person again. A token cannot change its own list |
| `POST /agent/tokens/:id/regenerate` | Admin, or the token's person | New secret for the same token; the old one stops at once. The secret is in the reply once. Rotating someone else's unlimited token fixes its list to the sites it reaches now, all of which you must manage. An operator's token is not fixed: it keeps following that person |
| `DELETE /agent/tokens/:id` | Admin, or the token's person | Revoke a token. The person can always revoke their own; an admin needs management rights on every site it reaches |
| `GET /sites` | Signed in | The sites the person can switch to (all of them for a platform operator). Empty when this process has no site pool. The same op as MCP `list_sites` |
| `POST /sites` | Platform operator | Create a site: `{ name, slug?, kit?, content? }`. `kit` is `riverside`, `lumenvale`, `haven`, `ledger`, `atelier` or `gather`. `riverside` and `lumenvale` are the public-demo keys. `content` defaults to true; false applies the look only (brand, site parts and per-type defaults) and leaves out menus that would point at a page. The creator becomes its first admin. This is also the Global, Sites screen and MCP `create_site` for an operator's token. An unknown kit is `validation_failed` and the message lists the keys. Answers `not_set_up` when this process has no site pool |

On MCP, `list_sites` adds `this_token_can_use` to each site, and `get_site` puts the token's reach on `you.site_scope` (every site the owner can open, or the list with id, slug and name). The builder's own list has neither. MCP `create_site` adds `this_token_can_use`, `note` and `next_steps`: creating a site does not add it to a limited token, and the note says the owner can add it in Settings → Agents or mint a token for it. The builder's own answer has none of those.

### Pages

| Method and path | Who | Does |
| --- | --- | --- |
| `GET /pages` | Publisher+ | List with `search`, `state`, `template`, `parentId` |
| `POST /pages` | Publisher+ | Create a page: `{ title, template, parentId?, slug? }`. Returns the page with an empty draft built from the template's starting sections |
| `GET /pages/:id` | Publisher+ | Page row, current draft document, `draftRevision`, live version id, current review |
| `POST /gui/pages/ops` | Publisher+ | Apply operations: `{ page_id, base_revision, ops, reason }`. Returns `{ revision, doc, opIds }`, or `409 conflict`. A `set_block_css` op also needs `block.css` (designers and up) |
| `GET /gui/pages/ops` | Publisher+ | Operation log since a revision: `?page_id=&since=` (for catching up after a conflict) |
| `POST /gui/pages/undo` | Publisher+ | Undo one operation: `{ page_id, op_id, reason }`. Undoing an undo puts the change back |
| `POST /pages/:id/checkpoint` | Publisher+ | Seal the current draft as a named version: `{ summary }` |
| `GET /pages/:id/versions` | Publisher+ | Version history (sealed versions and the latest autosave) |
| `GET /pages/:id/versions/:versionId` | Publisher+ | One version's document (migrated forward) |
| `POST /pages/:id/versions/:versionId/restore` | Publisher+ | Copy an old version into a new draft snapshot |
| `POST /pages/:id/publish` (and `/submit`, kept as an alias) | Publisher+ (whoever may edit the page) | Publish the current draft: `{ note? }`. Seals a version, records the publish with `via`, queues a job. Runs blocking checks first |
| `POST /pages/:id/unpublish` | Publisher+ (same right as editing) | Take offline: `{ redirectTo? }`. Queues a publish |
| `POST /pages/:id/schedule-publish` | Publisher+ (`page.edit`) | `{ at, note?, overrideReason? }`. `at` is `YYYY-MM-DDTHH:mm` in the site time zone. Nothing goes live until then |
| `POST /pages/:id/schedule-unpublish` | Publisher+ (`page.unpublish`) | `{ at, redirectTo?, note? }` for a live page |
| `GET /pages/:id/schedules` | Anyone who can read the page | Pending and recent schedules, plus `timezone` |
| `POST /schedules/:scheduleId/cancel` | The same right as the schedule | Cancel a schedule that has not run |
| `DELETE /pages/:id` | Publisher+ | Move to the bin. Live pages must be unpublished first |
| `GET /pages/bin` | Publisher+ | Pages in the bin (`list_pages` with `deleted: true`) |
| `POST /pages/:id/restore` | Publisher+ | Undo the `delete_page` snapshot for that page (same as admin undo). Conflicts if the path is taken or the bin row was purged. |

### Reviews

| Method and path | Who | Does |
| --- | --- | --- |
| `GET /reviews` | Own records; every record is designers and up (`review.read`) | Publish history (who published what) |
| `GET /reviews/:id` | Own records; every record is designers and up (`review.read`) | One publish record, pinned version, diff against what was live |
| `POST /reviews/:id/comments` | Own records; every record is designers and up (`review.read`) | `{ body, blockId? }` (kept for notes on a publish record) |

Approve and send-back are not routes. Publish the page, site part, brand or page type ([ADR 0005](decisions/0005-rollback-and-approval.md)).

### Site parts, templates, brand

Same pattern as pages: `GET /site-parts`, `GET /site-parts/:id`, `GET /site-parts/:id/versions`, `POST /site-parts/:id/ops`, `POST /site-parts/:id/publish` (and `/submit`, an alias; the right to edit a site part is the right to publish it: `sitePart.content` for menu, banner and footer words, `sitePart.edit` for the header and the look). Site parts are small, so their one operation is `{ op: 'replace', doc }` with the whole document, checked against the schema for its kind (`shared/site-parts.ts`). Menu links point at page ids, so they follow page moves; a link to a page that no longer exists blocks the edit, and a link to a page that is not live yet is a warning. A page a menu links to can't be binned until the link is removed. Templates follow the same shape under `/templates` (designers and up: `template.edit`). The brand pack is designers and up (`brand.edit`). `GET /brand`, `POST /manage/brand/replace` (`replace_brand`: `{ base_revision, doc, reason }`, the whole draft), `POST /manage/brand/edit` (`edit_brand`: `{ set, unset, reason }`, a merge), `POST /brand/publish` (and `/submit`) and `GET /brand/versions` edit the one brand pack for the site: colours, optional shape (corners, controls, shadow, density, type scale, headings, photos), fonts, logo, active theme, and the menu look (`simple`, `centred`, `mega`, `hamburger`). The menu look changes how the header presents the same menu tree, and the static renderer reads it from the published brand pack (falling back to the header's own style).

`GET /components` (designers and up, `template.edit`) lists every section type, core or plugin, with the site's CSS and defaults for it. `PUT /components` (designers and up, `template.edit`; `{ type, css?, defaults? }`; the type goes in the body because plugin types contain a slash) saves one type's CSS and/or defaults: CSS is checked like custom CSS and re-renders the live site, defaults only affect sections added later. Turning Liquid Glass on for a type also needs `glass.manage` (admins). This is what the **Sections** screen uses ([04-gui.md](04-gui.md#sections), [11-theming.md](11-theming.md#section-types)).

### Media and embeds

| Method and path | Who | Does |
| --- | --- | --- |
| `GET /media` | Publisher+ (`page.read`; the bin needs `media.delete`) | List and search, optional `kind=image` or `video`. Each item includes a `preview` filename |
| `POST /media` | Publisher+ (`media.upload`) | Upload one file (multipart): `file`, `reason`, and optional `alt`, `decorative`, `focal` (`focal` is JSON `{x, y}` percent). Returns `uploaded`, `failed`, `results` and `next_steps`. A photo is `processing` until renditions finish |
| `GET /media/:id` | Publisher+ (`page.read`) | Details, renditions, crops, where it is used |
| `GET /media/:id/files/:name` | Publisher+ (`page.read`) | One rendition, for previews in the builder |
| `POST /media/:id/alt` | Publisher+ (`media.upload`) | Alt text: `{ alt?, decorative?, reason }` |
| `POST /media/:id/focal-point` | Publisher+ (`media.upload`) | Focal point, in percent: `{ focal, reason }` |
| `POST /media/:id/crop` | Publisher+ (`media.upload`) | Approve a crop: `{ ratio, rect, reason }` |
| `POST /manage/media/delete` | Designer+ (`media.delete`) | Bin: `{ media_id, reason }`. Refused while in use on a live page |
| `GET /embeds` | Publisher+ | Registered forms and embeds, plus `allowedProviders`, `embedHosts` and `embedAnyHost` |
| `POST /embeds` | Designer+ (`embed.manage`) | Register one. When `allowedEmbedProviders` is set, the provider must be on it. A generic iframe host must be in `choices.embedHosts` unless `choices.embedAnyHost` is on |
| `DELETE /embeds/:id` | Designer+ (`embed.manage`) | Archive. Already published pages keep it until the next publish |

### Publishing, redirects, jobs

| Method and path | Who | Does |
| --- | --- | --- |
| `GET /releases` | Admin | Publish log |
| `POST /releases/:id/rollback` | Admin | Emergency site rollback: `{ reason }` (required). Always logged and emailed |
| `GET /redirects`, `POST /redirects`, `DELETE /redirects/:id` | Admin | Manage redirects |
| `GET /jobs/:id` | Signed in (own jobs), Operator | Progress and result of a background job |

### Preview links

Read-only draft links for people without a sign-in ([ADR 0022](decisions/0022-preview-links.md), [ADR 0030](decisions/0030-preview-links-role-parity.md), [security](15-security.md#preview-links)). Builder routes call `invoke`; the same ops are on MCP and `/agent/v1`. Authorization is role only (`preview.share` for a page, admin for a change).

| Method and path | Who | Does |
| --- | --- | --- |
| `GET /preview-links/status` | Signed in (publisher+) | `{ enabled, serverOff, configured }` |
| `GET /preview-links?subject_type=page\|change&subject_id=` | Page: publisher and up. Change: admin | The links made for that page or change, with state, views and who made them. Never the link itself |
| `POST /preview-links` | Page: publisher and up. Change: admin | `{ subject_type, subject_id, days?: 1-30 (7), label? }`. Returns `{ link, url }`; `url` is shown only here. Needs the feature on and a builder origin (`SITEBUILDER_ORIGIN`, or `SITEBUILDER_PREVIEW_ORIGIN` when that is set) |
| `DELETE /preview-links/:id` | The maker, or an admin | End one link now |
| `POST /preview-links/revoke-all` | Admin | End every link: `{ revoked }` |

The links themselves (`GET /s/<link>`, `/s/<link>/m/…`, `/a/…`, `/f/…`) are served only on the preview host, not under `/api`.

### AI

| Method and path | Who | Does |
| --- | --- | --- |
| `GET /ai/status` | Signed in | Whether the assistant is on and available, why not if it isn't, and the current caps |
| `POST /ai/page-briefs` | Publishers and up (`page.edit`), when the assistant is available | Start a new-page interview: `{ prompt }`. Returns a question or a plan. Does not create a page. The same op is `start_page_brief` on MCP |
| `GET /ai/page-briefs/:id` | Brief owner with `page.edit` | Current interview, plan or built page id (`get_page_brief`) |
| `POST /ai/page-briefs/:id/answers` | Brief owner with `page.edit` | `{ questionId, chip, text }`. Next question or a plan (`answer_page_brief`) |
| `POST /ai/page-briefs/:id/build` | Brief owner with `page.edit` | `{ saveAsTemplate? }`. Creates a **draft** page (never published) the same way creating a page by hand does, and optionally a draft page type when the person may edit page types. Returns `pageId`. On MCP, `build_page_brief` also returns the `create_page` change id |
| `POST /ai/sessions` | By task type and role | Start a task: `{ taskType, targetId }`. Reuses the caller's active session for the same task and target |
| `GET /ai/sessions/:id` | Session owner | Session and messages |
| `POST /ai/sessions/:id/messages` | Session owner | Send `{ text }`. Streams progress events (server-sent events): text, tool started, tool result, needs you, finished, error |
| `POST /ai/sessions/:id/cancel` | Session owner | Stop the current turn at the next step. `{ endSession: false }` leaves the session open; the default ends it |
| `GET /memory`, `POST /memory`, `DELETE /memory/:id` | Site memory: admins edit, all read. User memory: own | Memory entries |
| `POST /memory/:id/accept` | Owner (user memory), Admin (site memory) | Save an entry the assistant proposed |

Builder chat tools call `invoke(chatPrincipal(...))` after the task scope check (task type, role, bound target) in [12-ai-harness.md](12-ai-harness.md#task-scoped-tools). Agent MCP/REST call the same registry through `invoke` with a token principal.

### Settings, audit, system

| Method and path | Who | Does |
| --- | --- | --- |
| `GET /settings`, `PATCH /settings` | Admin | Site settings, including `previewLinks.enabled`, mail and the assistant (provider, model, monthly/session/request caps in pence) |
| `POST /settings/ai/test` | Admin | One-shot connection test. Does not start a session or count against caps. Never returns the key |
| `GET /settings/ai/models` | Admin | xAI chat models for the picker. Uses the site's xAI key or sign-in when one is set, otherwise a short curated list. Never returns the key |
| `GET /settings/soul`, `PUT /settings/soul` | Admin | The assistant's personality. A stored null means the shipped default. PUT checks the 39,000 character limit after comments are removed. The raw text can be up to 200,000 characters. Outside agents do not read it |
| `GET /settings/site-voice` | Signed in | The stored house style. The same read as `get_site` and `get_site_voice`: it does not need `settings.manage`. The Settings screen stays admin-only |
| `PUT /settings/site-voice` | Admin | Saves the house style. PUT checks the 1,500 character limit. The same `settings.manage` role as other site settings, and the save can be undone |
| `GET /settings/soul/proposals` | Admin | Pending personality proposals from before 2 Dec 2026 (nothing creates new ones; with the raw text) and the 20 newest decided ones (without the text) |
| `POST /settings/soul/proposals/:id/approve` | Admin | Apply a pending proposal. Body `{ overwrite?: boolean }`. Stale without overwrite is 409 with `stale: true` |
| `POST /settings/soul/proposals/:id/reject` | Admin | Reject a pending proposal. Body `{ note? }`, trimmed, at most 500 characters. An empty note is stored as null |
| `PUT /settings/secrets/:name` | Admin or Operator | Write-only: AI key, Cloudflare token, Google OAuth client secret. Never readable afterwards. Gmail tokens cannot be set this way |
| `POST /settings/mail/google/start` | Admin | Returns the Google OAuth URL to connect a Workspace account |
| `GET /settings/mail/google/callback` | OAuth redirect | Stores the encrypted tokens and redirects to Settings |
| `POST /settings/mail/google/disconnect` | Admin | Forgets the connected Workspace account |
| `POST /settings/mail/test` | Admin | Sends a test email through the same transport the jobs use: `{ to? }` |
| `GET /audit` | Admin | Audit log with filters |
| `GET /notifications` | Signed in | Your latest 50 notifications |
| `GET /health` | Anyone | Liveness (no details) |
| `GET /system`, `GET /install/system` | Operator | Version, disk, last backup, root domain, Cloudflare zone, and one row per site (database size, job queue, last publish). `databasePath` is the data directory |
| `GET /install/sites` | Operator | Every site, including archived: id, slug, name, status, primary host, last publish. MCP `list_install_sites` |
| `GET /install/mail` | Operator | The install mailer. MCP `get_install_mail` |
| `PATCH /install/mail` | Operator | Change from, reply-to, Google client, Workspace domain, or disconnect. MCP `update_install_mail` |
| `POST /install/mail/test` | Operator | Test send through the install mailer. MCP `send_install_mail_test` |
| `POST /install/mail/google/start` | Operator | Google sign-in URL for the install mailer. MCP `start_install_mail_connect` |
| `GET /install/mail/google/callback` | OAuth redirect | Stores the install grant in `install.db` and redirects to Global, Mail |
| `POST /install/sites/:id/status` | Operator | Archive or restore: `{ status: "archived" \| "active", reason }`. Files stay. MCP `set_site_status` |
| `GET /backups`, `POST /backups` | Operator | List recent backup jobs and stored archives, or queue a backup now |

## Operations format

```json
{ "baseRevision": 12, "ops": [
  { "op": "add_block", "index": 1, "block": { "type": "RichText", "props": { "content": { "type": "doc", "content": [] } } } },
  { "op": "update_props", "blockId": "b_7f3k", "props": { "heading": "Keep them warm" } },
  { "op": "move_block", "blockId": "b_9x2m", "toIndex": 0 },
  { "op": "remove_block", "blockId": "b_1aa1" },
  { "op": "set_meta", "title": "Winter appeal 2026", "slug": "winter-appeal" },
  { "op": "set_seo", "description": "Help keep injured street animals warm." },
  { "op": "set_block_css", "blockId": "b_7f3k", "css": "& { outline: 3px solid #b5471d; }" }
] }
```

- New sections get their id from the server.
- `set_block_css` sets or clears the author's CSS on one section. A blank `css` removes it. The text is at most `SECTION_CSS_MAX_BYTES` (UTF-8, `shared/budgets.ts`) and is checked on save. Writing it needs `block.css` (a designer). Agents draft the same field with the gateway tool `set_block_css`. Site-wide CSS is the brand's `customCss`, at most `SITE_CSS_MAX_BYTES`, and needs `brand.edit`. See [ADR 0019](decisions/0019-custom-css.md).
- The whole batch is applied or none of it is.
- After the batch, the page is validated against the section schemas and the template's allowed sections. **Required** sections are only enforced at submit, so a half-built draft can still be saved.
