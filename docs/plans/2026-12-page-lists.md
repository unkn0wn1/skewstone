# Plan: Page lists

**Status:** approved. The three open questions are decided below. The draft-title leak is a separate bug-fix PR (`published-link-titles`, port 3424) and is not part of these three.
**Date:** 19 Dec 2026.
**Slug:** `page-lists`. **Size:** L, three stacked PRs. **Dev-server ports if needed:** 3425 for page fields, 3426 for the block. Do not use 3000, 3109, 3110 or 3424.
**Decision already made (18 Dec):** pages are the items. A post is a page of a page type. A Page list block is rendered at publish. Published sites stay static. Do not reopen that.

Read `/www/skewstone-wt/plans/_common.md` before implementing. Work in a worktree. Copy this file into the first PR as `docs/plans/2026-12-page-lists.md`.

Scheduled publish is planned in `/www/skewstone-wt/plans/scheduled-publish.md` and is assumed to land first. The nightly job reuses the pieces named in [Nightly rebuild](#nightly-rebuild). Do not add a second timer or a second schedules table. The latest site migration is `0019_people_stub.sql`. Scheduled publish takes the next free number. This plan does not take a migration number unless `schedules.page_id` cannot be null, and then it stops and reports instead of writing that migration.

## Problem

A news index or a "latest news" strip is a hand-kept Cards section. The card title, text, image and date are copied into the block. They drift from the page.

`CardGrid` stores that copy (`shared/blocks/library.ts:373-435`). The library has no block that reads other pages (`shared/blocks/library.ts:1529`). The renderer draws whatever is stored on the block (`server/services/render.ts:1228-1253`).

A page has a title, a path, a page type and SEO, and nothing else a list can sort or filter on.

- The page row is id, parent, slug, path, template, title and workflow (`server/db/schema.ts:69-88`). No date, no tags, no hide-from-lists flag.
- The page document is `schemaVersion`, `title`, `seo` and `blocks` (`shared/page.ts:34-41`). `seo` is search title, description (160 characters), social image, canonical and noindex (`shared/page.ts:20-28`).
- The page tab in the editor sets title, address, search title, search description and noindex (`app/components/editor/InspectorPanel.vue:132-141`). It does not set the social image. `docs/04-gui.md:154` says it does. ADR 0033 records the gap: the inspector does not send `seo.image`, and `set_page_details` does (`docs/decisions/0033-page-ot-stays-gui-only.md:33-34`, `server/services/agent/gateway.ts:902-947`).
- Cards that use the social image will often be imageless until that control exists. The share tags already fall back to the site default image (`server/services/render.ts:2962`). A list must not.

Publishing one page does not refresh other pages that would display it.

- A page publish re-renders that page. It re-renders pages that link to it only when the path or the title changed (`server/services/publish.ts:106-120`). Unpublish does the same for inbound linkers (`server/services/publish.ts:142-148`).
- Those inbound ids come from links stored in the page document (`server/services/publish.ts:693-708`). A card link that is created while rendering is not stored, so it is invisible to that scan.
- A change to the description, the social image, a future date or a hide flag does not change the path or the title. `pageIdentityChanged` would not pick it up (`server/services/publish.ts:711-716`).
- Brand, site-part, plugin, settings and upgrade publishes already re-render every live page (`server/services/publish.ts:121-133`, `server/services/publish.ts:548-572`). Those do not need a new rule.

There is no clock that re-renders a site because a date passed. The worker ticks every second and runs due jobs (`server/plugins/02.worker.ts:61-81`). The only daily job is the install backup. After multisite it is queued install-wide on the lowest-id active site, and only if none ran in the last 20 hours (`server/services/backup.ts:513-548`). Jobs have a `runAt` (`server/services/jobs.ts:28-50`). Nothing uses it for content.

There is no RSS. `sitemap.xml` is rewritten on every release and skips noindex pages (`server/services/release.ts:140-151`, `server/services/render.ts:3185-3196`).

## Scope

Version one, and only this.

- New page fields: a date, tags, and hide from lists. The social image control on the page tab, which the field already has.
- One block, `PageList`. Source is a folder, a page type, or chosen pages. Sort is newest, oldest, title, or manual (chosen pages only). A limit. One optional tag. Pinned pages shown first, each with an optional until date. Pins belong to the list. Upcoming only. A "See all" link.
- Cards use the page title, the search description, the page's own social image and the date. The markup and the CSS are the existing card styles.
- At publish, also re-render every live page that contains a Page list.
- A nightly job drops expired pins and past events. It uses the scheduled-publish clock.
- One RSS feed per folder, written into the release.
- The same actions in the page editor, the block inspector, and MCP.

## Out of scope

- A collections table, a post entity, or a second content type.
- Numbered pages (`/news/page/2/`) and per-tag pages (`/news/tag/fundraising/`). Later, if asked.
- Showing tags on the card. Filtering by more than one tag. AND/OR tag logic.
- A separate excerpt. The card text is the search description.
- Site search, native forms, reusable sections.
- Changing who may edit a card layout. Layout and columns stay `page.edit`, the same as Cards. The kit CSS is the look. Do not add a designer-only prop. If the brand-lock work later classifies layout props as design, this block follows that split. It does not invent one.
- The draft-title leak in `pagesById`. That is the separate `published-link-titles` fix. This plan still reads list fields from the published version document, not from the pages row.

## Design

### Page fields

Store the new fields on the page document, with defaults, so a draft and the live page can differ and an old document still parses.

```ts
date: string | null          // YYYY-MM-DD, or null
tags: string[]               // 0 to 8, each 1 to 24 characters, stored lower case
hideFromLists: boolean       // default false
```

`pageDocSchema` is strict (`shared/page.ts:34-41`). Missing keys with defaults still parse. Do not raise `CURRENT_PAGE_SCHEMA_VERSION`. ADR 0047 says a version rises only when old content would fail (`docs/decisions/0047-content-model.md:40`). `PAGE_DOC_MIGRATIONS` stays empty (`shared/page.ts:45-46`). The next save writes the keys. No site-file SQL migration. The latest site migration is `0019_people_stub.sql`. Scheduled publish takes the next free number, not `0019`. `jobs.kind` is plain text with no check (`server/db/migrations/0000_init.sql:101-108`), so a new job kind is not a migration either. Install migrations stop at `0007_session_last_site.sql`. None of this touches `install.db`.

Do not put date, tags or the hide flag on the `pages` row. That row's title and path are rewritten on every draft save (`server/services/pages.ts:287-289`). A list that read them would show unpublished edits. The page type (`pages.template`) is rewritten on a draft, the same way as the title. A list reads the type stored on the release when that page was published. A release from before that field falls back to the row.

A date is a calendar day in the site time zone. Scheduled publish adds `settings.timezone`, default `UTC` (`scheduled-publish.md`, Time zone). Until that column is readable, compare as UTC, which is the same default. Today is still upcoming. The next local day it is past. A pin's until date is inclusive: show it on that day, drop it the next local day. Format the card label in that zone, `19 December 2026`, the same `en-GB` pattern as `shared/kits/expand.ts:9`.

Tags are letters, numbers and single hyphens. Trim, lower-case, drop empties, refuse duplicates. One tag on the block matches one tag on the page.

Hide from lists defaults off. It applies to a folder source, a page-type source and the folder feed. It does not apply to chosen pages. A page the person explicitly picked still shows.

The social image stays `seo.image`. Add the control. Do not add a second image field.

### The op and the rights

Add a client op `set_listing` next to `set_seo` in `shared/ops.ts` (`setSeoOp` is at lines 81-90, applied at 176-189). Fields: `date`, `tags`, `hideFromLists`, each optional so one field can change. Touches `listing.date`, `listing.tags`, `listing.hideFromLists`. Undo stores the previous values, the same way `set_seo` does.

This is the page draft pipeline, not a new migrated operation. ADR 0033 keeps `apply_page_ops` as the editor transport and sends the same fields through `set_page_details` for chat and MCP. Do not add `defineOperation` for these fields, and do not add an MCP twin of `apply_page_ops`.

The right stays `page.edit` (publisher). The batch is already checked in `server/services/policy/page-ops.ts:9`. The tool action stays `edit_page_details` (`server/services/agent/discovery.ts:94`). No new action, no `can()` outside `server/services/policy/`.

`pageDetailOps` (`server/services/agent/gateway.ts:903-947`) gains the three fields and pushes `set_listing`. Chat and MCP both call it. `set_page_details` returns the new fields as well as `seo`. `get_page` already returns the draft document, so the fields show up once they are on the doc. Extend the tool text so an agent knows they are there.

Wire names on MCP are snake_case, the same as `seo_description` (`server/services/agent/schemas.ts:334-347`): `date`, `tags`, `hide_from_lists`.

### The block

`PageList`, version 1, label "Page list", category `Lists`, `tier: 'core'`.

A new block is `core` so it stays off the all-blocks golden and that fixture stays byte-identical (`shared/blocks/library.ts:1531-1533`, `docs/03-block-model.md:138`). It is still in `CORE_BLOCKS`, the Add panel and the agent catalogue. The theme-budget showcase renders every core sample (`tests/theme-budget.test.ts:187`). The sample must be valid and must render with no catalog: a heading and no cards, and it must not be the reason a new stylesheet appears.

Props:

| Prop | Rule |
| --- | --- |
| `heading` | Optional, 80 characters. Same as Cards. |
| `source` | `{ kind: 'folder', path }` or `{ kind: 'type', pageType }` or `{ kind: 'pages', pageIds }`. |
| `sort` | `newest`, `oldest`, `title`, or `manual`. `manual` only when the source is `pages`. Anything else with `pages` is a validation error. `manual` with a folder or a type is a validation error. |
| `limit` | Integer, 1 to 24, default 6. The 24 is a named constant in `shared/budgets.ts`. |
| `tag` | Optional. Folder and type only. A tag on chosen pages is a validation error. |
| `pins` | Up to 12 `{ pageId, until }`. `until` is `YYYY-MM-DD` or omitted. Order is the pin order. |
| `upcoming` | Boolean, default false. |
| `seeAll` | Optional link, same `linkRef` as other blocks. No link means no "See all". |
| `layout` | `cards`, `plain`, `overlay`, `rows`. Default `cards`. Same enum as Cards. |
| `columns` | `2`, `3` or `4`. Omitted means 3. Ignored for `rows`, same as Cards. |
| `background` | The shared section background. |

`path` is a site path: `/`, or `/news`, with no trailing slash except `/`. `pageType` is a page-type key, the same shape as `pages.template`. `pageIds` is 1 to 24 ids. At edit time an unknown chosen id or an unknown pin id is a validation error, so a typo is caught. At render a missing or unpublished id is skipped, so a later unpublish does not fail the release.

Add `PageList` to `NEW_LIBRARY_BLOCKS` (`shared/templates.ts:61-77`) so a Home, Standard or Campaign type that already allowed the full library gains it on read. Add it to `ALL` in `server/services/seed-data.ts:5` so a new site's Home, Standard and Campaign allow it. Do not add it to Story. Do not add it to `COLUMN_ADD_EXCLUDED` (`app/utils/columns-outline.ts:8-9`). A list may sit in a column. `eachBlock` already walks column children, and the re-render scan must use it.

No new stylesheet. Extract the card markup in `server/services/render.ts:1228-1253` so Cards and Page list both call it. Feed the existing CSS predicates (`server/services/render.ts:341-352`) a props object built from the resolved cards, not from the stored Page list props. Those props have no `cards` array, so a check against the stored props would drop the label styles whenever a card has a date.

Resolved card:

- Title is `doc.title`, not the search title. The decision says the page's title.
- Text is `seo.description`. Omit the paragraph when it is empty.
- Image is `seo.image` only, and only when that id is in the media catalog. Do not use `defaultSocialImage`. Alt comes from the media row. Overlay skips a page with no image, because Cards already refuses an overlay card without one (`shared/blocks/library.ts:419-429`).
- Label is the date, formatted `19 December 2026` in the site zone. Omit it when there is no date.
- The title is the link to the page's published path. Do not invent a "Read more" label.
- The page being rendered is never one of its own cards.

Empty result: still draw the heading and the "See all" link if they are set. Draw no articles and no empty-state sentence.

"See all" is the optional link, drawn after the grid. Do not invent a destination. A folder list does not automatically link at the folder page.

### Query at render

One pure function, `shared/page-lists.ts`. Input is the block props, a catalog, the id of the page being drawn, and an `asOf` instant. Output is the cards, in order. No database import. `shared/` must not import `server/` or `app/`.

A catalog entry is: id, published path, page-type key, title, description, social image id, date, tags, hideFromLists, noindex. Built from the release manifest and the published version document.

Membership rule: an entry exists only when `manifest.pages` has that id and the version document loads. That is the live set (`server/services/publish.ts:548-556` drops deleted, unpublished and never-published pages on a rebuild). Do not read `pages.title` or `pages.path`. Both follow the draft (`server/services/pages.ts:287-289`). The `published-link-titles` fix makes `pagesById` titles come from the manifest version. This catalog still reads the version document itself, because the card also needs the description, the social image, the date and the tags.

Preview and share pass their own manifest, so the catalog follows it.

- The editor preview lays the open change's other page drafts over the live manifest (`server/services/draft-preview.ts:64-91`). Those drafts belong in that preview. They are one publish. The page being drawn is stored as version `ver_preview`. Skip that id. Do not load it.
- A share link pins draft versions into a copy of the live manifest (`server/services/preview-share.ts:104-114`) and renders with the publish renderer. The catalog may include those pins. It must not write a release.
- A draft that is on neither the live manifest nor the overlay nor the pins does not appear.

Build the catalog once per render pass, and only when the page being drawn contains a Page list (including inside a column). Attach it to the site render context so a release that re-renders several list pages does not build it again. A page with no Page list pays nothing.

Filter, in order:

1. Drop the page being drawn.
2. Folder: published path starts with `folder + '/'`. The folder page itself is excluded. `/` means every page except the home page. Descendants, not only direct children.
3. Page type: the published page type equals the key. An unknown key yields no cards. It does not fail the render.
4. Chosen pages: the given ids that are in the catalog, in that order. This is the only manual sort.
5. Hide from lists, for folder, type and the folder feed. Not for chosen pages.
6. Tag, exact, for folder and type.
7. Upcoming: keep dates on or after the site-zone day of `asOf`. Drop undated pages.
8. Pins: take the pin ids that survived the filter and whose until day is omitted or still on or after today. Pins go first, in pin order. Then the rest, with pins removed so a page appears once.
9. Sort the unpinned remainder. Newest: dated first, newest date first, then title, then path. Oldest: the reverse on the date. Undated pages sort after dated ones, by title. Title: title, then path.
10. Apply the limit to the whole list, pins included.

`asOf` is an instant plus the site zone name. The renderer passes `ctx.now()` and `settings.timezone` (or `UTC`). Tests pass both. The pure function does not call `new Date()` and does not read settings.

### Dependent re-render

On every page publish and every page unpublish, add every live page whose published document contains a `PageList` to `changedPageIds` (`server/services/publish.ts:113` and `:147`). Walk with `eachBlock`, so a list in a column counts. Do this even when the path and the title did not change.

Brand, site-part, plugin, settings and full rebuilds already re-render every live page. Do not add a second path there.

Cost. Finding the list pages loads each live version once. An identity-change publish already does that (`server/services/publish.ts:702-706`). The extra work is the renders: one SSR per list page, on top of the page that was published. Twenty list pages means twenty extra renders on every page publish. The release is still one hard-link copy plus overwritten files (`server/services/release.ts:54-78`).

Do not cap this by skipping list pages. A skipped page is a stale card. If a site is slow, the later fix is an index of page ids that contain the block, written at publish. Not version one.

Cache. Purge the published page and each re-rendered list page, the same tag shape as today (`page-${id}`). Each feed file has its own `feeds` tag as well as `shell`, so a page publish purges `feeds` without clearing the whole shell. The sitemap still uses the shell catch-all. A page publish already rewrites site files (`server/services/release.ts:80` and `:140-151`), so the feed is new on that release.

Scheduled publish, when it publishes or unpublishes through `createPublishHandler`, picks this up for free. The nightly job is only for a date passing with no publish.

### RSS

Write one `application/rss+xml` file per folder that has at least one published child.

- `/feed.xml` for the site root.
- `/news/feed.xml` for a folder page at `/news`.

Use the same folder query as the block, with two differences: hide-from-lists is off, and noindex is off. An on-site list keeps a noindex page. A feed does not, same as the sitemap (`server/services/render.ts:3192`). Descendants, the folder page excluded, sort newest, limit 20. The 20 is a named constant in `shared/budgets.ts`. Item title, link, description, and `pubDate` when the page has a date. No image enclosure in version one.

Write the files in `writeSiteFiles`, next to `sitemap.xml` (`server/services/release.ts:150`). The previous release is hard-linked, so a folder that no longer has children leaves a stale `feed.xml`. Delete feeds that this pass did not write.

When the page being rendered is itself a folder that has a feed, add `<link rel="alternate" type="application/rss+xml">` in the head. A folder page that also contains a Page list is re-rendered by the rule above, so the link appears. A folder page with no Page list gains the link the next time that page renders. The feed file itself is rewritten on every release.

Do not add a feed for a page type or a tag. That is the per-tag pages idea, which is later.

### GUI

Page tab (`app/components/editor/InspectorPanel.vue:132-141`), through the editor's existing op queue (`app/utils/page-editor.ts` `setSeo` at line 323). The page does not call `api()`.

- Date: a date input. Empty clears it.
- Tags: one text field, comma-separated. The op sends the parsed list.
- Hide from lists: a checkbox. Label: "Hide from lists".
- Social image: the media picker already used by section fields. Writes `set_seo` image, which the op already accepts.

The section tab stays schema-driven for ordinary blocks (`app/components/editor/SectionFields.vue`). Page list needs its own inspector, the way Columns does (`InspectorPanel.vue:100`). The generic form would show raw page ids.

- Source: three choices. Folder is a path select of existing pages. Page type is a select of the site's types. Chosen pages is a list the person adds, removes and reorders.
- Sort, limit, tag, upcoming, see-all, layout, columns: the same controls as the schema. Layout stays the radio group the other sections use (`docs/04-gui.md:155`).
- Pins: add a page, optional until date, reorder, remove.
- The canvas already posts the draft to the publish renderer (`app/components/editor/EditorCanvas.vue`). Once the preview catalog exists, the canvas shows the real cards. Do not build a second preview.

The Add panel lists the block because it is in the registry (`app/components/editor/LeftRail.vue:26-28`). No new palette.

Capabilities stay `page.edit` for these controls. A person who cannot edit the page does not get the inspector.

### MCP and agent docs

No new tool. Extending `set_page_details` is the page-field action. `add_component` and `edit_component` already add and edit any library block (`server/services/agent/gateway.ts:879`).

Put an `ai` guide on the block definition, the same shape as Cards (`shared/blocks/library.ts:379-393`). Use it when the person wants the latest posts, upcoming events, or a hand-picked set that must stay in step with the pages. Do not use it when the cards are not pages. Say that card text is not stored on the block. `list_components` and the agent catalogue pick the guide up from the registry (`server/services/agent/mcp-docs.ts` walks `CORE_BLOCKS`).

Regenerate with `npm run agent-docs`, then `npx tsx scripts/docs-site-gen.ts`. `docs/agent-gateway-tools.md` is generated. Do not edit it by hand.

### Nightly rebuild

Scheduled publish leaves these pieces and tells a listing rebuild to use them (`scheduled-publish.md`, "How the later listing rebuild reuses this"). Use them. Do not invent a second clock.

Reuse, by name:

- The site table `schedules`. Scheduled publish takes the next free migration number after `0019_people_stub.sql`. Do not assume that number is `0019`. `kind` is a string with no check, so a row `rebuild_listings` can exist without a new migration. `page_id` is required only for `publish_page` and `unpublish_page`. This row has no page. If the column was created `NOT NULL`, stop and report it. Do not invent a dummy page id, and do not take a later migration to relax it unless that report says the column cannot be null.
- A future `run_at` on a normal job (`server/services/jobs.ts:53-67`). The worker already claims due jobs for the process site and then every other active site (`drainOtherSites`).
- `fire_schedule` on the **light** lane. It must not sit on the publish lane for hours. Its handler is `server/services/schedules/fire.ts`. Add a branch for `kind = 'rebuild_listings'`. Leave `createPublishHandler` untouched. Their plan already says that file is over the function cap.
- `DeferJob` in `server/services/jobs.ts`, when a publish is in flight. Same 30 second delay they use when a page is `approved`. Do not burn attempts.
- `settings.timezone`, default `UTC`, to compute the next 03:00 in the site zone. Their plan names 03:00 as the local time a listing rebuild can now mean. Put the hour in `shared/budgets.ts` as `PAGE_LIST_REBUILD_HOUR`.
- After a successful refresh, write the next `run_at` yourself. Their plan says to do that the way `ensureBackupScheduled` (`server/services/backup.ts:539-548`) decides a backup is due: one pending row, and if none is queued, enqueue the next one. Do not add a cron expression. Do not fold this into the backup job. The backup is queued install-wide on the lowest-id active site (`backupHome` in `server/services/backup.ts`). It is not limited to site #1.

The render job is a second kind, `page_list_refresh`, on the **publish** lane (`JOB_KINDS` and `LANE_OF`). It writes a release, so it must not run beside another publish. The publish lane already runs one job at a time. The light-lane `fire_schedule` only enqueues it with `runAt` of now. A job that is days away never sits on the publish lane.

What `fire_schedule` does for `rebuild_listings`:

1. If the row is not `scheduled`, return.
2. If a `page_list_refresh` job for this site is already queued or running, return.
3. Otherwise enqueue `page_list_refresh` and mark the schedule `done`.
4. `demoMode()` still drains sandbox jobs. Do not special-case demo off. Their plan says sandboxes schedule. A sandbox with no Page list hits the skip below.

What `page_list_refresh` does:

1. If there is no live release, or no published document contains `PageList`, finish `{ skipped: true }` and do not write a release. Still queue the next night, so the skip is not permanent.
2. Otherwise write a release that copies the live manifest and does not change version pointers. `changedPageIds` is only the pages that contain a Page list. Reuse `ReleaseWriter.writeRelease` and `switchCurrent` (`server/services/release.ts:54-103`).
3. Do not call `rebuildPublishedSite` (`server/services/publish.ts:548`). That re-renders every page.
4. Purge those page tags and `shell`.
5. Render with `ctx.now()` in the site zone, so expired pins and past events drop because the query drops them. The job does not edit block props or page documents.
6. On success, and on final failure, insert the next `rebuild_listings` row at the next 03:00 site time and its `fire_schedule` job. One pending row. A second insert replaces nothing if one is already `scheduled`.

The first row: the worker tick, per site, inserts a `rebuild_listings` row when the site has a live release and no pending row of that kind. That query is one index lookup. It does not scan pages. It is the same shape as `ensureBackupScheduled`, and it is how a site gets its first night. A missed night fires late, because `claimNextJob` takes `run_at <= now`. Their plan says late is still run. Do not drop a window.

`buildHandlers` (`server/services/worker-handlers.ts:25-45`) registers `page_list_refresh` with the same release writer as `publish`. Their PR already registers `fire_schedule`.

## Files by layer

No new HTTP operation. The draft path is the existing one.

| Layer | Files | What changes |
| --- | --- | --- |
| Document and block | `shared/page.ts`, `shared/ops.ts`, `shared/page-lists.ts` (new), `shared/blocks/library.ts`, `shared/templates.ts`, `shared/budgets.ts` | Fields, `set_listing`, the pure query, the block, the allow-list update, the three caps (list limit 24, pins 12, RSS 20). |
| Render and release | `server/services/render.ts`, `server/services/release.ts`, `server/services/draft-preview.ts`, `server/services/preview-share.ts` | Catalog, card render, head link, feed files, delete stale feeds. Preview and share pass the manifest they already build. |
| Publish and jobs | `server/services/publish.ts`, `server/services/schedules/fire.ts` (one branch), `server/services/worker-handlers.ts`, `server/db/schema.ts` (`JOB_KINDS` only) | Dependent re-render. `page_list_refresh` on the publish lane. No new table. |
| Agent | `server/services/agent/schemas.ts`, `server/services/agent/gateway.ts` (`pageDetailOps`), `server/services/agent/operations.ts` (tool text only) | `set_page_details` accepts and returns the fields. Block guide comes from the registry. |
| Policy | None, if `page.edit` and `edit_page_details` stay the rights. | Do not add a check in the operation or the gateway. |
| Editor | `app/utils/page-editor.ts`, `app/components/editor/InspectorPanel.vue`, a Page list inspector component next to the Columns one | Page tab and block inspector. The canvas preview is unchanged. |
| Seed | `server/services/seed-data.ts` | `ALL` includes `PageList`. Story does not. |
| Repo | None. | No new table and no new column. |

Multisite: each site has its own database, its own manifest, its own `schedules` rows and its own jobs. The catalog never reads another site. `drainOtherSites` already runs due jobs per site. The first-row lookup runs in that site's context.

## Acceptance criteria

- A publisher can set a date, tags, hide-from-lists and a social image on the page tab. An agent can set the same fields with `set_page_details`. A draft does not change the live list until that page is published.
- A publisher can add a Page list, point it at a folder, a page type or chosen pages, and see the cards on the canvas. An agent can add the same block with `add_component` and change it with `edit_component`.
- Published HTML is static. The card title, description, image and date match the published page, not the draft row.
- A page with hide-from-lists does not appear in a folder or page-type list or in that folder's feed.
- Pinned pages come first. A pin whose until date is before today is absent. Upcoming lists omit past and undated pages.
- Chosen pages render in the stored order. Their title and image still come from the page.
- Publishing or unpublishing any page re-renders every live page that contains a Page list. A title change on a news post shows on the index without editing the index.
- A folder feed exists, lists the same pages as a folder source (newest, 20, noindex excluded), and a removed folder does not leave the file behind.
- The next 03:00 in the site zone, per site, re-renders list pages when any exist, and writes no release when none exist. It then queues the following night. A second pending `rebuild_listings` row is not inserted. A worker that was down still runs the missed night.
- Home, Standard and Campaign allow the block, including a type saved with the previous full library. Story does not. The all-blocks golden is unchanged. No new CSS file. The gzipped HTML of a 24-card list stays under `HTML_GZIP_MAX_BYTES`.
- A draft page that is not in the release, the open change or the share pins does not appear in a public list.

## Tests

Pure query, no database: folder descendants, the folder page excluded, page type, chosen order, tag, hide flag, pins and until, upcoming including the boundary day, limit, self excluded, missing ids skipped, overlay layout skipping a page with no image. `tests/page-lists.test.ts`.

Render: a fixture catalog produces the same card classes as Cards for `cards`, `plain`, `overlay` and `rows`. Default layout with a date emits the existing card-layout sheet. No catalog emits the heading only. Social image is the page's image, not the site default. `tests/page-list-render.test.ts`.

Publish: publishing a page whose title did not change still puts every Page list page in `changedPageIds`. Unpublish does too. A page with the block inside Columns is included. Brand publish stays a full re-render and does not double-count. Extend the publish handler tests that already spy on `writeRelease` (`tests/plugins-release-pin.test.ts` is the pattern).

Release files: `tests/release-write.test.ts` gains a feed, a stale feed deleted on the next release, and the alternate link on the folder page.

Preview: a draft of a news post is absent from the public catalog and present in a change overlay. `ver_preview` is not loaded. A share pin is present only in the share render.

Agent: `set_page_details` round-trips date, tags and hide-from-lists; a bad tag and a bad date are validation errors; a publisher token is allowed; the block props reject manual sort on a folder and a tag on chosen pages. Follow `tests/agent-tools.test.ts` and `tests/api/mcp-contract.test.ts`.

Jobs: one pending `rebuild_listings` row, the next `run_at` is 03:00 in the site zone, a second insert does not add a second row, `DeferJob` does not burn an attempt while a publish is in flight, and the render handler skips the release when no Page list exists and still queues the next night. One test freezes the clock, crosses the local midnight, and asserts the expired pin and the past event are gone. `UTC` is the zone when settings have none.

Budgets: `tests/theme-budget.test.ts` still passes with the sample on the showcase page. A 24-card page stays under `HTML_GZIP_MAX_BYTES` (`shared/budgets.ts:26`). `tests/columns-enable.test.ts` is the pattern for "core, not starter".

Editor: a component test that the page tab queues `set_listing` and `set_seo` for the image, and that the block inspector writes props the schema accepts. One Playwright case if a dev server is already needed: add the block, set a folder, see a card. Port 3111. Not required if the canvas is the existing preview component and the render test covers the HTML.

Do not add a Page list to a kit page. Site-quality CI publishes the kits as they are (`scripts/site-quality-serve.ts`, `docs/17-testing-and-budgets.md`). A kit change would move the Lighthouse set for no product reason.

## Docs and changelog

- `docs/03-block-model.md`: the block, the tier line, and that Home, Standard and Campaign gain it on read. Story does not.
- `docs/13-data-model.md`: `set_listing`, next to the `set_seo` row.
- `docs/04-gui.md:154`: the page tab really has the social image, plus date, tags and hide from lists.
- `docs-site/guide/editing.md`: a short section. A page list shows pages. Staff set the date, the tags and the social image on the page. The cards use the site's card styles. Feeds live at `/news/feed.xml`.
- A dated note on ADR 0047 that page lists are this block, not a new entity, and that the page document stays at schema version 1. Do not rewrite the ADR's history.
- Regenerated agent docs and the docs site.
- One changelog fragment per PR, `changes/unreleased/page-lists-<n>.md`, one bullet, plain sentences, what changed for the person using the site.

## Risks

**Publish time.** Every page publish re-renders every list page. A site with a handful of lists will not notice. A site with dozens of list pages will. The bound is "all of them", which is the decision. Do not silently drop some. The follow-up, if a real site is slow, is an id index, not a cap.

**Stale cards.** Correct at publish and after the 03:00 job. Between those, a pin or an event can be wrong for most of a day. A publish in that window refreshes lists immediately. A worker that was down runs the missed night when it starts, because the job is due. Chosen-page cards cannot drift in wording: the wording is read from the published page at render.

**Drafts in a list.** The catalog is the manifest, not the `pages` row. The row's title is the draft (`server/services/pages.ts:289`). The `published-link-titles` fix stops `pagesById` copying that draft title. A Page list still reads the published version document, not `pagesById`, so a description or a date cannot leak from a draft. The change-preview overlay and the share pins are deliberate: they are previews of a publish, and they must not be written to the release.

**Private and preview pages.** There is no private page type. noindex is "hide from search engines", and the sitemap already honours it. A share link is noindex HTML served by the builder (`server/services/preview-share.ts`), not a file in the release. The public list can include a page only after that page's publish job has put it on the manifest.

**Unpublished and deleted pages.** Unpublish removes the page from the manifest and, with this plan, re-renders list pages (`server/services/publish.ts:305-308` starts that job). A deleted page that is still on an old manifest disappears on the next rebuild (`server/services/publish.ts:551-554`). Until the unpublish job finishes, the old release is still what nginx serves. That is the same window as today.

**Empty and imageless cards.** A folder with nothing to show renders a heading only. Overlay drops pages that have no social image. Staff who never set the social image will see overlay lists shrink. The page tab control is what makes the image settable.

**Feeds and the hard-link copy.** Forgetting to delete stale `feed.xml` files leaves a feed for a folder that no longer exists. The release test has to cover a feed that must disappear.

**Clock.** This job is a `schedules` row and a `fire_schedule` wake-up, then a publish-lane render. Calling `ensureBackupScheduled` is wrong: that job is queued install-wide on the lowest-id active site, and it writes backups. A `NOT NULL` `page_id` on `schedules` blocks the site-wide row. That is a stop, not a dummy id.

## Size and pull requests

Overall L. Three stacked PRs. Do not put PR 2 on the demo without PR 3: lists would be right only on the page that was just published.

1. **Page fields.** `set_listing`, the page tab (date, tags, hide, social image), `set_page_details`, agent docs, changelog. No block. Size M.
2. **The block.** Registry, query, render, inspector, page-type allow list, canvas shows live cards, tests, docs. Publish does not yet re-render other list pages. Size L.
3. **Freshness.** Dependent re-render, RSS, the `rebuild_listings` row and `page_list_refresh`, release tests, changelog. Depends on scheduled-publish PR 1 (the `schedules` table, `settings.timezone`, `DeferJob`, `fire_schedule`). Size M. Done in this change. `schedules.page_id` is nullable, so the nightly row has no page. The release manifest stores the page type at publish, so a draft change of page type does not move the page in a type list until that page is published. The page picker walks the list API past the 100-page cap. If a refresh is already queued, the schedule is marked done so the next night is not stuck behind it.

Each PR copies or updates `docs/plans/2026-12-page-lists.md` and ticks the part it finished.

## Decided

1. **Hide-from-lists does not apply to chosen pages.** It applies to a folder source, a page-type source and the folder feed. A page the person explicitly picked still shows. "Hide this from the news" does not make a hand-built list drop a card.

2. **A folder includes nested pages, and not the folder page.** Every published page under that path. Staff say "the posts in News" and will later put one at `/news/2026/open-day`. Direct children only would drop it with no error. Direct-only can be a later option if someone asks.

3. **noindex stays on in-site lists and is kept out of RSS.** It stays out of the sitemap. A feed is another public index, so noindex pages are left out of RSS. An on-site list is the site. A thank-you page that should not appear in News uses hide-from-lists, not noindex.

The calendar day is decided too. Scheduled publish adds a site time zone, default UTC, so pins, upcoming, and the 03:00 job use that zone. A site that never sets a zone stays on UTC, which matches stored timestamps today.
