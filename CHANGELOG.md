# Changelog

Releases follow semantic versioning ([docs/16-operations.md](docs/16-operations.md)). The npm packages under
`packages/` are versioned and published separately.

## Unreleased

- **Agent context budget counts what a connection loads.** The 128k token load is the server instructions, the default tools/list, one on-demand tool group (the largest is content), guides and recipes, rules, behaviours and soul.md. `/agent/mcp?tools=all` is opt-in and has its own cap (`FULL_TOOL_LIST_TOKENS`, 110,000 tokens), with room under it, so a new tool no longer takes characters from the personality. The personality the AI sees is 39,000 characters again (comments not counted). Shared tool text that was repeated on every schema (the reason field, the draft-effect line, the manage-tool permission line, and the long placeholder ids) is shorter. The full tool list went from 290,639 characters to 276,829.
- **Builder lists and settings on MCP (ADR 0005, ADR 0029):** `list_templates`, `list_template_versions`, `list_component_styles`, `plugin_catalog`, `embed_screen`, `archive_embed`, `accept_memory`, `get_agent_alerts`, `test_agent_alerts`, `list_ai_models`, `update_backup_settings` and `install_plugin_archive` are shared ops. Each is the builder screen, not a twin of `list_page_types`, `list_components`, `list_embeds` or `list_plugins`. A token and a session with the same role get the same result. A principal with no content role is forbidden on both, with the same error. `plugin_catalog` and `accept_memory` have no role gate: any signed-in person can open the section picker, and a person can accept their own note (a site note still needs an admin, inside the handler). `archive_embed`, `accept_memory`, `update_backup_settings` and `install_plugin_archive` snapshot. `test_agent_alerts` is exempt (it only queues a test delivery). A plugin archive is multipart in the builder and base64 on MCP, the same split `upload_media` uses. The tool list took 5k tokens from the soul cap. The personality the AI sees is unchanged. A save may now reach 9,000 characters (comments not counted).
- **Media inspector on MCP (ADR 0005, ADR 0029):** `get_media` is a shared read (`page.read`). `list_media` does not return crops or which pages use the file, so the inspector is its own read. A publisher token sees the same file, crops and usage as a publisher session. A principal with no content role is forbidden on both, with the same error. `update_media` is gone. The builder saves alt text with `set_alt_text` and a focal click with `set_media_focal_point`. The click sends pixels, so the stored point is the pixel that was clicked. MCP still sends a percent. A request that sets both writes two snapshots. Both are `mediaMetaUndo`. `get_media` fit in the existing tool-list cap (277,878 of 279,000 characters).
- **Admin change screens on MCP (ADR 0005):** `list_agent_changes`, `get_agent_change` and `preview_agent_change` are shared reads (`settings.manage`). An admin token sees the same change list, the same change and the same preview as an admin session. A publisher is forbidden on both, with the same error. `list_agent_audit` stays the audit log. These three are the change rows and the diff. The tool list took 1k tokens from the soul cap. The personality the AI sees is unchanged. A save may now reach 24,000 characters (comments not counted).
- **Site parts by id on MCP (ADR 0005, ADR 0029):** `list_site_parts`, `get_site_part_doc`, `list_site_part_versions` and `edit_site_part` are shared ops. `get_site_part` stays the read by kind and key. The id read is the builder document, including the revision a save sends back. An editor token replaces a whole draft the same way an editor session does. A publisher is forbidden on both, with the same error. `edit_site_part` is the draft pipeline: it does not open a content change. `add_menu_item`, `set_header`, `set_footer` and `set_banner` stay the one-field edits inside a content change. The tool list took 3k tokens from the soul cap. The personality the AI sees is unchanged. A save may now reach 27,000 characters (comments not counted).
- **Publish records on MCP (ADR 0005, ADR 0029):** `list_reviews`, `get_review` and `add_review_comment` are shared ops. An editor token sees every publish record, the same list and the same record as an editor session. A publisher sees and can comment on their own, and is forbidden on someone else's, with the same error as a publisher session. A principal with no content role sees only their own records on both. `add_review_comment` is exempt: a comment does not change the published page and writes no change row. `review_approve_removed` and `review_send_back_removed` stay GUI-only: the builder routes still call them, they always return `invalid_state`, and they are not tools. The tool list took 1k tokens from the soul cap. `list_ops` took 1k tokens on its own index (it is a tool result, not part of the load budget). The personality the AI sees is unchanged. A save may now reach 36,000 characters (comments not counted).
- **Page history on MCP (ADR 0005, ADR 0029):** `get_page_version`, `checkpoint_page` and `restore_page_from_bin` are shared ops. A publisher token reads a version, saves a checkpoint and restores a binned page the same way a publisher session does. A principal with no content role is forbidden on both with the same error. `get_page_version` is a `page.read` read. `checkpoint_page` is exempt: it seals a named checkpoint and does not change the live page or write a change row. `restore_page_from_bin` sits with `delete_page` (`manage_pages`, site ops) and is exempt because it undoes the `delete_page` snapshot (the undo row is that undo). `undo_change` does not cover bin restore: it only undoes a change the caller owns, and this op finds the snapshot from the page id for anyone with `page.restoreFromBin`. The tool list took 2k tokens and the guides 1k, both from the soul cap. The personality the AI sees is unchanged. The cap a save may reach dropped from 48,000 to 39,000 characters (comments not counted). Settings shows the limit the server returns.
- **MCP tools audit:** the GUI-only table and the registry counts are generated from the live registries (`npx tsx scripts/audit-mcp-tools.ts`). `publish_page`, `publish_site_part`, `list_sites` and `create_site` are no longer listed as GUI-only. `reset_user_totp`, `issue_user_token`, `list_user_tokens` and `create_backup_key` stay GUI-only because an owner security decision is pending. `apply_page_ops`, `undo_page_op` and `list_page_ops` stay GUI-only because they are the builder's live OT transport.
- **Publish undo (ADR 0029):** `publish_page` and `publish_site_part` are shared ops. A session and a token get the same snapshot: the prior live version, or not live. `undo_change` restores that version, or takes a first publish offline, and refuses if a later publish overwrote it. Draft edits are not a content change. If the caller already has one open content change that includes the target, Publish sends that change and does not also write a snapshot. The tool list budget took 1k tokens from the rules budget.
- **GUI change-log audit:** 89 builder writes classified against ADR 0029. 48 go through the shared op and write the right undo record, 0 are unclassified, 41 are documented exempt. `edit_site_part` autosave is the draft pipeline. `checkpoint_page` and `add_review_comment` are exempt: additive history and conversation, and they do not change the published output. `discard_change` and `undo_change` are counted in the 48; they have been GUI writes since the session content change. Guard: `tests/gui-shared-op.test.ts` (the bypass list is empty, and a new unclassified GUI write fails). Audit: [docs/audits/2026-12-gui-change-log.md](docs/audits/2026-12-gui-change-log.md).
- **Page briefs on MCP (ADR 0005, ADR 0029):** `start_page_brief`, `get_page_brief`, `answer_page_brief` and `build_page_brief` are shared ops (`page.edit` / `can()`), not GUI-only. A publisher token runs the same interview and gets the same draft page as a publisher session. A principal with no content role is forbidden the same way on both. Start and answer are exempt: a billable interview, nothing published. Build does not add an undo of its own. A token's build is a `create_page` content change (discard bins the page; undo after publish takes it offline, and a later publish blocks that undo). A saved page type is a `define_page_type` draft (undo applies only to a later `publish_page_type`, and does not remove the page). A session's build is the same `create_page` content change (`tokenId` null). Builder Publish sends that change, and `undo_change` from the session takes the page offline. MCP inputs are snake_case and the writes take `reason`; the builder body does not. Snake-case schemas keep descriptions that were on optional and array fields. The tool list budget took 3k tokens from the guides (the tools glance lists each tool's name and level; `describe_op` still has the summary).
- **Sites on MCP (ADR 0031):** `list_sites` and `create_site` are shared ops, not GUI-only. `list_sites` returns the owner's site switcher list, exactly as the builder shows it (every site for an operator, empty without multisite), even for a token limited to some sites. `create_site` is for operators only, as in Settings, Sites; its rule action is `operator`, and it is exempt from undo. The new site's first admin is the token's owner, and an operator's unlimited token works there at once. The builder's `POST /sites` calls the same op. The tool list budget took 1k tokens from the server instructions (measured at 8.1k of 12k characters).
- **One AI token per person, every site they can open (ADR 0031, breaking on multisite):** a token acts on the site in its address (`/agent/s/<slug>/…`) with its owner's role on that site, as their session does: an operator everywhere, anyone else where they have an active membership. A token can be limited to a list of sites (`site_ids` on `create_token` / `update_token`, `siteIds` in the builder API). A token made for someone else always has a list, and its maker needs token-management rights on every site in it; rotating someone else's unlimited token fixes its list to the sites it reaches then. A token cannot change its own list, and one it mints stays inside it. `list_tokens` on a site shows the tokens that work there. Tokens moved from before this change stay limited to their site, so nothing gains reach. **Breaking:** a valid token on a site its owner cannot open, or that it is not limited to, now gets `403 forbidden` saying which, not `401`. An unsigned request could already tell an existing site (401) from an unknown one (404), so this reveals nothing new. Single-site installs are unchanged, except that a token whose owner has no role and is not an operator gets `403` instead of `401`.
- **Agent tokens move to install.db (ADR 0031):** a token is stored with its person in `install.db`, limited to the site it was made on. Each site file keeps a stub row so its foreign keys hold. Existing tokens move the first time their site file is opened: same secret, rights, rules, limits and state. The move is idempotent and never overwrites, so a restored older site file cannot bring back a revoked token. Importing a standalone install brings its tokens from its `install.db`. No change in behaviour: a token still works only on its own site.
- **Agent audit on MCP; no token ban on admin screens (ADR 0005):** `list_agent_audit` is a shared admin read (`settings.manage` / `can()`). An admin token sees the same events as an admin session; a publisher is forbidden on both with the same error. The change list, change detail and change preview in Settings no longer refuse a token outright: they check the role like every other screen.
- **Agent rule presets on MCP (ADR 0005):** `agent_presets` is a shared read for anyone who may manage settings. An admin token sees the same presets as an admin session. A publisher is forbidden on both. The audit list stays in the builder.
- **In-app notifications on MCP (ADR 0005):** `list_notifications` is a shared read, not GUI-only. A token sees the same bell rows as a session for that person. There is no role gate.
- **Site domains on MCP (ADR 0005):** `list_domains` and `change_domain` are shared admin ops (`settings.manage` / `can()`), not GUI-only. An admin token can list and change this site's addresses; a publisher token is forbidden the same way as a publisher session. Confirm and fail stay operator-only for a person and a token. The old ban on agent tokens is gone. `change_domain` is exempt from undo (DNS and the edge config). MCP takes an audit `reason` and `fail_reason`; the builder still sends `reason` as the failure note and no audit reason. `list_sites` and `create_site` stay in the builder.
- **Media crop and alt suggestions on MCP (ADR 0005):** `approve_media_crop`, `suggest_media_alt` and `suggest_media_alt_batch` are shared ops (`media.upload` / `can()`), not GUI-only. A publisher token can store a crop and request suggestions; a principal with no content role is forbidden the same way as a session with that role. Crop undo is snapshot. Suggestions are exempt (a model call, nothing stored). `crop_media` stays chat-only: it asks a person to adjust a rectangle and does not save one. The builder still omits `reason`.
- **Soul proposals on MCP (ADR 0005):** `get_soul`, `list_soul_proposals`, `approve_soul_proposal` and `reject_soul_proposal` are shared admin ops (`settings.manage` / `can()`), not GUI-only. An admin token can read the full personality and decide leftover proposals; a publisher token is forbidden the same way as a publisher session. Approve and reject stay snapshot-undoable. MCP takes `current_hash`; the builder still sends `currentHash` and no `reason`.
- **MCP nested snake_case inputs (breaking):** every MCP / agent-REST input field is snake_case, including nested objects (`update_settings.patch.*`, `update_token` rules/limits, `define_page_type.rules.*`). Stored JSON and builder PATCH bodies stay camelCase; `mcpSnakeSchema` maps at the boundary. Preview-link GUI/MCP schema twins are one snake_case schema (`subject_type` / `subject_id`); builder HTTP and ShareLinks adapted. Contract test asserts nested property names. Pre-1.0: callers must send snake_case nested keys.
- **Drop dead approval-era settings:** remove `workflow.selfApproval` from site settings / PATCH schemas and `review_requested` from agent alert event enums (ADR 0005). Old stored JSON and old PATCH bodies are stripped on read / preprocess so they do not crash; values are never written back.
- **MCP `tools/list` role-filter:** with a signed-in token, `tools/list` (including `?tools=all`) uses the same `canCallOperation` predicate as `list_ops` / `load_tools`. Publishers no longer see admin schemas they cannot call. Invoke still re-checks.
- **`admin_undo_change` on MCP (ADR 0005):** the admin undo tool is a shared `ADMIN_OPERATIONS` manage op (`manage_settings` / `can()`), not GUI-only. An admin token can undo another principal's published change over MCP; a publisher is forbidden the same way as a non-admin session. The builder route calls the shared op. Contract proof in `tests/api/mcp-contract.test.ts`.
- **MCP contract test and tools audit:** `tests/api/mcp-contract.test.ts` boots the built server and talks to `/agent/mcp` with the official `@modelcontextprotocol/sdk` client (Streamable HTTP + real token). It checks `tools/list` against `OPERATIONS`, schema/example/snake_case gates, role-filtered `list_ops`, a forbidden error shape, happy-path read/draft/publish/undo/preview-link calls, and the instructions resource. Audit: [docs/audits/2026-12-mcp-tools.md](docs/audits/2026-12-mcp-tools.md).
- **Preview links for tokens (ADR 0030):** `create_preview_link`, `list_preview_links`, `preview_links_status`, `revoke_preview_link` and `revoke_all_preview_links` are ordinary registry ops on MCP and `/agent/v1`, authorized by role only (same as a session). ADR 0022 D3 (people only) is superseded.
- **Docs truth pass:** README and design docs match the shipped product — AI–user parity ([ADR 0005](docs/decisions/0005-rollback-and-approval.md)), one `invoke` middle tier with thin adapters, every mutating write undoable ([ADR 0029](docs/decisions/0029-every-write-undoable.md)), validated blocks → static HTML, AI-first positioning (MCP/API primary). Removed stale “approvals / never-list / agents cannot unpublish / Cloudflare mandatory / AI never writes HTML” claims; older ADRs marked superseded where needed. Regenerated agent gateway tool docs from corrected MCP recipes.
- **Published site quality in CI:** a parallel job builds the Riverside demo golden, serves the static release, and runs Lighthouse CI (mobile, 3-run median) plus axe (serious/critical) on home, about, stories and give-food. Axe still runs when Lighthouse fails, and both report artifacts upload.
- **Every write undoable (ADR 0029):** mutating registry ops declare `draft`, `snapshot`, or `exempt` undo. Manage writes that needed it now record snapshot changes and restore through the normal publish path; `describe_op` returns each mutating tool’s `undo` kind (and exempt reason). Admin undo is `admin_undo_change` (`admin_undo_agent_change` alias kept). Credential-revoking and irreversible ops stay audited and exempt.
- **Page delete undo:** `delete_page` is snapshot-undoable (same pattern as media). Undo restores from the bin; if the page was live at delete and its path is free, that sealed version goes live again without publishing later draft edits. If the path or parent is taken, it comes back as a draft at a free address (`moved: true`) and stays offline. List the bin with `list_pages` (`deleted: true`). Removed the separate `list_deleted_pages` and `restore_deleted_page` tools (builder bin Restore undoes the delete change).
- **Token update undo:** `update_token` is snapshot-undoable (no longer credential-exempt). Undo restores prior name, access, rules, expiry, IP allow list, limits and paused/active status through the same service; refuses if the token was revoked or rotated since, and never un-revokes.
- **Invite undo:** `invite_user` is snapshot-undoable while the invite is still unaccepted. Undo deactivates via the same path as `update_user` and invalidates invite links; the email already sent is not recalled. After they accept — or sign in, for an `active: true` account — undo refuses (deactivate with `update_user` instead). Re-inviting the same email reuses the deactivated row.
- **Agent naming (PR8):** registry ops accept chat/legacy aliases (`add_block` → `add_component`, …); `publish_page_type` replaces `make_page_type_live` (alias kept); embeds use deny action `manage_embeds`; `get_job` sits in `site_admin` without a backups deny action; stale approval / never-list / “94 tools” wording cleaned up.
- **Agent middle tier (PR9):** remove production `callOperation` (tests use a helper) and unused `findActiveAiSession`; routes outside the HTTP allowlist remain invoke-only.
- **HSTS and Permissions-Policy:** the shipped public nginx, multisite edge and demo public site now send `Strict-Transport-Security: max-age=31536000` (no `includeSubDomains`, no `preload`; only on requests that arrived over TLS) and a `Permissions-Policy` that turns off camera, microphone, geolocation, payment, USB and other powerful features. The security and hosting docs no longer say the origin nginx leaves HSTS to the TLS terminator.
- **Published-page clickjacking headers:** `frame-ancestors 'none'` is no longer in the page CSP `<meta>` (browsers ignore it there). The release `csp.map` and the shipped public nginx, multisite edge and demo public site send it as an HTTP header, with `X-Frame-Options: DENY`.
- **Social previews:** published pages now emit `og:description` (when the page has a description) and `twitter:card` (`summary_large_image` when there is a social image, otherwise `summary`).
- **Organization structured data:** the published home page now carries `Organization` JSON-LD with the site name, plus the site address (`url`) and the brand logo (`logo`) when the site has an origin. Other pages carry none, and the CSP is unchanged.
- **ContactDetails (#110):** new starter block with an optional heading, address, phone and email, plus a list of opening-hours rows. Renders with an `<address>` and an opening-hours table.

## v0.2.0 (2026-12-07)

Self-hosting without Cloudflare, install-wide backups, tokens that mint tokens, consent that starts denied, and owner
choices where there used to be hard blocks.

- **Block API:** additive. New core sections `StripeDonation` and `CustomHtml`; existing block schemas and versions are
  unchanged. Plugins must declare a core range that includes 0.2.x, such as `>=0.1.0 <0.3.0`. A plugin whose range
  stops at `<0.2.0` is refused at install and disabled on boot.
- **Official plugins:** gift-tiers and match-thermometer 1.1.1, team-grid and testimonials 1.0.2, with the wider core
  range. An install with the old ones installs the new ones from Settings › Plugins.
- **Self-host without Cloudflare (#120):** Cloudflare Access is optional (set both Access settings or neither). Optional
  Caddy service for automatic HTTPS (`docker compose --profile https up -d`, with `proxy-real-ip.conf`),
  `deploy/quickstart.sh`, and a VPS guide. Optional TOTP two-factor sign-in on Your account, with recovery codes, an
  admin reset (Settings › Users) and `npm run reset-2fa`; the public demo never asks for a code. `/account` and
  `/sections` render in the browser, so a direct link no longer bounces to sign-in.
- **Consent (#102):** Google Consent Mode starts as denied before any Google tag, and a small built-in banner
  (Accept or Reject, plus a Cookie settings footer link) shows when GA4 or Tag Manager is set and Cookiebot is not. Tags
  wait for Accept. Owners can load them early with consent denied (`tracking.tagsBeforeConsent`) or turn the
  banner off (`tracking.consent: none`). An existing site with GA4 or Tag Manager shows the banner once it is republished, and
  its tags then run only for visitors who accept.
- **Owner choices (#103):** publish checks have levels (block, warn, off) in Settings › Checks and code, and a stopped
  publish can go out with Publish anyway and a reason in the audit log. Optional Custom HTML section and head snippet
  (off by default), extra tracking scripts with a consent category, `@layer`, `@scope`, `@page` and uploaded WOFF2
  fonts in site CSS, visitor scripts in plugins after a trust confirm (admins can confirm external origins at install),
  PDF and office documents as downloads, and video size as a setting (default 50 MB, at most 500 MB).
- **Embeds (#121):** Forms and embeds has its own screen. New presets are Vimeo, Google Maps, Calendly, Mailchimp
  and Eventbrite (iframe only, no third-party script). A generic sandboxed https iframe works on hosts the owner lists
  (`choices.embedHosts`) or any host with `choices.embedAnyHost`. A page's `frame-src` only gains the origins of embeds
  it uses.
- **Stripe donation section (#122):** amount buttons that are plain links to the owner's own Stripe Payment Links on
  `buy.stripe.com` or `donate.stripe.com`. No keys, no Stripe API calls, no script, no CSP change.
- **Tokens mint tokens (ADR 0018 amendment, #101):** an admin or operator token can `create_token` and `rotate_token`
  (REST `/agent/v1/manage/tokens/create` and `/rotate`) and gets the secret once, never above its own rights.
  Minted tokens expire after 90 days by default. `invite_user` takes `active: true` for an account that can own a
  token at once (no password, no invite email). All audited with the acting token. Run such agents on a provider
  that does not train on chats and keeps minimal data. Admins can no longer make or rotate an operator's token.
- **Backups (ADR 0028, #100):** one install-wide backup per night (install.db plus every site's database and media
  originals) into a local folder with a manifest and SHA-256 checksums. Settings › Backups sets the folder, optional
  encryption with a dedicated backup key (shown once), and lists every run as ok, failed or skipped; admins see a banner
  when a run fails. `npm run backup -- run|status|verify|restore`. Restore checks the secret key and needs
  `--backup-key-file` for encrypted backups. Removed: S3 upload, `.sbk` archives and `scripts/restore.ts`.
- **Liquid Glass (ADR 0027):** an admin-only, per-site toggle (off by default) puts real refraction glass on buttons,
  cards, the header, Numbers strip, donation box, Gallery photos, Testimonials, FAQ items, Gift tiers, photos in
  TextAndImage and StoryBeforeAfter, the logos and the phone menu. Per-type on/off and tint live in Sections; a section
  can opt out with `--sk-glass: off`. User CSS always wins. Off pages are byte-identical. No CSP change. Kill switch:
  `SITEBUILDER_GLASS=off`. `scripts/republish.ts` now loads enabled plugins first.
- **Builder:** a public design preview page at `/showcase` (Vue port of Liquid Glass, vendored tarballs under
  `vendor/liquid-glass/`, ADR 0026), served at showcase.skewstone.com with a banner saying the content is fictional.
  The builder page declares `lang="en"` (#118, thanks @francis-r-code).
- **Plugin scaffold:** a new package's description reads "An acme note", not "A acme note" (#117, thanks @Tejaa11).
  `create-skewstone-plugin` is 0.1.1 in the repo and is published separately; the npm 0.1.0 still writes a `<0.2.0`
  range.
- **Repo:** GitHub Actions CI (typecheck and unit, API, e2e), PR and bug templates, and [docs/releasing.md](docs/releasing.md)
  (#104). Corrected stale claims in the README and docs.
- **Faster images (#119):** AVIF renditions use effort 2, about six times faster to encode, with files roughly 5 to 8%
  larger. Uploads on real installs speed up too.
- **Compose (#123):** the optional Caddy service no longer makes `PUBLIC_HOST` and `BUILDER_HOST` required for every
  install.

**Upgrading (breaking for self-hosters):**

- `SITEBUILDER_ALLOW_NO_ACCESS` is gone. Without Cloudflare Access the builder now starts normally; setting only one of
  `SITEBUILDER_ACCESS_TEAM_DOMAIN` and `SITEBUILDER_ACCESS_AUD` still stops the start.
- Migration 0015 adds a nullable `users.totp` column (0014 adds `component_settings.glass`). Both are additive.
  `install.db` also gets a `backup_runs` table on first start. Back up first, as in [operations](docs/16-operations.md#upgrades).
- The builder's nginx upload limit rises from 30 MB to 500 MB (`client_max_body_size`). A video upload is read into memory,
  so a 500 MB upload needs about 500 MB of RAM; lower the video size setting if the host is small.
- Compose mounts `SITEBUILDER_BACKUP_HOST_DIR` (default `./backups`) at `/opt/skewstone/backups`. Create it owned by uid
  1000, mode 0700, or backups fail. The `SITEBUILDER_BACKUP_S3_*` variables no longer do anything.
- Plugin core ranges: see the Block API note above.

## v0.1.3 (2026-12-05)

Roles move into install.db, and every install gets one.

- **Block API:** no changes. Block schemas and versions are the same as 0.1.2. Plugins for core `>=0.1.0 <0.2.0`
  keep working.
- **Access:** every install (including a single-site one) gets an `install.db` on first start. People's roles and the
  operator flag live only there. Migration 0013 drops `users.role` and `users.is_operator` after copying any roles
  `install.db` does not already have, and backs up both files first. An upgrade from 0.1.2 keeps the same people and
  roles.
- **Builder:** the live-site link uses the site's primary address from install.db (a confirmed custom domain, otherwise
  the built-in one).
- **Public demo:** goldens and sandboxes carry install.db; the visitor is still operator of both demo sites. The demo
  host no longer serves the tunnel-only marketing, docs and plugins vhosts (those live on the public marketing host).

## v0.1.2 (2026-12-05)

Multisite reaches its contract step, and the public demo becomes a two-site install.

- **Block API:** no changes. Block schemas and versions are the same as 0.1.1. Plugins for core `>=0.1.0 <0.2.0`
  keep working.
- **Multisite:** import a standalone install as a site; site templates (Riverside, Lumenvale Group); a Domains screen
  (manual mode); canonical links and site addresses come from install.db.
- **Agents (breaking on multisite installs):** the un-prefixed `/agent/mcp` and `/agent/v1` answer 410 on a multisite
  install. Use the site-scoped `/agent/s/<slug>/mcp`; the Agents tab shows it. Single-site installs are unchanged.
- **Public demo:** a whole-install sandbox per visitor with Riverside (riverside.skewstone.com) and Lumenvale Group
  (demo.skewstone.com); the visitor is operator in their sandbox. Domains and new sites are locked. Deployed only from
  release tags with `deploy/skewstone/deploy-demo.sh`.
- Also: Sections screen and per-type site CSS, plugin settings pinned on releases, per-person AI tokens, site invites,
  automatic edge sync.
