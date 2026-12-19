# Plan: Site search

**Status:** approved and implemented. The review decisions are in Decided, at the end.
**Date:** 19 Dec 2026.
**Repo:** `/www/skewstone` on `main`.
**Slug:** `site-search`. Dev server, if one is needed: port **3423**, never 3000.
**Decision already made here:** build our own index at publish time and search it in the browser. Do not add the `pagefind` package.

Copy this file into the PR as `docs/plans/2026-12-site-search.md`.

## The problem

Visitor search is specified and not built.

- The roadmap row calls it a static index, for example Pagefind, placed as a Search block and a setting: `docs/10-essentials.md` (Quality table, "Site search").
- Published sites are static. No server runs for a visitor. `docs/00-vision.md` ("Not in core": "No server-side rendering per request. Published sites are static."). ADR 0003 names search as something that has to be an embed or a small client-side island, not server code on the public site (`docs/decisions/0003-static-output.md` consequences).
- Publish already promises the file. A new release is a hard-link copy, then changed pages, then sitemap, redirects, and "the search index (if enabled)" (`docs/08-hosting.md` Publishing step 3; `docs/decisions/0004-incremental-publish.md` Release assembly). `writeSiteFiles` rewrites sitemap, robots, CSP, and cache tags on every publish and does not write an index (`server/services/release.ts` `writeSiteFiles`, around the `sitemap.xml` write).

What exists today is easy to confuse with this feature, and must stay as it is:

- Builder search (pages, media, sections; Ctrl or Cmd K) is the builder UI (`docs/04-gui.md`).
- `search_content` searches draft text for an agent (`docs/agent-gateway-tools.md`). It is not the public site.
- `seo.noindex` and `settings.seo.allowIndexing` talk to search engines. They set a robots meta and omit the page from `sitemap.xml` (`server/services/render.ts` `sitemapXml`; the meta is next to the title in `renderPageHtml`). There is no "hide from the visitor's search box".
- The header has logo, menu, utility link, call to action, and an over-hero flag. It has no search field (`shared/site-parts.ts` `headerDocSchema`).

A visitor on a published site cannot search it.

## How a release is built today

One site, one tree. Multisite is the only mode: each site publishes under its own `sites/<id>/releases/<releaseId>/`, and nginx follows that site's `current` symlink (`docs/08-hosting.md` Several sites; `server/services/release.ts` `switchCurrent`). Rollback is switching `current` back. The index has to live inside the release so rollback restores the index that matched those pages. The install backup does not contain `releases/` (`docs/plans/2026-12-multisite-default.md` describes that). Do not put the index in the database or in a shared folder outside the release.

`createPublishHandler` renders the changed pages, calls `writeRelease`, then `switchCurrent` (`server/services/publish.ts`, the `writer.writeRelease` / `switchCurrent` pair). A throw before the symlink moves leaves the previous release live. An index that is over its cap must throw there, the same way an over-size `<style>` block throws `CssRejected` during render (`server/services/render.ts`, the `STYLE_MAX_BYTES` check).

`writeSiteFiles` already loads every manifest page document to build the sitemap. The index is built from those documents in that function, on every publish, including a settings rebuild and `rebuild_site`. It is not a second job.

Drafts are not in the manifest. A page that is "published with changes" contributes its published version, not the draft head (`docs/13-data-model.md` workflow states). Preview is a different path: `draft-preview.ts` sets `site.preview` and `previewHtml` forces `connect-src 'none'` (`server/services/draft-preview.ts` `previewCsp`). A preview must not fetch the index.

HTML is `lang="en"` with that string written in the template (`server/services/render.ts`, the `<html lang="en">` line). `pages.locale` exists and defaults to `en` (`server/db/schema.ts`). Nothing in the renderer reads it yet.

## Pagefind or our own index

**Our own index.** A JSON file written at publish, and a small script that runs only on a page that has a Search section.

Pagefind (npm `pagefind`) is a Rust binary with a Node API. The image could run it: `deploy/Dockerfile` is `node:24-bookworm-slim` (glibc), and the published-site quality job is Ubuntu, so the linux binary would load. That is not why it is rejected.

- Its browser half is WebAssembly. A strict CSP has to allow `wasm-unsafe-eval`. `buildCsp` emits `script-src 'self'` plus the origins that page actually uses, and `connect-src 'self'` (`server/services/render.ts` `buildCsp`). We would be adding a directive no other island needs. `header.js`, `hero.js`, and `thermometer.js` are plain scripts.
- Pagefind reads the HTML files. The header, footer, and menu are on every page (`renderShell`). Their words would rank on every result unless we marked the chrome `data-pagefind-ignore`. The page document already knows what a visitor reads: `TEXT_KEYS` and `textLeaves` in `shared/agent/content.ts`. Index that. Chrome stays out because it is not in the page body.
- The sites this product is for are small. A few hundred pages of plain text fit in one JSON file under a hard cap. Pagefind's fragmented index and ranking pay off for much larger sites. If a site hits the cap, that is the moment to reconsider Pagefind, not before.
- `JS_STATIC_MAX_BYTES` is 0 (`shared/budgets.ts`). A script on every page breaks the published-site budgets. Pagefind's UI on every page would do that. Our script is on the results page only. The header control is a normal form and needs no script.
- No new native dependency, no architecture matrix, no change to `deploy/Dockerfile`.

The index is not an inverted index. The browser lowercases, splits on letters and numbers (the same idea as `wordList` in `shared/agent/content.ts`), and scores a few hundred records. Title matches weigh more than description, description more than body. A match is the typed word inside the page text, so "dog" finds "dogs". It does not understand spelling mistakes or synonyms.

## Scope

- A site setting, off by default, that makes publish write the index.
- A Search section. It is the only results UI.
- An optional search form in the header, drawn only when the setting is on, the header asks for it, and some published page contains a Search section. The form is a GET to that page.
- Per-page "hide from site search", plus the exclusions below.
- Cache tag and purge so a page publish refreshes the index without purging every HTML page.
- The same actions in the builder and over MCP.
- Budgets, tests, and the docs the feature touches.

Off by default keeps every current release byte-identical. Shipped kits keep `allowIndexing: false` and gain no Search section, so the published-site quality job does not change its URL list.

## Out of scope

- Pagefind, or any other search service, and any third-party script or key on the published page.
- A server endpoint the visitor calls. nginx keeps serving files.
- Indexing drafts, preview HTML, or share links.
- Stemming, synonyms, fuzzy match, filters, and faceted search.
- A language switcher or translated pages. Store `locale` on each record (from `pages.locale`, which is `en` today) and do not filter on it. The HTML `lang` stays `en`.
- Indexing Custom HTML bodies. The `html` string can hold scripts and widget markup (`shared/blocks/library.ts` `CustomHtml`). `textLeaves` does not treat `html` as reader text. Leave it that way. A page that is only a widget will not be found by the widget's words.
- Indexing the header, footer, menus, or banner as their own hits. They repeat on every page.
- A new "rebuild the index" button or tool. Publish and the existing Rebuild the live site already rewrite it.
- Adding a Search section to Haven, Riverside, Ledger, Atelier, or any other kit.
- Migrating `update_settings` onto `defineOperation`. Add the field to the schema that operation already parses.
- Builder search and `search_content`.

## Design

### Setting

Add `search: { enabled: boolean }` to `siteSettingsSchema` and `settingsPatchObject` in `shared/settings.ts`. Default `false`. Old rows have no key; parse fills `false`.

`renderProjection` in `server/services/settings.ts` includes the flag only when it is true, same comment and shape as `glass`. Saving a change that flips it queues the existing settings rebuild (`queueSettingsRebuild`). Sites that never turn it on do not change projection and do not rebuild because of this field.

`updateSettings` still checks `settings.manage` itself. This plan does not move that check. Demo mode should refuse the flag the same way it refuses `seo.allowIndexing` (`server/services/settings.ts`, the demo branch).

The toggle sits on **Settings › SEO and redirects** (`app/pages/settings/seo.vue`, `app/composables/useSeoSettings.ts`), next to "Allow search engines to index this site". The essentials table says Settings › General. That screen is the site name. Indexing already lives on the SEO screen. Update the essentials row; do not add a second toggle on General.

Help text, in substance: the index is rewritten whenever you publish. It lists published pages only. Add a Search section and publish it for visitors to use it. Rebuild the live site rewrites the index without publishing drafts.

`search.enabled` is independent of `seo.allowIndexing`. A site can hide itself from Google and still let visitors search, or the reverse.

### Index build

New pure module `shared/search-index.ts`:

- `buildSearchIndex(pages) -> { v: 1, pages: [...] }`
- `tokenize`, `searchSnippet`, `searchScore`, and `rankSearch`

Publish calls `buildSearchIndex`. There is one ranker. `tokenize`, `searchSnippet`, `searchScore`, and `rankSearch` are self-contained: no imports and no outer variables. `server/theme/search-js.ts` builds the `search.js` string by embedding `Function#toString` of those four, then a small boot. The browser and the server run that source. A `node:vm` test still runs the embedded script against the same fixture and checks it matches `rankSearch`. `search-js.ts` strips an esbuild `__name(...)` wrapper if one appears. Nested functions are not used, because esbuild injects `__name` only inside them.

Each record:

```json
{ "path": "/about/", "locale": "en", "title": "About", "description": "Who we are.", "text": "..." }
```

`v` is `1`. The script ignores a file whose `v` it does not know and shows the same empty state as a failed fetch.

Text for one page, in order:

1. The page title, then `seo.title` if it is different, then `seo.description`.
2. `textLeaves` on the blocks, skipping any block whose type is `Search`. That drops the section's own placeholder, which would otherwise match the word "search".
3. Alt text of images that are in the media catalog and are not decorative. Skip a missing catalog row. Alt is not a `TEXT_KEYS` entry; this walk is extra and only in the indexer.

Join with newlines. Cap the body (`text`, not title or description) at `SEARCH_PAGE_TEXT_MAX_BYTES` (UTF-8), cutting on a character boundary. Title and description are already capped by the page schema (120 / 70 / 160).

Excluded from the file:

- The setting is off: do not write a file. If a previous release hard-linked one in, unlink it, same as `analytics.js` in `writeSiteFiles`.
- Not in the manifest (draft, binned, unpublished, never published).
- `pages.isSystem` (the 404 page must not be a result). The indexer needs that flag. `loadSiteRenderContext` does not load it today; read it in `writeSiteFiles` from the pages table.
- `seo.noindex`. Decided: exclude them, as well as `hideFromSearch`.
- `seo.hideFromSearch` (new, default false).
- A page whose path is only a redirect is not a page. Do not invent rows for `redirects`.

Included: a page that is published and not in that list, even when `allowIndexing` is false. The visitor index is not the sitemap. `sitemapXml` stays as it is.

If the JSON's UTF-8 size exceeds `SEARCH_INDEX_MAX_BYTES`, throw with a message that names the cap and the page count. Do not drop pages quietly and do not publish a partial file. The previous release stays current.

If every page is excluded, write `{ "v": 1, "pages": [] }`. The script then says nothing matched.

Path in the record is the public path already stored on the manifest (`/about`, `/`). The script links to it. Do not store origin, HTML, or media ids.

### Where the files live

Inside the release directory, next to `sitemap.xml`:

| File | When |
| --- | --- |
| `search/index.json` | `search.enabled` |
| `search.js` | at least one rendered page emits `src="/search.js"` |

`htmlPathFor('/search')` is `search/index.html` (`server/services/render.ts`). `search/index.json` is a sibling file, not that page. A real page at `/search` is how visitors should land. Do not generate a second HTML page the CMS does not know about.

`search.js` is a hand-written string exported beside `HEADER_JS` (new `server/theme/search-js.ts`, re-exported from the theme module `render.ts` already imports). It is not hashed. It is not a module. It uses `defer`. It does not read `innerHTML` from the index. Titles, snippets, and the query are `textContent`. A hit's snippet is a slice of `text` around the first match, capped to a short length in the script.

nginx already gzips `application/javascript` and `application/json` (`deploy/public-site.default.conf` `gzip_types`; the generated site config in `server/services/multisite/public-site-conf.ts` matches). No nginx type change. Do not add `application/wasm`.

### Cache and purge

`cache-tags.map` ends with a regex that tags everything else `shell` (`server/services/release.ts`, the `~^/` line). Exact keys win over that regex. Add exact keys for `/search/index.json` and `/search.js` whose value is `cacheTags(siteId, ['search', 'shell'])`.

A page publish purges `page-<id>` only (`server/services/publish.ts`, the branch that sets `purgeTags` to that list). The index would stay stale at Cloudflare until something purged `shell`. When `search.enabled` is true, append `search` to the purge list on every publish that writes a release (page, unpublish, settings rebuild, `rebuild_site`, site part, brand). Shell purges still refresh the index because the exact key also carries `shell`. Do not widen a normal page publish to `shell`.

HTML cache headers stay as they are (`s-maxage=86400` on 200s). The index is small and tagged.

### Search section

A core block `Search` in `shared/blocks/library.ts`, category that fits the palette (Calls to action is wrong; use Text). `tier: 'core'`. Version 1. Props, all short strings plus the usual `background`:

- `heading` (optional, default drawn as "Search" when empty)
- `intro` (optional)
- `placeholder` (optional, default "Search this site")
- `buttonLabel` (optional, default "Search")

`ai` guide: use when the person wants a page where visitors search the site. Do not use it as a decoration on every page. One is enough. Words come from the person; the defaults are fine when they do not specify.

Rendered markup, in the page body:

- A `<form method="get">` whose action is the page's own path. The input `name` is `q`, `type="search"`, with a real `<label>` (the heading can be the label if it is the only one). The button is a `<button type="submit">` with the button label, not an icon alone.
- A results region, empty in the HTML, with an `aria-live="polite"` status and a list that the script fills.
- `<noscript>` text: search runs in the browser; turn on JavaScript to see results.
- `<script src="/search.js" defer>` only when `search.enabled` and not `site.preview`.

Without JavaScript the form still reloads the page with `?q=`. The noscript is the fallback. There is no server results page. Do not pretend otherwise.

The script, on load, reads `q` from the query string. Empty or whitespace: do not fetch, and do not list every page. A submit with an empty box sets the live region to a short "Type a word to search." A non-empty query fetches `/search/index.json` once, then `rankSearch` in memory. Later queries on that page reuse the object. Show at most 20 hits. Each hit is a link whose text is the title, then a snippet. Status text is "3 results" or "No results for …". Move focus to the results heading after a search started by the button or by a `q` already in the URL. Do not search on each keystroke.

`withTypeCss` adds `data-sb-type="Search"` only when the site has component CSS or a glass tint for that type (`server/services/render.ts` `withTypeCss`). Leave that rule alone so other pages stay byte-identical.

**How a designer styles it.** No new brand token and no new layout enum.

- Colour, type, and radius come from the theme variables the other sections already use. Use the existing wrap, heading, and button classes. `brand.shape` and the theme sheet then apply without a Search-specific token (`docs/11-theming.md`).
- Sections screen: component CSS for the type `Search`, scoped to `[data-sb-type="Search"]`, capped by `COMPONENT_CSS_MAX_BYTES`. Same mechanism as Quote.
- One section's own CSS, `set_block_css`, capped by `SECTION_CSS_MAX_BYTES`.
- Site CSS, `brand.edit`, as today.

The block's own sheet, if it needs a few rules the shell does not have, is an optional sheet included only on pages that contain the block. Measure it, give it `SEARCH_CSS_MAX_BYTES` via `sheetHeadroom`, and keep it inside `BLOCK_CSS_MAX_BYTES` the way `FAQ_COLUMNS_CSS` is. A page without the block does not gain those bytes.

`sitebuilder://guide/design` lists layouts from schemas. Search has no layout enum. If the guide still gains a line, shorten elsewhere. Do not raise `DESIGN_GUIDE_MAX_CHARS`.

Preview and share links: `site.preview` omits the script. `previewCsp` sets `connect-src 'none'`, so a fetch would fail anyway (`server/services/draft-preview.ts`). The form and the label still render, so the designer sees the box in the site's type and colours. The inspector says that results follow published pages and appear after publish. Extend the script-strip in `previewHtml` so a stray `/search.js` cannot remain (same idea as plugin scripts). Do not point the preview at the public index. Draft text must not be in a file a share link can fetch.

### Header form

`headerDocSchema` gains `search: z.boolean().default(false)`. Stored headers without the key stay valid. Default false, so current HTML does not change.

Draw the form only when all three are true: `settings.search.enabled`, `header.search`, and at least one published page contains a Search block. Otherwise omit it, even if the header flag is on.

The form is `method="get"` and its action is the target page. Target choice: the published page at path `/search` if it contains the block; otherwise the first remaining target by path. One form in the bar and one in the phone panel, with the same CSS trick as the utility link (one hidden at each breakpoint, `server/services/render.ts` `utilityLink` and the comment about two copies). Place it after the nav and before the call to action, including the hamburger bar and the drawer. The over-hero reserve bar (`reserveBar`) gets an inert copy so the see-through header does not jump. That copy is `aria-hidden` and `tabindex="-1"`, like the reserve nav.

The header control does not load `search.js` and does not render results. It is a labelled input and a submit button. Accessible name "Search" even when the visual label is tight. Reuse header colours (`currentColor`) and the theme radius. New rules, if required, are an optional shell sheet included only when the form is drawn. Fold them into the shell measurement. Move `SHELL_CSS_BYTES` only if the sheet no longer fits `SHELL_CSS_MAX_BYTES`. Pages that do not draw the form stay byte-identical, including the over-hero class logic.

Any header document change is already a design write (`sitePartWriteNeedsDesign` returns true for every header diff; `server/services/policy/site-part-write.ts`). Turning the box on needs `sitePart.edit` (designer). A publisher cannot do it. That matches the header button and the over-hero flag.

`set_header` (`server/services/agent/schemas.ts` `setHeaderInput`) gains optional `search: boolean`. Leaving it out keeps the current value. The refine that requires at least one field must count it. The tool description gains one sentence. `get_site_part` for the header already returns the document, so the new field shows up once the schema parses it.

If the header flag is on and no published Search section exists, publish still succeeds. The form is omitted. A warning the publish checks can show is enough: "The header has a search box, but no published page has a Search section, so the box was left out." Same for the setting on and no Search section: "Site search is on, but no published page has a Search section." Neither warning blocks publish.

### CSP

No change to the policy grammar. The results page loads `/search.js` from `'self'` and fetches `/search/index.json` from `'self'`. Both are already in `buildCsp`. Do not add `wasm-unsafe-eval`, `unsafe-eval`, or `unsafe-inline` to `script-src`. Do not add a hash. The script is a file.

The meta CSP and `csp.map` stay per page, built from the rendered HTML as they are now (`writeSiteFiles` reads the meta tag). The JSON file is not an HTML page and does not need its own map entry. The default `default-src 'self'` for unknown URIs stays.

### Page exclusion control

`seoSchema` in `shared/page.ts` gains `hideFromSearch: z.boolean().default(false)`. Old documents parse. `set_seo` in `shared/ops.ts` already copies a field list; add this field. `PAGE_DETAIL_KEYS` and `pageDetailsChange` in `server/services/agent/schemas.ts` gain it. MCP name `hide_from_search`, description: leave this page out of the visitor search box. It does not change whether search engines may list the page.

GUI: the Page tab in `app/components/editor/InspectorPanel.vue`, beside the noindex checkbox. Label: "Hide from site search". The noindex checkbox keeps its current meaning (search engines).

Right: whoever can `set_page_details` today (page edit). Not `settings.manage`.

### GUI and MCP surface

| Action | Who | GUI | MCP / API |
| --- | --- | --- | --- |
| Turn site search on or off | admin (`settings.manage`) | Settings › SEO and redirects | `update_settings` with `search: { enabled: true }`. Snake case through the existing `mcpSnakeSchema`. Mention `search` in the patch description string in `admin-operations.ts`. |
| Hide one page from the box | whoever can edit the page | Page inspector, SEO | `set_page_details` / `hide_from_search` |
| Put the box in the header | designer (`sitePart.edit`) | Header editor (`app/components/site-parts/HeaderEditor.vue`) | `set_header` with `search` |
| Place the results UI | whoever can edit the page | Add section, type Search | `add_component` with the new type, once `list_components` / the block guide include it |
| Rebuild the index | whoever can already rebuild or publish | Publish, or Settings › Publishing › Rebuild the live site | `publish_change` or `rebuild_site` |

`get_site` should report `search.enabled` so an agent can see the switch without guessing. One boolean on the existing site payload.

No new operation file, no new right, no new handler. `edit_site_part` already saves the whole header draft; the new field rides along. Do not add a GUI-only path.

`npm run agent-docs` after the tool text changes, then the docs-site generator, per `_common.md`.

### Multilingual later

Records carry `locale`. The script does not filter. When translated pages exist, the filter is `locale` against `document.documentElement.lang`, and the tokenizer can grow per locale. The file version bumps if the record shape changes. Do not build that now. `html lang` stays the hard-coded `en`.

## Files by layer

No new operation. The layers below are the ones this feature touches. Match `edit_site_part` where a file is new; do not invent a parallel save path.

| Layer | File | Change |
| --- | --- | --- |
| Shared | `shared/settings.ts` | `search.enabled`, patch schema |
| Shared | `shared/page.ts` | `seo.hideFromSearch` |
| Shared | `shared/ops.ts` | `set_seo` copies the new field |
| Shared | `shared/site-parts.ts` | `header.search` |
| Shared | `shared/blocks/library.ts` | `Search` block |
| Shared | `shared/search-index.ts` | build and rank. Imports nothing from `server/` or `app/` |
| Shared | `shared/budgets.ts` | the four caps below |
| Shared | `shared/ai/block-guide.ts` | only if the guide is not generated from the block `ai` field. Follow whatever `list_components` already reads |
| Domain | `server/services/release.ts` | `writeSiteFiles`: build or delete the index, write or delete `search.js`, cache-tag keys |
| Domain | `server/services/render.ts` | Search section, header form, `needsSearchJs`, omit script in preview |
| Domain | `server/services/publish.ts` | append purge tag `search` when the setting is on |
| Domain | `server/services/settings.ts` | projection bit; demo refusal |
| Domain | `server/services/draft-preview.ts` | strip `/search.js` if it is still in the HTML |
| Theme | `server/theme/search-js.ts` | the browser script as a string |
| Theme | optional CSS next to the other sheets the renderer already inlines | Search sheet and header-form sheet |
| Agent schema (legacy registry, not a new op) | `server/services/agent/schemas.ts` | `hide_from_search`, `set_header` `search` |
| Agent schema | `server/services/agent/admin-operations.ts` | patch description mentions `search` |
| Agent schema | `server/services/agent/operations.ts` | `set_header` / `set_page_details` doc sentences |
| Agent schema | `get_site` payload (wherever that object is built) | `search.enabled` |
| Policy | none | existing rights |
| Repo | none | read `pages.isSystem` and `pages.locale` through whatever `writeSiteFiles` already uses to touch the database. Do not add a repo for a one-off select if the surrounding function already queries. Do not add a new drizzle import in a layer that does not have one |
| Transport | none | `update_settings` and `set_page_details` handlers stay as they are |
| Composable | `app/composables/useSeoSettings.ts` | load and save `search.enabled` |
| Composable | the page-editor composable that already applies `setSeo` | pass `hideFromSearch` |
| Component | `app/pages/settings/seo.vue` | the toggle. It must keep going through the composable |
| Component | `app/components/editor/InspectorPanel.vue` | the checkbox |
| Component | `app/components/site-parts/HeaderEditor.vue` | the header checkbox. Save stays on `useSitePartEditor` |

## Budgets

Constants in `shared/budgets.ts`. Docs name them and do not copy the number (`docs/17-testing-and-budgets.md`, `tests/budget-table.test.ts`).

| Constant | Proposed value | Why |
| --- | --- | --- |
| `SEARCH_INDEX_MAX_BYTES` | `512 * 1024` | Raw UTF-8 of `search/index.json`. A few hundred short pages fit. Over the cap, publish fails. |
| `SEARCH_PAGE_TEXT_MAX_BYTES` | `4 * 1024` | Body text of one record, not the title or description. |
| `SEARCH_JS_GZIP_MAX_BYTES` | `8 * 1024` | Gzip of `search.js`. Must stay under `JS_INTERACTIVE_GZIP_MAX_BYTES` (20 KiB), with room for another island on the same page. |
| `SEARCH_CSS_MAX_BYTES` | `sheetHeadroom` of the measured sheet | Inside `BLOCK_CSS_MAX_BYTES`. Not added again on top of `STYLE_MAX_BYTES`. |

Do not raise `JS_STATIC_MAX_BYTES`. A page without a Search section must still ship no `search.js`. Do not raise `LIGHTHOUSE_PERFORMANCE_MIN`, `HTML_GZIP_MAX_BYTES`, or `CSS_GZIP_MAX_BYTES`.

The published-site quality job is `.github/workflows/ci.yml` job `site-quality`, display name "published site quality". It runs `scripts/site-quality-serve.ts`, then Lighthouse (`LIGHTHOUSE_PERFORMANCE_MIN`), then axe. Kits do not gain this feature, so that job's pages stay as they are. Assert the new caps in unit tests, not by adding a URL to `lighthouserc.cjs`.

## Acceptance criteria

- With `search.enabled` false, a publish writes neither `search/index.json` nor `search.js`. HTML for a fixture page matches the pre-change render (no search form, no extra script, no extra style bytes).
- With the setting on, the release contains `search/index.json` of version 1. A draft-only page is absent. A published page with a later draft is present as the published text. An unpublished page is absent. A system page is absent. A `hideFromSearch` page is absent. A `noindex` page is absent.
- Custom HTML body text is absent. Header, footer, and menu labels are absent. The Search section's placeholder is absent. A non-decorative alt string is present.
- Over `SEARCH_INDEX_MAX_BYTES`, the publish job fails, `current` does not move, and the error names the cap.
- The Search section's HTML has a label, a submit button, a live region, and a noscript. It references `/search.js` only when the setting is on and the render is not a preview.
- The script's gzip size is within `SEARCH_JS_GZIP_MAX_BYTES`. A page without the section has no `search.js` tag.
- Preview HTML does not contain `src="/search.js"` and its CSP still has `connect-src 'none'`.
- The header form is absent unless the setting, the header flag, and a published Search section all exist. It is a GET form to that page and does not load the script.
- `csp.map` for the results page does not contain `wasm-unsafe-eval`.
- A page publish with search on purges the `search` tag. The index's cache-tag map entry includes `search` and `shell`.
- Rollback to the previous release (symlink) serves that release's index, including the absence of the file.
- Settings, inspector, and header editor expose the three controls. `update_settings`, `set_page_details`, and `set_header` accept the same fields. A publisher token cannot change the header flag. A designer or publisher token cannot flip `search.enabled` (`settings.manage` is admin).
- `rankSearch` and the browser script agree on a fixed fixture.
- Kits and the quality-job manifest are unchanged.

## Tests

Targeted, then the usual hook (`npx vitest run` on the files touched; the pre-push hook runs the full suite).

- `tests/search-index.test.ts` (new): exclusions, alt, Custom HTML skipped, Search block skipped, per-page cap, file cap throws, empty index, locale copied, rank order (title above body).
- `tests/search-js.test.ts` (new): run the script string in `node:vm` against a fake `document` and `fetch`, same fixture as `rankSearch`. Assert `textContent` is used for the title (a title containing `<b>` stays text). Assert an empty query does not fetch.
- `tests/search-render.test.ts` (new, so the existing render and release suites stay untouched): section markup, script present and absent, preview omits the script, header form rules, CSP has no `wasm-unsafe-eval`, the index written and removed, cache-tag lines, purge tag, designer and publisher cannot flip the setting, the demo refuses.
- Settings test: default off; projection unchanged when the key is absent; turning it on queues a settings rebuild; demo refuses.
- Schema tests for `set_page_details` and `set_header` if those live in `tests/ops.test.ts` or the MCP contract. Add the field to the contract fixture rather than a new suite.
- Axe: the section sample goes through the same per-section axe path the other blocks use. Fix violations. Do not add the page to `tests/a11y/published.spec.ts` or the quality manifest.
- `tests/budget-table.test.ts` will require the new constants to be named in `docs/17-testing-and-budgets.md`.
- `tests/theme-budget.test.ts`: the new sheet cap, and the shell measurement if the header sheet lands in the shell.

No new Lighthouse URL.

## Docs and changelog

- `docs/plans/2026-12-site-search.md`: this plan, first commit.
- `docs/10-essentials.md`: the Site search row. Where: Search section, Settings › SEO and redirects, header. Priority can stay "nice".
- `docs/08-hosting.md`: the publish step already names the index. Add the file names, the `search` cache tag, and that the script is not hashed (same paragraph as `/header.js`).
- `docs/03-block-model.md`: one short mention that Search is a core section and that its results script is a same-origin file. Do not paste a second page-document essay.
- `docs/11-theming.md`: one sentence that Search is styled like other sections (tokens, component CSS, section CSS) and has no layout enum.
- `docs/17-testing-and-budgets.md`: name the four constants in the caps table. No numbers.
- `docs/04-gui.md`: one line on the SEO screen and one on the page inspector, if those sections list the checkboxes.
- `docs/14-api.md` or `docs/agent-gateway.md` only if they list `set_page_details` fields by hand. Prefer the generated `docs/agent-gateway-tools.md` from `npm run agent-docs`.
- `docs-site/guide/` if a public page describes SEO or publishing. Run `npx tsx scripts/docs-site-gen.ts` when agent docs change.
- Changelog fragment `changes/unreleased/site-search.md`, one bullet: what a person can do (turn on site search, add a Search section, optionally show a box in the header). Plain sentences.
- Do not add an ADR. ADR 0003 and 0004 already say the index is a client-side file written at publish. This plan is the decision record for "our own JSON, not Pagefind".

## Risks

- **Two copies of the ranker.** The shared function and `search.js` can diverge. The vm test is the mitigation. If it becomes a burden, the follow-up is to generate the string from the shared module. Not in this PR.
- **Header CSS and the shell cap.** Four header layouts plus the over-hero reserve can cost more than a few rules. If `SHELL_CSS_MAX_BYTES` cannot hold it without a large jump, ship the Search section first and leave `header.search` for a second PR. Do not raise the visitor CSS budget to make the form fit.
- **Stale Cloudflare index.** Forgetting the `search` purge tag means visitors see old hits for up to `s-maxage`. The publish test has to assert the tag, not only the file.
- **Hard-link leftovers.** `hardLinkCopy` keeps the previous index when a later release turns search off. Unlink must be explicit, including `search.js`.
- **Size cliff.** At the cap, publish fails closed. A large site cannot turn search on until someone excludes pages or the cap is raised. That is preferable to a silent partial index.
- **Substring match.** "dog" finds "dogs", because the ranker looks for the typed word inside the page text. "dogs" does not find a page that only says "dog". Spelling mistakes and synonyms do not match. The SEO screen help text says so.
- **Custom HTML pages are invisible to search.** Deliberate. The help text on the section can say structured sections are what search reads.
- **`search.js` is not content-hashed.** A bugfix in the script needs a publish or rebuild to reach `current`, then the `search` or `shell` purge. Same trade-off as `header.js`.
- **Ranking quality.** Title-weighted term overlap will surface odd hits. Acceptable for v1. Do not add a second ranking library.

## Size

**M.** One PR. The behaviour is a single switch: off means byte-identical output, on means the index, the section, and the header form. Splitting the index into its own PR leaves a file nothing can query.

The header form is the piece most likely to grow. If the shell measurement blows the cap, drop the header flag from this PR and follow with a small second PR. The section, the setting, exclusion, the index, and MCP still ship together.

## PR split

Not split by default.

If the header sheet does not fit:

1. **site-search.** Setting, index, purge, Search section, exclusion, GUI, MCP, docs. No header field.
2. **site-search-header.** `header.search`, `set_header`, header editor, shell CSS, the warning when the box has nowhere to go.

Do not split by layer (schema in one PR, renderer in another).

The header form shipped in this PR. `SEARCH_CHROME_CSS` fits the existing shell headroom, so `SHELL_CSS_BYTES` stayed put and the split was not needed.

## Decided

### 1. A `noindex` page stays out of the visitor index

Leave it out, in addition to `hideFromSearch`.

The pages people mark `noindex` are thank-you pages, utility pages, and pages they do not want offered as a destination. Putting those in the on-site box undoes that. `hideFromSearch` covers the other direction: a page Google may list, but the on-site box should not. The case this refuses is "hidden from Google, still findable on the site" (a staff list, for example). That can be a later override. It does not need a third state in v1.

### 2. Turning search on does not create a Search page

Write the index and show the warnings. The person adds a Search section to a page they name, then publishes it. They turn the header box on if they want it.

An automatic page would publish a title and a heading the person did not write, and it would appear in the page list with no menu decision. The header layouts are already full; dropping a form in on the same switch would change every live page as a side effect of an SEO toggle. The setting's help text tells them the two steps. An agent can do both with `add_component` and `set_header` when the person asks.

### 3. One ranker

`rankSearch` and the tokenizer it uses live once, in `shared/search-index.ts`, and the browser script is that source embedded. The role formerly called editor is designer. `settings.manage` is admin, so a designer or publisher token cannot flip `search.enabled`.
