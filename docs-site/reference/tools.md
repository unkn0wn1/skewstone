---
title: Tools
---

# Agent tools

Generated from `docs/agent-gateway-tools.md`. This reference lists **193** tools. The count is produced by the generator.

| Tool | Kind | REST | What it does |
| --- | --- | --- | --- |
| `get_site` | content | read | `GET /agent/v1/site` | Start here: the site, and what this token may do (its owner's access). |
| `list_site_kits` | content | read | `GET /agent/v1/site-kits` | List the site kits: a short look for each. |
| `get_site_kit` | content | read | `POST /agent/v1/site-kits/get` | Read one kit as payloads for the existing write ops. |
| `import_kit_media` | content | draft | `POST /agent/v1/kits/import` | Copy kit pictures into the media library. |
| `apply_kit_look` | content | draft | `POST /agent/v1/kits/look` | Copy a kit’s brand, header, footer and new-section layouts onto the current site. |
| `list_ops` | content | read | `GET /agent/v1/ops` | Cheap index: every tool this token may call (name, one-line summary, group). |
| `describe_op` | content | read | `GET /agent/v1/ops/describe` | Full input schema, description and example for one tool. |
| `run_checks` | content | read | `GET /agent/v1/checks` | Speed, accessibility and SEO checks on a draft page (or every page in a change). |
| `preview_screenshot` | content | read | `GET /agent/v1/preview-screenshot` | Photograph a draft page (desktop, mobile, or chosen widths). |
| `list_pages` | content | read | `GET /agent/v1/pages` | List the pages of the site, with their address, type and state. |
| `get_page` | content | read | `GET /agent/v1/page` | Read one page: every section with its id, text, rich text as markdown and links. |
| `get_site_part` | content | read | `GET /agent/v1/site-part` | Read the header, footer, a menu, or the banner. |
| `list_site_parts` | content | read | `GET /agent/v1/site-parts` | List menus, the header, the footer and banners, with their ids. |
| `get_site_part_doc` | content | read | `GET /agent/v1/site-parts/{site_part_id}` | Read one site part document by id. |
| `list_site_part_versions` | content | read | `GET /agent/v1/site-parts/{site_part_id}/versions` | List the saved versions of one site part. |
| `edit_site_part` | content | draft | `POST /agent/v1/site-parts/{site_part_id}/ops` | Replace a site part draft with a whole document. |
| `list_components` | content | read | `GET /agent/v1/components` | The section types a page can be built from, with guidance and the exact props of each. |
| `plugin_catalog` | content | read | `GET /agent/v1/plugins/catalog` | Section picker and Header / Footer plugins: blocks, loaded header and footer plugins, and site defaults. |
| `list_page_types` | content | read | `GET /agent/v1/page-types` | The page types (templates) and which sections each allows or requires. |
| `search_content` | content | read | `GET /agent/v1/search` | Find words anywhere on the site: every page, the header, footer, menus and banner. |
| `find_links` | content | read | `GET /agent/v1/links` | Find every link to an address across the whole site, including buttons, menus and the footer. |
| `list_changes` | content | read | `GET /agent/v1/changes` | Your recent changes and their state. |
| `get_change` | content | read | `GET /agent/v1/changes/{change_id}` | One change: its state and what it does. |
| `preview_change` | content | read | `GET /agent/v1/changes/{change_id}/preview` | Show exactly what an open change would do, and whether a rule would refuse it. Changes nothing. |
| `edit_text` | content | draft | `POST /agent/v1/edits/text` | Replace words on one page, or everywhere on the site. |
| `remove_link` | content | draft | `POST /agent/v1/edits/remove-link` | Take a link down: remove every link to an address on a page or the whole site. |
| `replace_link` | content | draft | `POST /agent/v1/edits/replace-link` | Point every link to one address at a different address. |
| `insert_rich_text` | content | draft | `POST /agent/v1/edits/insert-rich-text` | Add paragraphs, headings, lists or quotes to a text section, written in simple markdown. |
| `edit_component` | content | draft | `POST /agent/v1/edits/component` | Change props of one section, for example a heading, button or list of cards. |
| `set_block_css` | content | draft | `POST /agent/v1/edits/block-css` | Set or clear the custom CSS on one section. |
| `add_component` | content | draft | `POST /agent/v1/edits/add-component` | Add a section to a page. |
| `remove_component` | content | draft | `POST /agent/v1/edits/remove-component` | Remove one section from a page. |
| `move_component` | content | draft | `POST /agent/v1/edits/move-component` | Move a section up or down a page. |
| `set_page_details` | content | draft | `POST /agent/v1/edits/page-details` | Change a page's title, address, parent, search settings, date or tags. |
| `create_page` | content | draft | `POST /agent/v1/edits/create-page` | Create a new page as a draft. |
| `create_pages` | content | draft | `POST /agent/v1/edits/create-pages` | Build several new pages (and menu entries) as one draft change. |
| `remove_menu_item` | content | draft | `POST /agent/v1/edits/menu/remove-item` | Remove an item from a menu. |
| `add_menu_item` | content | draft | `POST /agent/v1/edits/menu/add-item` | Add an item to a menu. |
| `rename_menu_item` | content | draft | `POST /agent/v1/edits/menu/rename-item` | Change the words on a menu item. |
| `set_menu_item_tile` | content | draft | `POST /agent/v1/edits/menu/set-tile` | Set or clear a photo tile on a mega-menu sub-item. |
| `set_banner` | content | draft | `POST /agent/v1/edits/banner` | Show, change or hide the site-wide banner. |
| `set_header` | content | draft | `POST /agent/v1/edits/header` | Change the header button, the small link, style, colours or menu. |
| `set_footer` | content | draft | `POST /agent/v1/edits/footer` | Change the footer words, contact, social links, tagline, layout, appearance (light or dark), menus or charity number. |
| `list_media` | content | read | `GET /agent/v1/media` | List photos, videos, documents and fonts in the media library, newest first. |
| `get_media` | content | read | `GET /agent/v1/media/{media_id}` | Read one library file: its metadata, crops and which pages use it. |
| `import_media` | content | draft | `POST /agent/v1/media/imports` | Import photos into the media library from public addresses, one or up to 25 per call (runs in the background). |
| `upload_media` | content | draft | `POST /agent/v1/media/uploads` | Upload photos, video, documents or a WOFF2 (base64). Each file is limited by its kind, the same limits as the library. |
| `set_media_focal_point` | content | draft | `POST /agent/v1/media/{media_id}/focal-point` | Set the point of a photo to keep in view when it is cropped to fit. |
| `get_media_import` | content | read | `GET /agent/v1/media/imports/{import_id}` | See whether a photo import has finished, and get its media_id. |
| `set_alt_text` | content | draft | `POST /agent/v1/media/{media_id}/alt` | Set the alt text of a photo in the library (or mark it decorative). |
| `approve_media_crop` | content | draft | `POST /agent/v1/media/{media_id}/crop` | Store a crop rectangle on a photo (a ratio and an optional breakpoint). |
| `suggest_media_alt` | content | read | `POST /agent/v1/media/{media_id}/suggest-alt` | Ask the configured assistant for alt text for one photo. Nothing is saved. |
| `suggest_media_alt_batch` | content | read | `POST /agent/v1/media/suggest-alt` | Ask the configured assistant for alt text for several photos. Nothing is saved. |
| `start_page_brief` | content | draft | `POST /agent/v1/page-briefs` | Start a new-page interview. |
| `get_page_brief` | content | read | `GET /agent/v1/page-briefs/{brief_id}` | Read a page brief you started. |
| `answer_page_brief` | content | draft | `POST /agent/v1/page-briefs/{brief_id}/answers` | Answer one page-brief question. |
| `build_page_brief` | content | draft | `POST /agent/v1/page-briefs/{brief_id}/build` | Build a draft page from a page brief. |
| `list_notifications` | content | read | `GET /agent/v1/notifications` | List in-app notifications for the person this token acts as. |
| `publish_change` | content | decide | `POST /agent/v1/changes/{change_id}/publish` | Make a change live NOW, as the person you act for. |
| `publish_changes` | content | decide | `POST /agent/v1/changes/publish` | Publish several open changes together as one rebuild. |
| `publish_page` | content | decide | `POST /agent/v1/pages/{page_id}/publish` | Publish one page now. Undo restores the previous live version. |
| `publish_site_part` | content | decide | `POST /agent/v1/site-parts/{site_part_id}/publish` | Publish one site part now. Undo restores the previous live version. |
| `get_page_version` | content | read | `GET /agent/v1/pages/{page_id}/versions/{version_id}` | Read one sealed page version. |
| `checkpoint_page` | content | draft | `POST /agent/v1/pages/{page_id}/checkpoint` | Save a named page checkpoint. |
| `list_reviews` | content | read | `GET /agent/v1/reviews` | List publish records this person can see. |
| `get_review` | content | read | `GET /agent/v1/reviews/{review_id}` | Read one publish record. |
| `add_review_comment` | content | draft | `POST /agent/v1/reviews/{review_id}/comments` | Add a comment on a publish record. |
| `discard_change` | content | decide | `POST /agent/v1/changes/{change_id}/discard` | Throw away an open change you do not want. Live pages are untouched. |
| `undo_change` | content | decide | `POST /agent/v1/changes/{change_id}/undo` | Undo a change that went live: restore the earlier content as a new change. |
| `preview_links_status` | content | read | `GET /agent/v1/preview-links/status` | Whether preview links are on. |
| `list_preview_links` | content | read | `GET /agent/v1/preview-links` | List preview links for a page or change. |
| `create_preview_link` | content | draft | `POST /agent/v1/preview-links/create` | Create a preview link. |
| `revoke_preview_link` | content | draft | `POST /agent/v1/preview-links/revoke` | Revoke one preview link. |
| `get_settings` | site_admin | read | `GET /agent/v1/manage/settings` | Read the site settings: name, domain, tracking, SEO, AI and mail setup. |
| `update_settings` | site_admin | manage | `POST /agent/v1/manage/settings/update` | Change site settings: name, public domain, title pattern, time zone, tracking, SEO, AI, mail. |
| `list_domains` | site_admin | read | `GET /agent/v1/manage/domains` | List this site's addresses and the DNS records for a new one. |
| `change_domain` | site_admin | manage | `POST /agent/v1/manage/domains/change` | Add, confirm, fail, make primary, or remove a site address. |
| `list_sites` | site_admin | read | `GET /agent/v1/manage/sites` | List the sites your owner can open, with their role on each and whether this token can use it. |
| `create_site` | site_admin | manage | `POST /agent/v1/manage/sites/create` | Operator only: create a new site, with starter parts or from a kit. |
| `write_secret` | site_admin | manage | `POST /agent/v1/manage/secrets` | Store an API key or secret (write-only). It can never be read back. |
| `update_soul` | site_admin | manage | `POST /agent/v1/soul` | Change the AI personality the builder assistant uses. |
| `get_site_voice` | site_admin | read | `GET /agent/v1/site/voice` | Read the house style for published words. |
| `update_site_voice` | site_admin | manage | `POST /agent/v1/site-voice` | Change how published words on this site should sound. |
| `agent_presets` | site_admin | read | `GET /agent/v1/manage/agent/presets` | List ready-made deny-rule presets and the action vocabulary. |
| `list_agent_audit` | site_admin | read | `GET /agent/v1/manage/agent/audit` | List agent audit events on this site, newest first. |
| `list_agent_changes` | site_admin | read | `GET /agent/v1/manage/agent/changes` | List every agent change on this site. |
| `get_agent_change` | site_admin | read | `GET /agent/v1/manage/agent/changes/get` | Read one agent change as an admin. |
| `preview_agent_change` | site_admin | read | `GET /agent/v1/manage/agent/changes/preview` | Preview an agent change for an admin. |
| `get_soul` | site_admin | read | `GET /agent/v1/manage/soul` | Read the full AI personality, comments included. |
| `list_soul_proposals` | site_admin | read | `GET /agent/v1/soul/proposals` | List leftover AI personality proposals. |
| `approve_soul_proposal` | site_admin | manage | `POST /agent/v1/soul/proposals/approve` | Approve a leftover AI personality proposal. |
| `reject_soul_proposal` | site_admin | manage | `POST /agent/v1/soul/proposals/reject` | Reject a leftover AI personality proposal. |
| `set_agent_alerts` | site_admin | manage | `POST /agent/v1/manage/agent-alerts` | Set where agent alerts (published, blocked, paused, publish volume) are sent. |
| `send_test_email` | site_admin | manage | `POST /agent/v1/manage/mail/test` | Send a test email through the site's mail setup. |
| `test_ai_connection` | site_admin | manage | `POST /agent/v1/manage/ai/test` | Check that the AI provider settings work. |
| `start_google_mail_connect` | site_admin | manage | `POST /agent/v1/manage/mail/google/start` | Start connecting Google Workspace for mail. Returns a sign-in link for a person to open. |
| `disconnect_google_mail` | site_admin | manage | `POST /agent/v1/manage/mail/google/disconnect` | Disconnect the Google Workspace mail connection. |
| `disconnect_xai_login` | site_admin | manage | `POST /agent/v1/manage/ai/xai/disconnect` | Disconnect the xAI sign-in used by the builder assistant. |
| `list_users` | site_admin | read | `GET /agent/v1/manage/users` | List the people who can sign in, with their role and status. |
| `invite_user` | site_admin | manage | `POST /agent/v1/manage/users/invite` | Invite a person and give them a role. |
| `update_user` | site_admin | manage | `POST /agent/v1/manage/users/update` | Change a user's role, operator flag or active status. |
| `reset_user_totp` | site_admin | manage | `POST /agent/v1/manage/users/reset-totp` | Reset a user's two-factor sign-in. |
| `list_tokens` | site_admin | read | `GET /agent/v1/manage/tokens` | List the agent tokens: name, access, rules, status. Never the secrets. |
| `update_token` | site_admin | manage | `POST /agent/v1/manage/tokens/update` | Change another agent token: name, access, deny rules, limits, expiry, pause or resume. |
| `create_token` | site_admin | manage | `POST /agent/v1/manage/tokens/create` | Make an agent token for a user (or your own owner). Returns the secret once. |
| `rotate_token` | site_admin | manage | `POST /agent/v1/manage/tokens/rotate` | Give a token a new secret. The old secret stops at once. Returns the new one once. |
| `revoke_token` | site_admin | manage | `POST /agent/v1/manage/tokens/revoke` | Revoke an agent token for good. Revoking your own ends this connection. |
| `set_agents_paused` | site_admin | manage | `POST /agent/v1/manage/agents/pause` | Pause or resume every agent token at once (the kill switch). |
| `set_app_connections` | site_admin | manage | `POST /agent/v1/manage/agents/app-connections` | Allow or refuse AI app connections on this site. |
| `get_brand` | design | read | `GET /agent/v1/manage/brand` | Read the brand draft: colours, shape, fonts, logo, theme and site-wide CSS. |
| `edit_brand` | design | manage | `POST /agent/v1/manage/brand/edit` | Change the brand draft: colours, shape, fonts, logo, theme, site-wide CSS. |
| `replace_brand` | design | manage | `POST /agent/v1/manage/brand/replace` | Replace the brand draft with a whole document. |
| `publish_brand` | design | manage | `POST /agent/v1/manage/brand/publish` | Publish the brand draft, putting the new look live. |
| `list_brand_versions` | design | read | `GET /agent/v1/manage/brand/versions` | List earlier saved versions of the brand. |
| `get_page_type` | design | read | `GET /agent/v1/manage/page-types/get` | Read a page type's rules: which sections it allows, requires and orders. |
| `define_page_type` | design | manage | `POST /agent/v1/manage/page-types/create` | Create a new page type (template) as a draft. |
| `update_page_type` | design | manage | `POST /agent/v1/manage/page-types/update` | Change a page type's rules (draft). |
| `publish_page_type` | design | manage | `POST /agent/v1/manage/page-types/publish` | Publish a page type draft. |
| `list_plugins` | plugins | read | `GET /agent/v1/manage/plugins` | List installed plugins, their slot, trust label, settings, site CSS and any waiting proposals. |
| `list_plugin_repository` | plugins | read | `GET /agent/v1/manage/plugins/repository` | List the plugins offered by the official plugin repository. |
| `scaffold_plugin` | plugins | read | `POST /agent/v1/manage/plugins/scaffold` | Start a new plugin: returns the files of a minimal block, header or footer package. |
| `validate_plugin` | plugins | read | `POST /agent/v1/manage/plugins/validate` | Check plugin files without installing them. |
| `install_plugin` | plugins | manage | `POST /agent/v1/manage/plugins/install` | Install a declarative plugin from text files, as a self-installed plugin. |
| `install_plugin_from_repository` | plugins | manage | `POST /agent/v1/manage/plugins/install-from-repository` | Install a plugin from the signed plugin repository. |
| `set_plugin_enabled` | plugins | manage | `POST /agent/v1/manage/plugins/enabled` | Turn a plugin on or off. |
| `remove_plugin` | plugins | manage | `POST /agent/v1/manage/plugins/remove` | Uninstall a plugin. Its stored settings are kept until removed. |
| `save_plugin_settings` | plugins | manage | `POST /agent/v1/manage/plugins/settings` | Save a plugin's settings. |
| `check_plugin_endpoint` | plugins | read | `POST /agent/v1/manage/plugins/check-endpoint` | Check a plugin backend reply. |
| `set_plugin_css` | plugins | manage | `POST /agent/v1/manage/plugins/css` | Save the site's own CSS for a plugin's blocks. |
| `set_component_style` | design | manage | `POST /agent/v1/manage/components/style` | Style a section type site-wide, or set its defaults for new sections. |
| `remove_plugin_data` | plugins | manage | `POST /agent/v1/manage/plugins/remove-data` | Delete the leftover data of an uninstalled plugin. |
| `decide_plugin` | plugins | manage | `POST /agent/v1/manage/plugins/decide` | Approve or reject a waiting plugin: an old proposal, or a plugin that asks for outside origins. |
| `list_redirects` | site_ops | read | `GET /agent/v1/manage/redirects` | List the site's redirects. |
| `create_redirect` | site_ops | manage | `POST /agent/v1/manage/redirects/create` | Add a redirect from an old address to a new one. |
| `delete_redirect` | site_ops | manage | `POST /agent/v1/manage/redirects/delete` | Delete a redirect. |
| `list_embeds` | site_ops | read | `GET /agent/v1/manage/embeds` | List registered donation forms and embeds. |
| `create_embed` | site_ops | manage | `POST /agent/v1/manage/embeds/create` | Register an embed or donation form. |
| `update_embed` | site_ops | manage | `POST /agent/v1/manage/embeds/update` | Set a Raise form kind. |
| `delete_page` | site_ops | manage | `POST /agent/v1/manage/pages/delete` | Move a page to the bin (taking it offline if it was live). |
| `restore_page_from_bin` | site_ops | manage | `POST /agent/v1/manage/pages/restore` | Restore a page from the bin by undoing its delete. |
| `unpublish_page` | site_ops | manage | `POST /agent/v1/manage/pages/unpublish` | Take a live page offline, optionally forwarding its address. |
| `list_page_versions` | site_ops | read | `GET /agent/v1/manage/pages/versions` | List the saved versions of a page. |
| `restore_page_version` | site_ops | manage | `POST /agent/v1/manage/pages/restore-version` | Restore an older version of a page as the new draft. |
| `delete_media` | site_ops | manage | `POST /agent/v1/manage/media/delete` | Move a photo to the media bin. |
| `add_site_part` | site_ops | manage | `POST /agent/v1/manage/site-parts/add` | Add a header, footer, menu or banner (a draft until edited and published). |
| `list_releases` | site_ops | read | `GET /agent/v1/manage/releases` | List recent site releases (what has been live). |
| `rebuild_site` | site_ops | manage | `POST /agent/v1/manage/releases/rebuild` | Re-render every live page into a new release. |
| `rollback_site` | site_ops | manage | `POST /agent/v1/manage/releases/rollback` | Roll the whole live site back to an earlier release. |
| `read_audit_log` | site_admin | read | `GET /agent/v1/manage/audit` | Read the audit log: who changed what, and whether a person, the assistant or a token did. |
| `list_memory` | site_admin | read | `GET /agent/v1/manage/memory` | List the assistant's saved memory (site and the owner's own). |
| `add_memory` | site_admin | manage | `POST /agent/v1/manage/memory/add` | Save a short note in the assistant's memory. |
| `delete_memory` | site_admin | manage | `POST /agent/v1/manage/memory/delete` | Delete a memory note. |
| `list_install_sites` | site_admin | read | `GET /agent/v1/manage/install/sites` | Operator only: every site on this install, including archived, with host and last publish. |
| `set_site_status` | site_admin | manage | `POST /agent/v1/manage/install/sites/status` | Operator only: archive a site or put it back. Files are kept. |
| `get_system_status` | site_admin | read | `GET /agent/v1/manage/system` | Operator only: server version, disk, last backup, and one row per site. |
| `list_backups` | site_admin | read | `GET /agent/v1/manage/backups` | Operator only: backup settings, recent backup runs and the stored backup folders. |
| `create_backup` | site_admin | manage | `POST /agent/v1/manage/backups/create` | Operator only: start a backup now. |
| `create_backup_key` | site_admin | manage | `POST /agent/v1/manage/backups/key` | Operator only: create or replace the backup encryption key. |
| `get_job` | content | read | `GET /agent/v1/manage/job` | Check a background job (a backup, a publish, an email). |
| `revoke_all_preview_links` | site_admin | manage | `POST /agent/v1/preview-links/revoke-all` | Revoke every preview link on the site. |
| `admin_undo_change` | site_admin | manage | `POST /agent/v1/manage/changes/admin-undo` | Undo a published change as an admin (any principal). |
| `list_templates` | design | read | `GET /agent/v1/manage/templates` | List page types as the builder does, with live and unpublished flags. |
| `list_template_versions` | design | read | `GET /agent/v1/manage/templates/{template_id}/versions` | List saved versions of one page type. |
| `list_component_styles` | design | read | `GET /agent/v1/manage/component-styles` | List section types with the site CSS and defaults from the Sections screen. |
| `embed_screen` | site_ops | read | `GET /agent/v1/manage/embeds/screen` | The Forms screen: embeds plus which providers and hosts are allowed. |
| `archive_embed` | site_ops | manage | `POST /agent/v1/manage/embeds/archive` | Archive an embed. |
| `accept_memory` | site_admin | manage | `POST /agent/v1/manage/memory/accept` | Accept a proposed memory note. |
| `get_agent_alerts` | site_admin | read | `GET /agent/v1/manage/agent-alerts/current` | Read the agent alert address and events. |
| `test_agent_alerts` | site_admin | manage | `POST /agent/v1/manage/agent-alerts/test` | Send one test agent alert. |
| `list_ai_models` | site_admin | read | `GET /agent/v1/manage/ai/models` | List AI models for the Settings picker. |
| `update_backup_settings` | site_admin | manage | `POST /agent/v1/manage/backups/settings` | Operator only: update the backup folder and encryption. |
| `install_plugin_archive` | plugins | manage | `POST /agent/v1/manage/plugins/install-archive` | Install a plugin from a .tar.gz you send. |
| `list_people` | site_admin | read | `GET /agent/v1/manage/people` | List people across the sites you may see. |
| `get_person` | site_admin | read | `GET /agent/v1/manage/people/get` | One person, cut to the sites you may see. |
| `update_membership` | site_admin | manage | `POST /agent/v1/manage/people/membership` | Change a person's membership on a named site, or the operator flag. |
| `deactivate_account` | site_admin | manage | `POST /agent/v1/manage/people/deactivate` | Operator only: deactivate the account, end every session, and pause every token they own. |
| `reactivate_account` | site_admin | manage | `POST /agent/v1/manage/people/reactivate` | Operator only: reactivate a deactivated account. Tokens stay paused. |
| `list_all_tokens` | site_admin | read | `GET /agent/v1/manage/tokens/all` | Operator only: tokens across sites, including app connections. |
| `get_install_mail` | site_admin | read | `GET /agent/v1/manage/install/mail` | Operator only: the install mailer. |
| `update_install_mail` | site_admin | manage | `POST /agent/v1/manage/install/mail/update` | Operator only: change the install mailer. |
| `send_install_mail_test` | site_admin | manage | `POST /agent/v1/manage/install/mail/test` | Operator only: test the install mailer. |
| `start_install_mail_connect` | site_admin | manage | `POST /agent/v1/manage/install/mail/google/start` | Operator only: connect Google for the install mailer. |
| `list_oidc_providers` | site_admin | read | `GET /agent/v1/manage/install/oidc` | Operator only: company sign-in providers. |
| `get_oidc_provider` | site_admin | read | `GET /agent/v1/manage/install/oidc/{provider_id}` | Operator only: one company sign-in provider. |
| `create_oidc_provider` | site_admin | manage | `POST /agent/v1/manage/install/oidc/create` | Operator only: add a company sign-in provider. |
| `update_oidc_provider` | site_admin | manage | `POST /agent/v1/manage/install/oidc/{provider_id}/update` | Operator only: change a company sign-in provider. |
| `delete_oidc_provider` | site_admin | manage | `POST /agent/v1/manage/install/oidc/{provider_id}/delete` | Operator only: delete a company sign-in provider. |
| `set_oidc_required_domains` | site_admin | manage | `POST /agent/v1/manage/install/oidc/required-domains` | Operator only: domains that must use company sign-in. |
| `test_oidc_provider` | site_admin | read | `POST /agent/v1/manage/install/oidc/test` | Operator only: test OpenID Connect discovery. |
| `schedule_page_publish` | content | decide | `POST /agent/v1/pages/{page_id}/schedule-publish` | Set a time for a page to go live. |
| `schedule_page_unpublish` | content | decide | `POST /agent/v1/pages/{page_id}/schedule-unpublish` | Set a time for a page to go offline. |
| `cancel_page_schedule` | content | decide | `POST /agent/v1/schedules/{schedule_id}/cancel` | Cancel a pending page schedule. |
| `list_page_schedules` | content | read | `GET /agent/v1/pages/{page_id}/schedules` | List a page's schedules and time zone. |

Field-by-field descriptions stay in the repository source. This page is regenerated by `npm --prefix docs-site run build`.
