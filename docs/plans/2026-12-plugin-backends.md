# Plan: Plugin backend contracts

**Status:** accepted 19 Dec 2026. The three recommendations below are decided. `check_plugin_endpoint` is a `defineOperation`, not a legacy-only tool.
**Date:** 19 Dec 2026.
**Repo:** `/www/skewstone` on `main`. App version in `package.json` is `0.3.1`. `create-skewstone-plugin` is `0.1.1`.
**Decided, do not reopen:** Plugins run in the visitor's browser. The server never runs plugin code. A published page holds no third-party API key. Skewstone does not hold keys for live figures. A keyed API is called from the owner's own backend. Skewstone describes that contract. The audience is a technical self-hoster or a small company that writes the backend (a proxy to Virtuous, for example). Native forms stay out.

Read `/www/skewstone-wt/plans/_common.md` before implementing. Work in a worktree. Do not edit `/www/skewstone`.

## How it works today

A plugin is a manifest, logic-less templates, CSS, assets and optional same-origin scripts. The server does not run the package (`docs/decisions/0020-plugins.md:16`, `docs/decisions/0048-plugins.md:9`). Origins are fixed in `plugin.json` at pack time. `csp.connect` is a list of https origins with no path (`shared/plugins/manifest.ts:109-128`, `docs/plugins.md:11`).

`renderPluginBlock` copies those lists onto the page that draws the block, and only those lists (`server/services/render.ts:1086-1090`). `buildCsp` turns `connectSrcs` into `connect-src`, which already contains `'self'` (`server/services/render.ts:2650-2705`). A page that does not draw the block does not get the origins (`docs/decisions/0020-plugins.md:64`).

Settings are text, number, yes/no or enum (`shared/plugins/schema-subset.ts:119-121`). A template can print a string setting as escaped text (`shared/plugins/template.ts:506-508`). It cannot put a setting in an attribute. The only attributes are `class`, `id`, `aria-hidden`, `aria-label` and `role` (`shared/plugins/html-allow.ts:53`), `href` and `src` are refused (`shared/plugins/html-allow.ts:122`), and a mustache in an attribute must be a number (`shared/plugins/template.ts:695-700`). So the address cannot be handed to a script without also printing it on the page, and a script still could not call a host that was not in `csp.connect` when the package was packed.

Saving settings checks a head-link placeholder against origins already declared (`server/services/plugins/lifecycle.ts:189-205`). It does not add an origin. `list_plugins` returns those setting fields and the declared origins (`server/services/plugins/lifecycle.ts:159-174`, `248-258`). It returns no request or response contract, because the manifest has nowhere to put one. Unknown manifest keys are rejected (`shared/plugins/manifest.ts:102`, `595-597`).

Install of a package that declares origins is a second step. With **Admins confirm external addresses at install** on (the default), a non-operator must send `confirmOrigins` or nothing is stored (`server/services/plugins/install.ts:198-226`). With it off, the row is `pending_owner` and only an operator may turn it on (`install.ts:228`, `shared/roles.ts:95` `plugin.approve` is operator-only). Designer and up may install and may save settings (`shared/roles.ts:74-76`).

A release already pins each enabled plugin's settings document and CSS (`server/services/publish.ts:508-526`). Rollback writes that document back (`publish.ts:528-540`) and serves the old release files. A settings save already queues a rebuild of live pages (`server/services/plugins/lifecycle.ts:362`, `server/services/publish.ts:479-482`).

Draft preview and share links do not run plugin scripts. Preview CSP is `connect-src 'none'` (`server/services/draft-preview.ts:199-208`). A share link is the same (`server/services/preview-share.ts:36`). That stays.

The official match thermometer is not a live figure. `raised`, `matched` and `goal` are props the editor types (`plugins/official/match-thermometer/plugin.json:19-24`). Its `csp.connect` is empty.

`create-skewstone-plugin check` calls `checkPluginFiles`, which calls `parseManifest` (`packages/create-skewstone-plugin/src/cli.ts:38-41`, `shared/plugins/check.ts:1-6`). A new manifest rule is picked up by the CLI, the agent `validate_plugin` tool and install together. The published CLI is 0.1.1 and does not know the contract. Its bundle bakes the core version from `package.json` (`packages/create-skewstone-plugin/build.mjs:5-19`).

The builder already refuses to fetch a private address for webhooks and the plugin repository (`server/services/net-guard.ts`, used from `server/services/plugins/repository.ts`). There is no fetch of a plugin setting. Do not add one.

## Scope

In:

- A manifest `endpoints` list: name, method, query parameters, a response schema and an example. A contract. Not a URL, not a proxy, not a key.
- A settings field `"type": "endpoint"` whose value is the owner's address for one of those endpoints.
- That address's origin added to `connect-src` only on published pages that draw the plugin, after the same approval as declared origins at install.
- A same-origin path (a site path, or the site's own public origin) saved with no CSP change.
- The address stamped on the published block so the plugin's script can read it. Not as visible text, and not in `href` or `src`.
- Test connection in the admin's browser, checked against the schema. The builder does not fetch.
- The same contract on `list_plugins` and on the plugin card, plus an MCP tool that checks a reply the caller already fetched.
- `create-skewstone-plugin` 0.1.2, which checks the contract. No `npm publish` in the PR.
- Docs: the contract, the same-origin nginx location, and one reference backend that keeps the key in its own environment.

Out:

- Skewstone storing an API key, attaching a key, or calling the upstream. Dropped on 18 Dec.
- Any server-side fetch of the endpoint, including "just for the test" and including same-origin. That is the SSRF path `net-guard` exists to block.
- POST, a request body, or a form. Native forms stay out.
- Running or scanning the plugin script. Scripts stay unpacked and unexecuted, as now (`docs/plugins.md:19`).
- Plugin scripts in draft preview or on share links.
- Turning `match-thermometer` into a live plugin, or shipping a new official package.
- Dropping `confirmOrigins` on install, or writing install origins onto the `plugin.installed` audit row. That is ADR 0048's separate target (`docs/decisions/0048-plugins.md:19`, `ARCHITECTURE.md:140-142`).
- Moving the plugin tools onto `defineOperation`. They still live in `server/services/agent/admin-operations.ts` and call `can()` inside `lifecycle.ts`. This work stays on that path. A new file under `server/services/ops/` for one tool, next to services that still call `can()`, would split the same action across two styles.
- Rate limits, caching and CORS headers inside Skewstone. Those belong to the owner's backend. The docs say so.

## Design

### Contract

`endpoints` is a new top-level key, next to `settings`. At most 4. Each item:

- `name`: the same shape as a computed name (`shared/plugins/manifest.ts:17`). Unique in the plugin.
- `method`: `GET` only. Anything else is a manifest error. There is no request body.
- `params`: 0 to 8. Each is `name`, `in: "query"`, `type` of `string`, `number` or `boolean`, and `required`. Names are unique. No header, no body, no path parameter. The script the author ships already knows these names. They are not copied into the published page.
- `response`: one object, 1 to 16 fields, each `string`, `number`, `boolean` or `enum`, using the same closed rules as a settings field (`shared/plugins/schema-subset.ts:51-61`). No list, no nested object, no `link`, `image` or `richtext`. Unknown keys in a reply fail the check. `$ref`, `oneOf`, `pattern` and the rest of `BANNED` stay banned.
- `example`: a value that parses as `response`. Checked at pack time. An optional `exampleParams` object supplies the query values Test connection and an agent use. Keys must be the declared params.

No URL, host, secret name or cache time in the contract. The address is the setting. The key stays in the owner's process.

A package with `endpoints` or an `endpoint` setting must set `sitebuilder` so 0.3.1 is outside the range, for example `>=0.4.0 <0.5.0`. Use a constant `ENDPOINT_MIN_CORE = '0.4.0'` and the same behind-the-floor allowance `coreAcceptsRange` already has for template syntax (`shared/plugins/manifest.ts:532-538`), so this checkout can check the package while `package.json` is still 0.3.1. A range that still accepts 0.3.1 is refused, and the message names `0.4.0`. Do not bump the app version in this PR. If v0.4.0 is tagged without this code, raise the floor to the next version before merge. Official packages stay on `>=0.1.0 <0.4.0` and do not gain endpoints. Their range problem on a future 0.4.0 core is separate.

`permissions` stays `blocks`, `head` and `settings`. An endpoint setting requires `settings`, the same way any setting does.

### Endpoint setting

```json
"total": { "type": "endpoint", "endpoint": "total" }
```

`endpoint` names one contract entry. Two settings may not name the same one. `default` is refused: a default address would widen CSP without the owner typing it. `required` is refused too. An empty value is allowed, so the owner can save the other settings before the backend exists. Empty means the published block has no address and the script does nothing.

The stored value is either:

- a site path, same rule as a head link (`shared/plugins/manifest.ts:131-133`): starts with `/`, no `//`, no scheme, or
- an https URL whose input is exactly `origin + pathname`.

Refuse, with a message that names the form to write:

- `http`, `ws`, `wss`, and any other scheme. An https page cannot call them (mixed content).
- a user or password, a query, a hash, a wildcard, a backslash, or whitespace. A query is how a key would be published in the HTML.
- an IP literal, v4 or v6, including the forms `URL` normalises. Use a hostname or a site path.
- `localhost`, a name ending in `.localhost`, and `.local`.
- a bare origin with no path the author typed as `https://host` (it does not equal `https://host/`). The path is the call.

Do not DNS-resolve on save. Do not rewrite. A non-default port is allowed and is part of the origin (`https://proxy.example:8443`).

A path, and an https URL whose origin equals the site's public origin (`publicOriginOf`, already used for head links in `lifecycle.ts:342`), add nothing to CSP. `'self'` is already on `connect-src`.

### Where the script reads the address

On a published page, `renderPluginBlock` stamps `data-endpoint-<name>="<value>"` on the block root, using the endpoint name. Escape it the same way other attributes are escaped. Do this even when the block has no CSS. Today `data-sb-plugin` is added only when there is CSS (`render.ts:1115-1116`).

Do not stamp it in a preview (`site.preview`), and do not add the endpoint origin to the collector in a preview. Preview CSP is already replaced with `connect-src 'none'` (`draft-preview.ts:207`). The stamp is omitted so a later preview change cannot start calling the backend. The section keeps the existing "runs once the page is published" note when the package has scripts.

The template language does not grow a `data-*` attribute. A string setting stays text. An endpoint setting is not a template value, so `{{total}}` is "this field is not on the block". That keeps the URL out of `href` and out of the visible text.

### CSP and who may approve it

For each non-empty endpoint value that is a new https origin, add `url.origin` in `renderPluginBlock` next to the existing `runtime.csp.connect` loop (`render.ts:1089`). Only blocks that render, so only pages that use the plugin. `buildCsp` is unchanged.

"New" means the origin is not the site's public origin and is not already in that plugin's declared `csp.connect`. An origin the package already declared was approved at install. Saving a URL on that same origin does not widen the page.

Approval matches install (`install.ts:214-229`):

- Setting on (default), caller is not an operator, origin is new: the save writes nothing and returns `needs_origin_confirm` with the origin, unless `confirm_origins` is true. Designer and up may then confirm, because they already may confirm install origins.
- Setting off, caller is not an operator, origin is new: the save writes nothing and is forbidden. An operator saves it. There is no `pending_owner` row for a setting. The address is one field, not an archive they would have to upload again.
- Operator: the save writes. `can()` already treats an operator as allowed for every action (`shared/roles.ts:107`).
- Unchanged value, a site path, the site's own origin, or an origin already in `csp.connect`: `plugin.configure` only. No confirm flag.

The GUI shows the origin and **Allow this address**, the same idea as install (`app/pages/settings/plugins/index.vue:153`). The HTTP body today is the settings object itself (`server/api/v1/plugins/[id]/settings.put.ts:6-10`, `app/composables/usePlugins.ts:295-305`). `confirm_origins` must be a sibling, not a setting key. Accept `{ settings, confirmOrigins }` from the GUI. MCP `save_plugin_settings` gains optional `confirm_origins` beside `settings` (`admin-operations.ts:966`).

When a new origin is written, add it to the existing `plugin.settings` audit detail. Do not change the install audit row.

### Release pin

No new column and no new manifest field. The endpoint value is a key in `plugin_settings.doc`, which `stampPluginSettings` already copies (`publish.ts:518-524`) and rollback already restores (`publish.ts:528-540`). A save already queues `rebuild: 'plugins'`. Add a test that an endpoint value is in the pin and comes back on rollback, so a later reconcile cannot drop the new type. `reconcileSettings` (`install.ts:111-120`) re-parses settings on upgrade and must keep a valid endpoint URL.

### Test connection

The button lives in the plugin card, in the composable, not in the page. The page does not call `fetch`.

The browser calls the saved address:

- `GET`, `credentials: 'omit'`, `redirect: 'manual'`, `cache: 'no-store'`.
- Query string from `exampleParams` only.
- A 3xx or an opaque redirect is a failure. Say that the backend redirected, and that the published page only allows the saved origin.
- A thrown fetch (CORS, DNS, mixed content, certificate) is shown as the browser blocked the read. Do not retry from the server.
- A 2xx body is parsed as JSON and checked with the shared schema function. Extra fields fail.

A site path is fetched as `https://` plus the site's `primaryDomain` (the session already has it, `app/composables/useSession.ts:15`) plus the path. If the site has no public address yet, the button says so and does not call the builder host. A relative fetch would hit the builder.

The backend must send `Access-Control-Allow-Origin` for the published site. Test connection runs on the builder origin, so the docs' snippet also allows that origin when the owner wants the button to read the body. Visitors on a same-origin path do not need CORS. The button's CORS failure must say that, so a same-origin nginx location is not mistaken for a broken contract.

### MCP

`list_plugins` adds `endpoints` (name, method, params, response, example, exampleParams) and setting fields of type `endpoint` with the saved value. The plugin card shows the same contract. One read, both doors.

New read tool `check_plugin_endpoint`. It is a new operation, so it is `defineOperation` under `server/services/ops/plugins/`, registered in `server/services/ops/registry.ts`, with right `{ kind: 'ladder', action: 'plugin.configure' }` and `effect: 'read'`. It does not call `can()`. A short legacy stub in `admin-operations.ts` is bound with `bindDefinedAdmin` so MCP and REST list it. Input: `plugin_id`, endpoint `name`, and `body` (the JSON the caller fetched, capped, 8 KiB). It runs the shared checker and returns the field errors. It has no URL argument. The description says: call the saved address yourself, omit credentials, do not follow a redirect, then pass the JSON here. The builder never fetches. A read-only token can check a reply the same way it can list plugins. `save_plugin_settings` and `list_plugins` stay legacy tools.

`scaffold_plugin` stays the minimal package, with no endpoint. `validate_plugin` and `check` learn the contract because they call `parseManifest`.

### create-skewstone-plugin

Bump `packages/create-skewstone-plugin/package.json` from `0.1.1` to `0.1.2`. The check command needs no new flag. Document the contract in its README, and point at `docs/plugins.md`.

Do not run `npm publish`. Publishing needs the maintainer's hardware key. `build.mjs` stamps "built for core" from the app `package.json`. A 0.1.2 bundle built while that file says `0.3.1` would claim 0.3.1, and a tagged 0.3.1 install rejects `endpoints`. Publish 0.1.2 only from the commit whose baked core version is the release that contains this parser.

### Reference backend

One example in `docs/plugins.md`, which `scripts/docs-site-gen.ts:96-97` copies to the guide.

A short Node handler. The key is `process.env`, not a file in the plugin and not a Skewstone secret. It calls the upstream, maps the reply onto the example shape, and sets `Access-Control-Allow-Origin` to the published origin. No real vendor URL, no sample key, no Virtuous credential.

A second snippet: an nginx `location` on the site's own host that proxies the same handler. No CSP change, because the page calls `'self'`. The location only accepts the site's origin, rate-limits, and caches. Say that a bare IP will not work on an https page.

The plugin author copies that shape into the plugin's own docs. Skewstone does not ship a second package.

## Files by layer

`save_plugin_settings` and `list_plugins` stay legacy. `check_plugin_endpoint` is the one new operation (see MCP). Shared code still imports nothing from `server/` or `app/`. The page still does not call `api()` or `fetch`. The origin decision is `decideEndpointOrigin` in `server/services/policy/plugin-endpoint.ts`, because a new `can()` in `lifecycle.ts` would grow a lint suppression. The operation does not call `can()`.

| Layer | File | Change |
| --- | --- | --- |
| Shared | `shared/plugins/manifest.ts` | Parse `endpoints`. Floor the `sitebuilder` range. Export the endpoint type on the manifest. |
| Shared | `shared/plugins/schema-subset.ts` | Settings type `endpoint`. No default, no required. |
| Shared | `shared/plugins/endpoint.ts` | New. Canonical URL or site path. Response check used by save, the CLI (via the manifest), the GUI and the MCP tool. |
| Shared | `shared/plugins/check.ts` | `settingInfo` must not treat an endpoint as a string setting (`check.ts:24-26`). |
| Shared | `shared/plugins/template.ts` | No new attribute. Endpoint names are not template fields. |
| Policy | `server/services/policy/plugin-endpoint.ts` | `decideEndpointOrigin`. The only new `can()` call. |
| Domain | `server/services/plugins/endpoint-settings.ts` | Apply that decision to a settings document. No `can()`. |
| Domain | `server/services/plugins/lifecycle.ts` | Save gate, `needs_origin_confirm`, audit origin, `list_plugins` contract, reply check. |
| Operation | `server/services/ops/plugins/check_plugin_endpoint.ts` | `defineOperation`, read, `plugin.configure`. |
| Domain | `server/services/plugins/install.ts` | `reconcileSettings` keeps a valid endpoint value. |
| Domain | `server/services/render.ts` | Stamp `data-endpoint-*` on publish. Add the origin in `renderPluginBlock` only then. |
| Domain | `server/services/publish.ts` | No behaviour change. The pin test covers the new value. |
| Agent tool | `server/services/agent/admin-operations.ts` | `confirm_origins` on `save_plugin_settings`. Legacy stub for `check_plugin_endpoint`, bound to the defined operation. `list_plugins` text mentions the contract. |
| Agent tool | `server/services/agent/gui-plugins.ts` | Same confirm flag on the GUI input (`gui-plugins.ts:48`). |
| Handler | `server/api/v1/plugins/[id]/settings.put.ts` | Read `{ settings, confirmOrigins }`. Still only `invoke()`. No new route for the test. |
| Composable | `app/composables/usePlugins.ts` | Endpoint field, confirm resubmit, Test connection fetch, contract types. |
| Page | `app/pages/settings/plugins/index.vue` | Show the contract, the address field, **Allow this address**, **Test connection**. Calls the composable only. |
| CLI | `packages/create-skewstone-plugin/package.json`, `README.md` | `0.1.2`. Document the contract. `src/cli.ts` stays a caller of `checkPluginFiles`. |
| Docs | listed below | |

## Acceptance criteria

1. A package with `endpoints` and `"type": "endpoint"` parses, and the example must match the response schema. A range that includes 0.3.1 is refused. A package with no endpoints parses as it does today.
2. `http`, an IP literal, a query, a userinfo URL, a hash and a wildcard are refused at save. A site path and the site's own origin save with no confirm flag and add nothing beyond `'self'`.
3. A new https origin is not stored until the person who may confirm install origins confirms it. With the site setting off, a designer cannot store it and an operator can. A second save of the same value does not ask again.
4. A published page that draws the block has `data-endpoint-<name>` set to that address, and `connect-src` contains that origin. A published page that does not draw the block has neither. A preview and a share link have neither, and their `connect-src` stays `'none'`.
5. The attribute is escaped. The template cannot place the endpoint in `href` or `src`.
6. Saving a changed address rebuilds live pages. Rollback restores the address in `plugin_settings` and the release that was served with the old address is current again.
7. Test connection runs in the browser, omits credentials, does not follow a redirect, and checks the body against the schema. No server test, log or metric shows the builder opening that host.
8. `list_plugins` and the plugin card show the contract. `check_plugin_endpoint` checks a supplied body and rejects a call that includes a URL to fetch.
9. `npx create-skewstone-plugin check` (the repo `plugin-check` script) accepts a good contract and rejects a bad example. The package version is `0.1.2`. It is not published from the PR.
10. Docs describe the contract, the same-origin location, and a reference backend whose key is an environment variable.

## Tests

New `tests/plugins-endpoints.test.ts` for the manifest, the URL rules, the save gate (designer, operator, setting on, setting off, unchanged value, same-origin path) and the reply checker. Assert the checker does not call `fetch`.

Extend `tests/plugins-render.test.ts`: origin present only on the page that draws the block; attribute escaped; preview omits both. The connect-src assertion style is already there (`tests/plugins-render.test.ts:216`).

Extend `tests/plugins-release-pin.test.ts` with an endpoint value in the pinned doc.

Extend `tests/plugin-starter.test.ts` so `checkPluginFiles` and `main()`'s check path reject a bad contract. The CLI test already imports `main` from `packages/create-skewstone-plugin/src/cli.ts:11`.

Extend `tests/plugins-roles.test.ts` only where the settings right and the operator gate meet. Do not weaken the install-origin tests.

No new e2e unless the settings card cannot be covered from the existing plugins page test. If a browser pass is added, it is the card: type an address, confirm, see the origin listed, and a Test connection against a local fixture URL that is https in the test harness or skipped with the reason. Do not point a test at a public host.

## Docs and changelog

- `docs/plugins.md`: the contract, the setting, https and the site path, who confirms a new origin, what the script reads, Test connection, and the reference backend plus the nginx location. `scripts/docs-site-gen.ts` copies this to `docs-site/guide/plugins.md`. Do not hand-edit the guide.
- `docs/decisions/0020-plugins.md`: a short amendment. Origins can also come from an endpoint setting, approved like declared origins, on the pages that use the plugin. The server still does not run package code and still does not call the backend.
- `docs/decisions/0048-plugins.md`: one line under Today. Do not start its handler rewrite.
- `docs/15-security.md`: the per-page policy can include an endpoint origin the installer confirmed, and only on pages that use the plugin. The builder does not fetch it. Preview and share links stay `connect-src 'none'`.
- `docs/agent-gateway.md`: `list_plugins` returns the contract, and `check_plugin_endpoint` checks a reply the agent fetched.
- `ARCHITECTURE.md` plugins Today: an endpoint setting can add a confirmed origin at render. The install-audit sentence stays, because this PR does not fix it.
- Regenerate agent docs: `npm run agent-docs`, then `npx tsx scripts/docs-site-gen.ts`.
- `changes/unreleased/plugin-backends.md`, one bullet: a plugin can declare the backend a block calls, and the site sets an https address or a path on its own domain. The address is confirmed like any other external address, and the page allows that host only where the block is used.

## Risks

1. **CSP widening.** A self-installed plugin plus a careless confirm lets the visitor's browser call a host the owner typed. Mitigation: the origin is shown and must be confirmed by the same people who confirm install origins; it is added only on pages that draw the block; a path and the site's own origin add nothing; preview and share links stay `connect-src 'none'`.
2. **The published HTML is public.** The address, including any query, would be world-readable. Queries are refused so a key cannot hide there. The docs say the key lives in the owner's environment.
3. **http and mixed content.** Refused at save. A backend that is only http cannot be used. The message should say that, not "invalid URL".
4. **IP literals and localhost.** Refused. They skip the hostname the approver thinks they are allowing, and an https certificate does not usefully cover a bare IP. Private hostnames are still allowed, because a self-hoster may use one and the server must not resolve DNS to decide. The approver sees the name.
5. **Redirects.** The test uses `redirect: 'manual'` and fails on a 3xx, so the admin browser is not sent on. The published `connect-src` is the saved origin only. The docs tell the backend not to redirect to another host.
6. **Cookies.** The test sends `credentials: 'omit'`. The docs tell the plugin script to do the same. The script is not scanned. A script that sends cookies is the author's bug, the same class as any other script the installer already agreed to run.
7. **CORS confusion.** A same-origin location works for visitors and fails Test connection until the builder origin is allowed. The button's error must say which case it is. Do not "fix" it with a server fetch.
8. **Upgrade reconcile.** If `endpoint` is not a real settings type in `compileObjectSchema`, the next plugin upgrade drops the saved URL (`install.ts:111-120`). The pin test and a reconcile test cover that.
9. **CLI version stamp.** Publishing 0.1.2 from a tree whose `package.json` is still 0.3.1 advertises the wrong core. Hold the publish.

## Size

**M.** One PR. The behaviour is one feature. The files are spread across shared, render, settings and the CLI because the contract has to be checked in all four, not because there are four features.

Split only if the diff is hard to review:

1. Contract, setting type, save gate, CSP stamp, pin test, CLI version.
2. Test connection, `check_plugin_endpoint`, and the reference backend in the docs.

PR 1 is safe to ship alone. The address can be saved and published before the button exists. An agent can already read the contract from `list_plugins` in PR 1 if that field lands there. Prefer one PR.

## Constraints

From `_common.md`: worktree only, hooks on, no `--no-verify`, no `git stash`, no new lint suppression, no deploy, no merge. Copy this plan into the PR as `docs/plans/2026-12-plugin-backends.md`. Targeted tests while developing: `npx vitest run tests/plugins-endpoints.test.ts tests/plugins-render.test.ts tests/plugins-release-pin.test.ts tests/plugin-starter.test.ts`.

## Decided

1. **GET only.** A contract cannot declare another method, and there is no request body. A thermometer is a read. A body is a form, and native forms stay out. A later contract can add POST if a real plugin needs it. Leaving the method open would invite a published page that sends visitor data to a third party.

2. **Flat response.** One object of string, number, boolean and enum. A list or a nested object waits until a plugin needs it. Those four types are already the settings language, so the checker, the CLI and the card stay one code path.

3. **Refuse, and store nothing, when an owner must approve.** When `adminConfirmsOrigins` is off, a designer cannot stage the address. The owner saves it. No pending value. An address is one field. A stored URL that is not yet on the page looks live in the settings form and is easy to publish by mistake the day the site setting is turned back on.

The sitebuilder floor stays `0.4.0` (`ENDPOINT_MIN_CORE`). The next release is 0.4.0.
