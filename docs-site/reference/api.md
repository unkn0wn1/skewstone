---
title: API
---

# Agent API

Generated from `docs/agent-gateway-openapi.json`. This reference lists **193** operations. The count is produced by the generator.

| Method | Path | Summary |
| --- | --- | --- |
| `GET` | `/site` | Start here: the site, and what this token may do (its owner's access). |
| `GET` | `/site-kits` | List the site kits: a short look for each. |
| `POST` | `/site-kits/get` | Read one kit as payloads for the existing write ops. |
| `POST` | `/kits/import` | Copy kit pictures into the media library. |
| `POST` | `/kits/look` | Copy a kit’s brand, header, footer and new-section layouts onto the current site. |
| `GET` | `/ops` | Cheap index: every tool this token may call (name, one-line summary, group). |
| `GET` | `/ops/describe` | Full input schema, description and example for one tool. |
| `GET` | `/checks` | Speed, accessibility and SEO checks on a draft page (or every page in a change). |
| `GET` | `/preview-screenshot` | Photograph a draft page (desktop, mobile, or chosen widths). |
| `GET` | `/pages` | List the pages of the site, with their address, type and state. |
| `GET` | `/page` | Read one page: every section with its id, text, rich text as markdown and links. |
| `GET` | `/site-part` | Read the header, footer, a menu, or the banner. |
| `GET` | `/site-parts` | List menus, the header, the footer and banners, with their ids. |
| `GET` | `/site-parts/{site_part_id}` | Read one site part document by id. |
| `GET` | `/site-parts/{site_part_id}/versions` | List the saved versions of one site part. |
| `POST` | `/site-parts/{site_part_id}/ops` | Replace a site part draft with a whole document. |
| `GET` | `/components` | The section types a page can be built from, with guidance and the exact props of each. |
| `GET` | `/plugins/catalog` | Section picker and Header / Footer plugins: blocks, loaded header and footer plugins, and site defaults. |
| `GET` | `/page-types` | The page types (templates) and which sections each allows or requires. |
| `GET` | `/search` | Find words anywhere on the site: every page, the header, footer, menus and banner. |
| `GET` | `/links` | Find every link to an address across the whole site, including buttons, menus and the footer. |
| `GET` | `/changes` | Your recent changes and their state. |
| `GET` | `/changes/{change_id}` | One change: its state and what it does. |
| `GET` | `/changes/{change_id}/preview` | Show exactly what an open change would do, and whether a rule would refuse it. Changes nothing. |
| `POST` | `/edits/text` | Replace words on one page, or everywhere on the site. |
| `POST` | `/edits/remove-link` | Take a link down: remove every link to an address on a page or the whole site. |
| `POST` | `/edits/replace-link` | Point every link to one address at a different address. |
| `POST` | `/edits/insert-rich-text` | Add paragraphs, headings, lists or quotes to a text section, written in simple markdown. |
| `POST` | `/edits/component` | Change props of one section, for example a heading, button or list of cards. |
| `POST` | `/edits/block-css` | Set or clear the custom CSS on one section. |
| `POST` | `/edits/add-component` | Add a section to a page. |
| `POST` | `/edits/remove-component` | Remove one section from a page. |
| `POST` | `/edits/move-component` | Move a section up or down a page. |
| `POST` | `/edits/page-details` | Change a page's title, address, parent, search settings, date or tags. |
| `POST` | `/edits/create-page` | Create a new page as a draft. |
| `POST` | `/edits/create-pages` | Build several new pages (and menu entries) as one draft change. |
| `POST` | `/edits/menu/remove-item` | Remove an item from a menu. |
| `POST` | `/edits/menu/add-item` | Add an item to a menu. |
| `POST` | `/edits/menu/rename-item` | Change the words on a menu item. |
| `POST` | `/edits/menu/set-tile` | Set or clear a photo tile on a mega-menu sub-item. |
| `POST` | `/edits/banner` | Show, change or hide the site-wide banner. |
| `POST` | `/edits/header` | Change the header button, the small link, style, colours or menu. |
| `POST` | `/edits/footer` | Change the footer words, contact, social links, tagline, layout, appearance (light or dark), menus or charity number. |
| `GET` | `/media` | List photos, videos, documents and fonts in the media library, newest first. |
| `GET` | `/media/{media_id}` | Read one library file: its metadata, crops and which pages use it. |
| `POST` | `/media/imports` | Import photos into the media library from public addresses, one or up to 25 per call (runs in the background). |
| `POST` | `/media/uploads` | Upload photos, video, documents or a WOFF2 (base64). Each file is limited by its kind, the same limits as the library. |
| `POST` | `/media/{media_id}/focal-point` | Set the point of a photo to keep in view when it is cropped to fit. |
| `GET` | `/media/imports/{import_id}` | See whether a photo import has finished, and get its media_id. |
| `POST` | `/media/{media_id}/alt` | Set the alt text of a photo in the library (or mark it decorative). |
| `POST` | `/media/{media_id}/crop` | Store a crop rectangle on a photo (a ratio and an optional breakpoint). |
| `POST` | `/media/{media_id}/suggest-alt` | Ask the configured assistant for alt text for one photo. Nothing is saved. |
| `POST` | `/media/suggest-alt` | Ask the configured assistant for alt text for several photos. Nothing is saved. |
| `POST` | `/page-briefs` | Start a new-page interview. |
| `GET` | `/page-briefs/{brief_id}` | Read a page brief you started. |
| `POST` | `/page-briefs/{brief_id}/answers` | Answer one page-brief question. |
| `POST` | `/page-briefs/{brief_id}/build` | Build a draft page from a page brief. |
| `GET` | `/notifications` | List in-app notifications for the person this token acts as. |
| `POST` | `/changes/{change_id}/publish` | Make a change live NOW, as the person you act for. |
| `POST` | `/changes/publish` | Publish several open changes together as one rebuild. |
| `POST` | `/pages/{page_id}/publish` | Publish one page now. Undo restores the previous live version. |
| `POST` | `/site-parts/{site_part_id}/publish` | Publish one site part now. Undo restores the previous live version. |
| `GET` | `/pages/{page_id}/versions/{version_id}` | Read one sealed page version. |
| `POST` | `/pages/{page_id}/checkpoint` | Save a named page checkpoint. |
| `GET` | `/reviews` | List publish records this person can see. |
| `GET` | `/reviews/{review_id}` | Read one publish record. |
| `POST` | `/reviews/{review_id}/comments` | Add a comment on a publish record. |
| `POST` | `/changes/{change_id}/discard` | Throw away an open change you do not want. Live pages are untouched. |
| `POST` | `/changes/{change_id}/undo` | Undo a change that went live: restore the earlier content as a new change. |
| `GET` | `/preview-links/status` | Whether preview links are on. |
| `GET` | `/preview-links` | List preview links for a page or change. |
| `POST` | `/preview-links/create` | Create a preview link. |
| `POST` | `/preview-links/revoke` | Revoke one preview link. |
| `GET` | `/manage/settings` | Read the site settings: name, domain, tracking, SEO, AI and mail setup. |
| `POST` | `/manage/settings/update` | Change site settings: name, public domain, title pattern, time zone, tracking, SEO, AI, mail. |
| `GET` | `/manage/domains` | List this site's addresses and the DNS records for a new one. |
| `POST` | `/manage/domains/change` | Add, confirm, fail, make primary, or remove a site address. |
| `GET` | `/manage/sites` | List the sites your owner can open, with their role on each and whether this token can use it. |
| `POST` | `/manage/sites/create` | Operator only: create a new site, with starter parts or from a kit. |
| `POST` | `/manage/secrets` | Store an API key or secret (write-only). It can never be read back. |
| `POST` | `/soul` | Change the AI personality the builder assistant uses. |
| `GET` | `/site/voice` | Read the house style for published words. |
| `POST` | `/site-voice` | Change how published words on this site should sound. |
| `GET` | `/manage/agent/presets` | List ready-made deny-rule presets and the action vocabulary. |
| `GET` | `/manage/agent/audit` | List agent audit events on this site, newest first. |
| `GET` | `/manage/agent/changes` | List every agent change on this site. |
| `GET` | `/manage/agent/changes/get` | Read one agent change as an admin. |
| `GET` | `/manage/agent/changes/preview` | Preview an agent change for an admin. |
| `GET` | `/manage/soul` | Read the full AI personality, comments included. |
| `GET` | `/soul/proposals` | List leftover AI personality proposals. |
| `POST` | `/soul/proposals/approve` | Approve a leftover AI personality proposal. |
| `POST` | `/soul/proposals/reject` | Reject a leftover AI personality proposal. |
| `POST` | `/manage/agent-alerts` | Set where agent alerts (published, blocked, paused, publish volume) are sent. |
| `POST` | `/manage/mail/test` | Send a test email through the site's mail setup. |
| `POST` | `/manage/ai/test` | Check that the AI provider settings work. |
| `POST` | `/manage/mail/google/start` | Start connecting Google Workspace for mail. Returns a sign-in link for a person to open. |
| `POST` | `/manage/mail/google/disconnect` | Disconnect the Google Workspace mail connection. |
| `POST` | `/manage/ai/xai/disconnect` | Disconnect the xAI sign-in used by the builder assistant. |
| `GET` | `/manage/users` | List the people who can sign in, with their role and status. |
| `POST` | `/manage/users/invite` | Invite a person and give them a role. |
| `POST` | `/manage/users/update` | Change a user's role, operator flag or active status. |
| `POST` | `/manage/users/reset-totp` | Reset a user's two-factor sign-in. |
| `GET` | `/manage/tokens` | List the agent tokens: name, access, rules, status. Never the secrets. |
| `POST` | `/manage/tokens/update` | Change another agent token: name, access, deny rules, limits, expiry, pause or resume. |
| `POST` | `/manage/tokens/create` | Make an agent token for a user (or your own owner). Returns the secret once. |
| `POST` | `/manage/tokens/rotate` | Give a token a new secret. The old secret stops at once. Returns the new one once. |
| `POST` | `/manage/tokens/revoke` | Revoke an agent token for good. Revoking your own ends this connection. |
| `POST` | `/manage/agents/pause` | Pause or resume every agent token at once (the kill switch). |
| `POST` | `/manage/agents/app-connections` | Allow or refuse AI app connections on this site. |
| `GET` | `/manage/brand` | Read the brand draft: colours, shape, fonts, logo, theme and site-wide CSS. |
| `POST` | `/manage/brand/edit` | Change the brand draft: colours, shape, fonts, logo, theme, site-wide CSS. |
| `POST` | `/manage/brand/replace` | Replace the brand draft with a whole document. |
| `POST` | `/manage/brand/publish` | Publish the brand draft, putting the new look live. |
| `GET` | `/manage/brand/versions` | List earlier saved versions of the brand. |
| `GET` | `/manage/page-types/get` | Read a page type's rules: which sections it allows, requires and orders. |
| `POST` | `/manage/page-types/create` | Create a new page type (template) as a draft. |
| `POST` | `/manage/page-types/update` | Change a page type's rules (draft). |
| `POST` | `/manage/page-types/publish` | Publish a page type draft. |
| `GET` | `/manage/plugins` | List installed plugins, their slot, trust label, settings, site CSS and any waiting proposals. |
| `GET` | `/manage/plugins/repository` | List the plugins offered by the official plugin repository. |
| `POST` | `/manage/plugins/scaffold` | Start a new plugin: returns the files of a minimal block, header or footer package. |
| `POST` | `/manage/plugins/validate` | Check plugin files without installing them. |
| `POST` | `/manage/plugins/install` | Install a declarative plugin from text files, as a self-installed plugin. |
| `POST` | `/manage/plugins/install-from-repository` | Install a plugin from the signed plugin repository. |
| `POST` | `/manage/plugins/enabled` | Turn a plugin on or off. |
| `POST` | `/manage/plugins/remove` | Uninstall a plugin. Its stored settings are kept until removed. |
| `POST` | `/manage/plugins/settings` | Save a plugin's settings. |
| `POST` | `/manage/plugins/check-endpoint` | Check a plugin backend reply. |
| `POST` | `/manage/plugins/css` | Save the site's own CSS for a plugin's blocks. |
| `POST` | `/manage/components/style` | Style a section type site-wide, or set its defaults for new sections. |
| `POST` | `/manage/plugins/remove-data` | Delete the leftover data of an uninstalled plugin. |
| `POST` | `/manage/plugins/decide` | Approve or reject a waiting plugin: an old proposal, or a plugin that asks for outside origins. |
| `GET` | `/manage/redirects` | List the site's redirects. |
| `POST` | `/manage/redirects/create` | Add a redirect from an old address to a new one. |
| `POST` | `/manage/redirects/delete` | Delete a redirect. |
| `GET` | `/manage/embeds` | List registered donation forms and embeds. |
| `POST` | `/manage/embeds/create` | Register an embed or donation form. |
| `POST` | `/manage/embeds/update` | Set a Raise form kind. |
| `POST` | `/manage/pages/delete` | Move a page to the bin (taking it offline if it was live). |
| `POST` | `/manage/pages/restore` | Restore a page from the bin by undoing its delete. |
| `POST` | `/manage/pages/unpublish` | Take a live page offline, optionally forwarding its address. |
| `GET` | `/manage/pages/versions` | List the saved versions of a page. |
| `POST` | `/manage/pages/restore-version` | Restore an older version of a page as the new draft. |
| `POST` | `/manage/media/delete` | Move a photo to the media bin. |
| `POST` | `/manage/site-parts/add` | Add a header, footer, menu or banner (a draft until edited and published). |
| `GET` | `/manage/releases` | List recent site releases (what has been live). |
| `POST` | `/manage/releases/rebuild` | Re-render every live page into a new release. |
| `POST` | `/manage/releases/rollback` | Roll the whole live site back to an earlier release. |
| `GET` | `/manage/audit` | Read the audit log: who changed what, and whether a person, the assistant or a token did. |
| `GET` | `/manage/memory` | List the assistant's saved memory (site and the owner's own). |
| `POST` | `/manage/memory/add` | Save a short note in the assistant's memory. |
| `POST` | `/manage/memory/delete` | Delete a memory note. |
| `GET` | `/manage/install/sites` | Operator only: every site on this install, including archived, with host and last publish. |
| `POST` | `/manage/install/sites/status` | Operator only: archive a site or put it back. Files are kept. |
| `GET` | `/manage/system` | Operator only: server version, disk, last backup, and one row per site. |
| `GET` | `/manage/backups` | Operator only: backup settings, recent backup runs and the stored backup folders. |
| `POST` | `/manage/backups/create` | Operator only: start a backup now. |
| `POST` | `/manage/backups/key` | Operator only: create or replace the backup encryption key. |
| `GET` | `/manage/job` | Check a background job (a backup, a publish, an email). |
| `POST` | `/preview-links/revoke-all` | Revoke every preview link on the site. |
| `POST` | `/manage/changes/admin-undo` | Undo a published change as an admin (any principal). |
| `GET` | `/manage/templates` | List page types as the builder does, with live and unpublished flags. |
| `GET` | `/manage/templates/{template_id}/versions` | List saved versions of one page type. |
| `GET` | `/manage/component-styles` | List section types with the site CSS and defaults from the Sections screen. |
| `GET` | `/manage/embeds/screen` | The Forms screen: embeds plus which providers and hosts are allowed. |
| `POST` | `/manage/embeds/archive` | Archive an embed. |
| `POST` | `/manage/memory/accept` | Accept a proposed memory note. |
| `GET` | `/manage/agent-alerts/current` | Read the agent alert address and events. |
| `POST` | `/manage/agent-alerts/test` | Send one test agent alert. |
| `GET` | `/manage/ai/models` | List AI models for the Settings picker. |
| `POST` | `/manage/backups/settings` | Operator only: update the backup folder and encryption. |
| `POST` | `/manage/plugins/install-archive` | Install a plugin from a .tar.gz you send. |
| `GET` | `/manage/people` | List people across the sites you may see. |
| `GET` | `/manage/people/get` | One person, cut to the sites you may see. |
| `POST` | `/manage/people/membership` | Change a person's membership on a named site, or the operator flag. |
| `POST` | `/manage/people/deactivate` | Operator only: deactivate the account, end every session, and pause every token they own. |
| `POST` | `/manage/people/reactivate` | Operator only: reactivate a deactivated account. Tokens stay paused. |
| `GET` | `/manage/tokens/all` | Operator only: tokens across sites, including app connections. |
| `GET` | `/manage/install/mail` | Operator only: the install mailer. |
| `POST` | `/manage/install/mail/update` | Operator only: change the install mailer. |
| `POST` | `/manage/install/mail/test` | Operator only: test the install mailer. |
| `POST` | `/manage/install/mail/google/start` | Operator only: connect Google for the install mailer. |
| `GET` | `/manage/install/oidc` | Operator only: company sign-in providers. |
| `GET` | `/manage/install/oidc/{provider_id}` | Operator only: one company sign-in provider. |
| `POST` | `/manage/install/oidc/create` | Operator only: add a company sign-in provider. |
| `POST` | `/manage/install/oidc/{provider_id}/update` | Operator only: change a company sign-in provider. |
| `POST` | `/manage/install/oidc/{provider_id}/delete` | Operator only: delete a company sign-in provider. |
| `POST` | `/manage/install/oidc/required-domains` | Operator only: domains that must use company sign-in. |
| `POST` | `/manage/install/oidc/test` | Operator only: test OpenID Connect discovery. |
| `POST` | `/pages/{page_id}/schedule-publish` | Set a time for a page to go live. |
| `POST` | `/pages/{page_id}/schedule-unpublish` | Set a time for a page to go offline. |
| `POST` | `/schedules/{schedule_id}/cancel` | Cancel a pending page schedule. |
| `GET` | `/pages/{page_id}/schedules` | List a page's schedules and time zone. |

The same operations are the tools in [Tools](/reference/tools). Nothing here is copied by hand.
