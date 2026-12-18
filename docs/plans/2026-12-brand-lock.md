# Plan: make the brand lock real (content/design split, section CSS, Editor renamed Designer)

Slug: `brand-lock`. Size M to L. Dev-server port if needed: 3104.

Decided by the maintainer on 18 Dec 2026. Do all three parts in one PR (or two stacked PRs if it grows large: say so
in your report).

## Background

Roles are a ladder in `shared/roles.ts`: publisher (lowest, the content person) < editor < admin. Rights map to a
minimum role there (`'sitePart.edit': 'editor'`, `'page.edit': 'publisher'`, `'brand.edit': 'editor'`). Only
`server/services/policy/` may compare roles or call `can`. Agent tools map to rights in
`server/services/agent/discovery.ts` (around lines 65-91) and gateway areas in `server/services/agent/gateway.ts:278-281`.
The worked example operation is `server/services/ops/site-parts/edit_site_part.ts`.

The brand lock means staff (publishers) can change words and content but not the look. Two gaps break it.

## 1. Site parts split into content and design

Today menus, banner, header and footer all need `sitePart.edit` (editor). Staff can't post a holiday banner, add a
page to the menu or change opening hours, so owners promote them to editor and unlock the brand.

- Add a content right (for example `sitePart.content`, publisher) beside `sitePart.edit` (designer).
- Publisher may: add, remove, reorder and rename menu items; edit the banner's text, link and on/off; edit the
  footer's words and contact details (`set_footer` is already words only; check). Each through the existing
  operations or a narrow new one; an operation never checks roles itself, it declares its right.
- Designer keeps: header layout, colours, logo, variants, adding or deleting site parts, and anything that changes
  look. Where one operation mixes content and look in one input, split the check by field in policy, or split the
  operation. Choose the cleanest and explain it.
- GUI: the site-part editor shows the content controls to publishers and hides or disables the design controls via
  `capabilities` / `affordances` (never `can()` in a page).
- `server/services/policy/authorise.ts:11` has a `SITE_PART_EDIT_REFUSAL` message; give the content right a matching
  message.

## 2. Section CSS becomes a designer right

`set_block_css` uses `page.edit`, so a publisher can restyle any section. Move it to the designer level (reuse
`brand.edit` or a new right `block.css`; pick one and justify). The GUI's section CSS control follows the capability.
Check the AI assistant's tool list honours it.

## 3. Rename Editor to Designer

"Editor" means the content person in most CMSs. Rename the role value `editor` to `designer` everywhere: `shared/roles.ts`,
policy, stored data, GUI labels, invites, API and MCP schemas, docs, generated agent docs, tests and fixtures.

- Stored data: a migration for every database that stores a role (site files under `server/db/migrations/` and
  `install.db` in `server/db/install-migrations.ts`). Follow migration `0010` (which turned approvers into admins) as
  the pattern. Check memberships, invites, sessions or tokens that copy a role, the demo golden, and kit or fixture
  data. Backups restored from before the change must still load (check `backup-restore.ts`).
- Inputs: accept `editor` as an input alias for one release only if it is cheap and contained in one place; otherwise
  no alias (nothing is released to outside users yet). State the choice.
- Comment in `shared/roles.ts` lines 8-10 describes the roles; update it.
- Docs: `docs/04-gui.md`, `docs/agent-gateway.md`, `docs-site/guide/` pages about roles and people, ADRs only where
  they state the current rule (add a dated note rather than rewriting history).

## Out of scope

Limiting people to page folders; renaming Publisher; the global people area.

## Tests

- Policy tests: a publisher can change banner text and menu items, can't change header layout, logo, colours or
  section CSS; a designer can.
- Migration test: an `editor` row becomes `designer`; running twice is safe.
- Agent tools: the refusals for a publisher are the plain messages.

## Decisions (18 Dec 2026)

The work is one PR. Choices the plan left open:

- **Field split, not new operations.** `set_footer` is not words-only: it also sets layout, appearance and which menus the footer shows. `edit_site_part` declares `sitePart.content`. Policy raises that to `sitePart.edit` when the saved document changes the look (`sitePartWriteNeedsDesign`). The same check runs in `editSitePart` for the agent and kit callers that do not go through `invoke`.
- **New right `block.css`**, designer, not a reuse of `brand.edit`. Section CSS is one section on one page. The refusal and the capability stay specific. `apply_page_ops` keeps `page.edit` and also requires `block.css` when the batch contains `set_block_css`.
- **No `editor` input alias.** Nothing is released. `roleFromStored` maps `editor` to `designer` only when an old site file is copied or imported.
- **No new site-file SQL migration.** Migration 0013 already dropped `users.role`. A later `UPDATE users SET role` would fail on every current database. Install migration `0006_role_designer.sql` rewrites memberships. Copying a pre-0013 backup maps the role as it is inserted.

Words a publisher may change: menu labels, links, order and removal (a tile leaves with its item); banner message, link and on/off; footer text, contact, social, tagline, headings, charity number and legal text. Look: the whole header, a menu child's image or featured flag, banner tone, footer layout, appearance and menu keys, and adding or deleting a site part. Logo and brand colours stay `brand.edit`.
