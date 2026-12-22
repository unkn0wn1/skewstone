---
title: Plugins
---

# Plugins

There is no open plugin marketplace. The in-app catalogue is a small set of official packages, each signed by the Skewstone maintainers (trust `official`). Unsigned packages can be installed as trust `self`. Nothing is installed unless someone whose role may install plugins (designer and up, or an agent acting for them) chooses it.

A plugin is a declarative package: a manifest, logic-less templates, CSS, static assets and, when you choose, same-origin visitor scripts. The server does not run package code. Templates stay logic-less: they cannot embed a script, a style attribute or an event handler. [ADR 0020](https://github.com/unkn0wn1/skewstone/blob/main/docs/decisions/0020-plugins.md) is the decision. This page is how to write, pack and sign one.

The product name is Skewstone. The repository, the package format and the signature comment stay `sitebuilder`.

## Manifest

`plugin.json` is the manifest. The id is a short name: a letter, then lowercase letters, numbers or hyphens. `version` is `1.2.3`. `sitebuilder` is a core range. While the core is 0.x, the upper bound is the next minor: on this 0.4.0 checkout that is `<0.5.0`, so a range such as `>=0.1.0 <0.5.0`. `permissions` lists `blocks` for a section, or `chrome` for a header or footer, and `head` or `settings` only when the package uses those. `blocks` and `chrome` are mutually exclusive. A header or footer package sets `slot` to `header` or `footer`, sets `permissions` to include `chrome`, and sets `chrome.template` to an html file. `chrome.css` is optional. `chrome.overHero` is optional and only on a header. The range must leave 0.3.1 out, for example `>=0.4.0 <0.5.0`. Omitted `slot` is still a section. `csp` lists https origins for images, frames, scripts, connections and fonts. Each list is a host only: no path, no wildcard, written as `https://cdn.example.com`. A capital, a trailing slash, or `:443` is refused, and the message names the form to write. Each list can be empty. A head link may use a site path or an https address on one of those origins, or a text setting:

```
{{settings.name}}
```

Saving that setting refuses any other address, and the page leaves the tag out. A path on this site, and this site's own origin, still work.

`scripts` lists same-origin files shipped in the package, for example `["assets/widget.js"]`. Leave it out when there are none. At most 8. Each path is relative, ends in `.js`, and each segment is letters, numbers, `.`, `_`, `~` or `-`. A `.js` file in the archive that is not listed is rejected. The published page that uses one of the plugin's blocks loads each file once, as `<script src="/plugins/<id>/<path>" defer>`. Those addresses are added to that page's `script-src` and `connect-src`. Draft preview and share links leave the script out and show a note that the widget runs once the page is published. They do not load the script or its origins: a builder preview shares the builder's origin, and a share link must not contact another site. The script file is not scanned for `</script>`. The `</style>` check on the rendered page stays.

A block has a capitalised `type`, a version `v` starting at 1, a label, a category, a props schema, a template path, an example that matches the props, and an optional CSS path. `money: true` marks a block that shows an amount, so the block is labelled as one that shows an amount (nothing treats it differently for agents). `agent.writable`, `agentNever` and a short `describe` (200 characters at most) are the author's advice to an agent. They are shown to it as a hint ("not enforced, just good practice") and never refuse anything: an agent token has exactly its owner's access to plugin blocks.

A block may also set `heading`, its own Add-panel heading (letters, numbers, spaces, `&` or `-`, up to 24 characters). `category` is still one of the six, and is used wherever headings are not shown. `heading` needs core 0.1.1, so a package that uses it must set `sitebuilder` to a range that leaves 0.1.0 out, such as `>=0.1.1 <0.5.0` on this checkout (the upper bound is the next minor). Validation refuses it otherwise, because an older core rejects the unknown key. In the page editor, headings fold open and closed. The six built-in headings come first (Headers, Text, Media, Lists, Calls to action, Embeds), then every other heading A to Z. That includes a plugin `heading` and a core `group`, such as People and proof (Quote, Logo cloud, Testimonials and Team).

The stored type is `plugin-id/BlockType`. The official gift package is `gift-tiers` with block type `Tiers`, stored as `gift-tiers/Tiers`. That is a new plugin. It is not the core Gift picker.

`settings` is one object. Each field is text, a number, yes or no, a choice, an image, a link, or a list of those. A list holds at most 20 items, and an item is not itself a list. The object holds at most 40 fields, and each field inside a list counts. An image is a media id from the library, with optional alt text. A link is a label and an address. `imageSlots` may name a settings image, including one inside a list (`badges.logo`), with a width and a height, so a badge is not drawn at the default photo size. An image, a link, a list, or more than 20 fields needs sitebuilder 0.4.1, so the range must leave 0.4.0 out, such as `>=0.4.1 <0.5.0` on this checkout. A reply from a backend stays text, numbers, yes or no, and choices, at most 16 fields. Saving settings merges into the values already stored. A key left out stays. `null` clears that key, and a field with a default then uses the default. A list you send replaces that whole list.

## Templates

Templates are logic-less. Text is escaped. HTML and a safe set of SVG tags are allowed. `style`, `href`, `src` and event handlers are not. Links, images and rich text go through helpers. A local id is prefixed per section.

A header or footer template may set `name` on `details`. The value is one token: letters, numbers, `_`, `:` and `-`, up to 64 characters, written in the template. Details that share that name open one at a time. A field cannot set it. The same name groups every `details` on the page.

A link helper draws a button (`<a class="btn">`). A text link draws the same link without that class. Both use the same address check: https, http, mailto, tel, a site path, or a `#` fragment. Anything else is left out. Neither sets `rel` or `target`.

`aria-label` may be a whole text field, for example `aria-label="{{heading}}"`. Other attributes still take a literal, except the numeric attributes on SVG and `progress`.

```
{{link field}}
{{textlink field}}
```

A section keeps its inside when the field is present. The caret form is the opposite.

```
{{#field}}...{{/field}}
{{^field}}...{{/field}}
```

A list is present when it has an item. A yes/no field is present when it is yes. Text and a choice are present when they are not empty. A number is present when it is a finite number, including 0. An image is present when it has a media id. A link is present when it has a label and an address the helpers would draw. Rich text is present when the document has content. A group and a match-fill result cannot be a section. In a section template a list still cannot contain another list. An id inside a list is still refused. An id inside one of the other sections is allowed, because that section is drawn at most once.

A class can mix static classes and prefixed bindings, separated by a single space. Each binding is one class token immediately followed by the field. The field is an enum on the block: a top-level prop, a field of a group, or a field of the current list item. A setting or a computed value is refused. Every option must be a class token (letters, numbers, `_`, `:` and `-`, up to 64 characters). A static token, and a prefix plus an option, is refused when it contains `javascript:` or `vbscript:`. The published class is those tokens joined by a space. Each binding becomes its prefix plus the chosen option, escaped like any other attribute. When the prop is missing, that binding is the prefix alone. A class with no binding is one or more of those tokens, at most 12, so `class="one two"` is allowed. A value that is only the field, a space before the braces, text glued to a binding, or a binding on `id`, is refused.

```
class="index tone-{{tone}} tail row-{{layout}}"
```

One binding after static tokens works on core 0.1.0 and later:

```
class="layout-{{layout}}"
class="poster layout-{{layout}}"
```

A plain link, a section on an image, link, rich text or number, a static class after a binding, or more than one binding, needs core 0.3.1. A package that uses any of those sets `sitebuilder` to a range that leaves 0.3.0 out, such as `>=0.3.1 <0.5.0` on this checkout. The checker fills the upper bound from the core version (the next minor). This checkout is 0.4.0 and accepts that range. A released 0.3.0 install refuses it, so the template is not installed where it cannot be drawn.

An enum on a block may set `default` to one of its options. Other block fields may not set a default. Settings may still default a string, number, yes/no or enum. An image, a link or a list has no default.

### Header and footer templates

Several class tokens, a conditional class, and a conditional attribute work in a section template too. `mailto:` and `tel:` prefixes, and lists nested three deep, are only for a header or footer template. A package that uses any of these sets `sitebuilder` to a range that leaves 0.4.0 out, such as `>=0.4.1 <0.5.0` on this checkout. This 0.4.0 checkout accepts that range. A released 0.4.0 install refuses it.

Several class tokens, with no field:

```
class="tth-link tth-parent"
class="mcf-col mcf-nav"
```

A class token can appear only when a field is present. The section sits inside the quoted class. Put one space before the token so it does not join the token in front of it. The field must exist and must not be a list. The caret form (<code v-pre>{{^field}}</code>) is the opposite. There is no section inside a section here.

```
class="tth-link{{#active}} is-active{{/active}}{{#highlight}} is-cta{{/highlight}}"
```

An attribute can sit in the same kind of section, between the other attributes of the tag. The inside is only complete attributes with quoted values. `id` cannot be conditional. The same attribute name cannot appear twice on the tag.

```
<a class="tth-link{{#active}} is-active{{/active}}" href="{{href}}"{{#active}} aria-current="page"{{/active}}>{{label}}</a>
```

A header or footer link can put `mailto:` or `tel:` in front of one text field. The prefix is lowercase, and nothing follows the field. The address is checked when the page is drawn. An email needs one `@`, with text on both sides and no spaces or quotes. `?`, `&`, `#` and `%` are percent-encoded so they cannot add mail headers. A phone keeps digits and `+-.()`, and spaces are dropped. Anything else leaves `href` off.

```
<a href="mailto:{{footer.contact.email}}">Email</a>
<a href="tel:{{footer.contact.phone}}">Call</a>
```

Lists can nest three levels in a header or footer template. That is an extra menu, its items, and their children. A fourth level is refused. A section template still cannot nest lists.

```
{{#menus.extra}}{{#items}}{{#children}}<a href="{{href}}">{{label}}</a>{{/children}}{{/items}}{{/menus.extra}}
```

A social link can take its network from the list. The network is a fixed choice, so a prefix plus that choice stays one class token. `data-network` carries the same choice. Plugin CSS is scoped around the header or footer, and the class name in the template is the class name in the CSS.

```
{{#footer.social}}<a class="mcf-social-link social-{{network}}" data-network="{{network}}" href="{{url}}">{{label}}</a>{{/footer.social}}
```

The check runs with the manifest check. A field that is not an enum is refused by name (`The field heading is not a choice.`). An option that is not a class token is refused by name, and the message includes the field and the option (`The choice "not valid" on layout is not a valid class.`).

Computed fields are a closed set: `percent`, `svg-scale`, `money`, `add`, `subtract`, `min` and `match-fill`. `match-fill` takes the raised amount, the matched amount, the goal, and the top and bottom of the tube. Money amounts in these packages are strings, which both `money` and `match-fill` accept.

## CSS

Plugin CSS is checked by the same sanitiser as site CSS. No `@import`, no `url(` except a site media path or a small data image, no `expression`, no `javascript:`. Class and element selectors are scoped to the block when the page is drawn. The page keeps a `PLUGIN_CSS_PAGE_MAX_BYTES` reserve for plugin CSS, so one plugin CSS file stays `PLUGIN_CSS_MAX_BYTES` (`shared/budgets.ts`): a larger sheet would pass the archive and then fail when the page is drawn. See [11-theming.md](https://github.com/unkn0wn1/skewstone/blob/main/docs/11-theming.md).

Plugin CSS can use the theme variables on `:root`, including `--font-body` and `--font-heading`. `--font-heading` is the brand heading font, or the body font when the brand has no heading font. Do not copy a font stack into plugin CSS if the text should follow the brand.

Use the same screen widths as the core sections: `min-width` 480, 700, 1024 or 1200px, and the matching `max-width` one pixel less (479, 699, 1023, 1199). The header starter switches its menu at 699px. `npm run plugin-check` and install warn when a plugin stylesheet uses another min-width or max-width. The warning does not refuse the package.

A package may have 32 blocks and 128 files. The archive stays 1 MiB gzip and 2 MiB inflated. One file stays 256 KiB, except the tighter caps on `plugin.json`, templates and CSS. The agent install tool still accepts at most 32 text files and 512 KiB.

Each release pins every enabled plugin's site settings and CSS (`pluginSettings` in the release manifest), like the brand version. If they changed since the last release, the next publish re-renders every page. A site rollback puts them back as they were in that release; releases from before the pin leave them alone. An endpoint address is one of those settings, so it is pinned and restored the same way.

## Backend contract

A block that shows a live figure calls the site owner's backend. The plugin declares the contract. Skewstone does not call it, and it does not hold the API key. The key stays in the owner's process.

`endpoints` lists at most 4 backends. Each has a `name`, `method` (`GET` only), `params` (query only: text, number, or yes or no), a `response` object of 1 to 16 fields (`number`, `boolean`, `enum`, or `string`) and an `example` that matches. A string field needs a `max` from 1 to 5000, for example `{ "type": "string", "max": 80 }`. Optional `exampleParams` supplies the query Test connection and an agent use. There is no URL in the contract.

The address is a setting:

```json
{ "type": "endpoint", "endpoint": "total" }
```

It is an https address, written exactly, with a path, or a path on this site such as `/api/total`. `http`, an IP address, a query, a username, a hash and a wildcard are refused. An https page cannot call `http`. A package that declares a backend must set `sitebuilder` so 0.3.1 is outside the range, for example `>=0.4.0 <0.5.0`.

The published page that draws the block gets `data-endpoint-<name>` on the block, set to that address. The template cannot put the address in `href` or `src`. `connect-src` on that page gains the address's origin. A page that does not draw the block does not. A path on this site, or this site's own origin, adds nothing beyond `'self'`. Draft preview and a share link leave the attribute off, and their `connect-src` stays `'none'`.

A new https origin is confirmed the same way as an origin declared in the manifest. With the default site setting, the person saving it confirms it (`confirm_origins` on `save_plugin_settings`, **Allow this address** in Settings, Plugins). When that setting is off, the save is refused and nothing is stored until an owner saves the address. The same value saved again does not ask again. An origin already in `csp.connect` was confirmed at install.

**Test connection** runs in the admin's browser: GET, no credentials, no redirect. The builder does not fetch the address. A redirect fails, because the published page only calls the saved origin. If the browser blocks the read, a same-origin path can still work for a visitor. `check_plugin_endpoint` checks a JSON object the caller already fetched. It has no URL argument.

A reference handler. The key is an environment variable. It maps the upstream reply onto the example and allows the published origin, plus the builder origin when Test connection should read the body. No vendor URL is shown here.

```js
const upstream = process.env.TOTAL_UPSTREAM
const key = process.env.TOTAL_KEY
export default async function handler(_req, res) {
  const reply = await fetch(upstream, { headers: { authorization: `Bearer ${key}` } })
  const body = await reply.json()
  res.setHeader('access-control-allow-origin', process.env.TOTAL_PUBLIC_ORIGIN)
  res.json({ raised: body.amount })
}
```

The same handler can sit on the site's own host. The page then calls a path, and `connect-src` does not change:

```nginx
location /api/total {
  proxy_pass http://127.0.0.1:8080;
  limit_req zone=plugin burst=20 nodelay;
  proxy_cache plugin_cache;
  add_header access-control-allow-origin $scheme://$host always;
}
```

Only this site's origin is allowed. A bare IP will not work on an https page. Rate-limit and cache at this location. The plugin author copies this shape into the plugin's own docs. Skewstone does not ship the backend.

## Migrations

A migration is a list of `rename`, `delete` and `set` steps, keyed by block type and old version. It is required only when `v` is greater than 1. The official packages are version 1 and have none. A downgrade is refused.

## When to add a plugin

Use a core layout first (list_components). Use a plugin section only when none of those layouts draw the structure. A header or footer plugin replaces that part of the shell when the site part names its id. Leave the id empty and the built-in header or footer is drawn. Do not write site CSS to fake a structure the HTML does not have.

## Start a plugin

`npm run create-plugin -- <dir> --block Note --category Text` (or `npx create-skewstone-plugin <dir>`, which is on npm) writes a section plugin: `plugin.json`, a template, CSS and a README. `--type header` writes a header plugin and `--type footer` writes a footer plugin. The default is a section. The site picks a header or footer plugin in Site parts. `npm run plugin-check -- <dir> --pack out.tgz` runs the manifest, template and CSS checks and packs the archive; the full test render runs at install. Agents use `scaffold_plugin` (optional `type`: `block`, `header` or `footer`) and `validate_plugin` (the same scaffold and checks, plus the install test render). Neither signs: the result installs as Self-installed.

## Pack and sign

From the repository root:

```
npx tsx scripts/plugin-pack.ts plugins/official/match-thermometer --out match-thermometer-1.0.0.tar.gz
SITEBUILDER_PLUGIN_SIGNING_KEY=/path/outside/the/repo npx tsx scripts/plugin-sign.ts match-thermometer-1.0.0.tar.gz
```

Pack reads `plugin.json`, `.html`, `.css`, `.svg`, `.png`, `.webp`, `.avif`, `.gif` and `.js`. It prints the content hash and the archive path. It does not sign.

The content hash is SHA-256 of the sorted file records. Tar order, mtime and gzip headers are not inputs. The signature covers the raw 32-byte hash, not the archive bytes, so `minisign -V` will not verify these files.

Sign reads the key from `SITEBUILDER_PLUGIN_SIGNING_KEY` only. It writes a `.sig` file, mode `0o644`, and prints the id, version, hash and key id. It never prints the private key.

```
npx tsx scripts/plugin-keygen.ts
npx tsx scripts/plugin-keygen.ts --public
```

Keygen writes a PKCS8 PEM, mode `0o600`, at `SITEBUILDER_PLUGIN_SIGNING_KEY` or `~/.config/sitebuilder/official-signing.key`. It refuses a path inside this repository, including a symlink that lands inside it, and it refuses to overwrite. Stdout is two lines, `publicKey:` and `keyId:`. `--public` prints those two lines for an existing file and does not write.

## Trust

**Official** means the detached signature verifies against a built-in public key in `shared/plugins/keys.ts`. **Self-installed** means there is no signature, or the key id is not in that list. A signature that names a known key and does not verify is rejected. A file that is not a sitebuilder plugin signature is rejected. It does not count as Self-installed.

A self-installed package that ships scripts, or that lists script origins, is not stored until the person installing it confirms that it may run its own JavaScript on the public site. Official packages skip that step: the signature is the trust.

External addresses (image, frame, script, connect, font, and a head link that is not a site path) follow a site setting, **Admins confirm external addresses at install** (`choices.plugins.adminConfirmsOrigins`). It is on unless an admin turns it off. On, the person installing confirms those addresses in that same install. Off, the package is stored as waiting and an operator still has to approve it. Turning the setting off again does not by itself disable a plugin that is already on. A plugin that is waiting for an operator stays operator-only. An admin can turn a disabled plugin that asks for addresses back on only while the setting is on.

## Key rotation

A plugin that is already installed keeps the trust recorded at install. Boot, backup restore, site copy, demo sandbox copies, undo, and release rollback re-check stored files and hashes. They do not re-verify the signature against the current official key list. Dropping an old public key therefore does not disable, reject, or relabel those plugins.

A new install, an upgrade, and an approval of a pending proposal do verify the signature. After an old key is removed, a package signed only with that key installs as Self-installed. A catalogue install of that package is refused.

The catalogue index carries a single signature. A client refuses the whole catalogue when that signature is missing, unreadable, or not from a built-in key. Publishing an index signed with a new key therefore cuts older installs off the catalogue until they upgrade. A 0.3.x install that still trusts only the previous keys rejects a catalogue signed with `522a79c4eb8a02a4`. An install that trusts only the new key rejects a catalogue still signed with a retired key.

When a private key is lost or must be retired, put only the new public key in `shared/plugins/keys.ts`, ship that core, then sign the packages and the index with the new key and publish. Keeping a lost key in the list would still let anyone who later finds that private key mint Official packages. The private key never goes in this repository, in CI, or on the demo install.

## Repository

`npm run plugin-repo-build` reads `plugins/official/*` and writes:

- `index.json` and `index.json.sig`
- `index.html`, a static page with no script
- `packages/<id>/<version>/<id>-<version>.tar.gz` and the same path with `.sig`

The index is canonical JSON: UTF-8, LF, two-space indent, plugins sorted by id then version, and one trailing newline. It is signed with the same four-line signature as a package. The trusted comment is `plugin=repository-index version=1.0.0 hash=<hex>`. The first line stays `untrusted comment: sitebuilder plugin signature`.

A client refuses an Official install when that signature is missing, unreadable, or not from a built-in key. An unknown key on the index is a refusal, not Self-installed. The archive's content hash must equal the index entry, and the signature's key id must equal the entry, before the normal install path runs.

The in-app catalogue is Settings, Plugins, under **Add from the Skewstone repository**.

## Carousel

The official `carousel` package adds a `Carousel` section (`carousel/Carousel`). An editor fills a list of 2 to 12 slides. Each slide needs a library image with alt text, and may have a title, a short line of text, and a link. The section may have a heading and a "see all" link. `visible` is how many slides a wide screen shows at once (`1`, `2`, `3` or `4`). `style` is `card` (photo, heading, text and button) or `photo` (the picture fills the slide, with the caption on the image).

The published markup is a horizontal list with CSS scroll snap. It works with no JavaScript: swipe on a touch screen, tab to the track, and use the arrow keys. When there is more than one slide, every width shows a peek of the next slide, including `visible` `1` on a wide screen. From 700px a tablet shows at most two slides plus that peek. From 1024px the `visible` count applies, still with a peek. The package ships no script, so install does not ask to trust scripts. There is no autoplay.

Where the browser supports CSS Overflow 5, `::scroll-button` draws previous and next controls on the photo row and `::scroll-marker` draws up to 12 dots on one row. Card slides keep those arrows on the photo, above the title and text. A disabled arrow is hidden. Other browsers keep the peek, swipe and scroll. The track is a named region: the section heading when there is one, otherwise `Slides`. Each slide is a list item. A section template may set `aria-label` from a text field.

## Superseded official packages

Testimonials (`testimonials`, version 1.0.5) and Team grid (`team-grid`, version 1.0.5) stay installed. A page that already uses one keeps rendering that plugin section. The block version stays 1. Templates and CSS are unchanged.

`agent.describe` is `Superseded by the core Testimonials section` and `Superseded by the core Team section`. An agent sees that sentence as the section's purpose. `npm run plugin-repo-build` copies each block's `describe` onto `index.html`. The signed `index.json` has no text field (a client requires the entry keys to be exactly id, version, content hash, archive, signature, key id and core), so the sentence is not in the index. The in-app catalogue reads that index and shows id, version, trust, core and hash.

The recipe `convert-plugin-section` (`sitebuilder://recipe/convert-plugin-section`) reads the plugin section, adds the core section with the mapped props at the same index, copies section CSS when the section has any, and removes the plugin section. That is one draft. One undo puts the plugin section back. Reinstalling 1.0.5 updates the hint. It does not rewrite a page.

Signing and publishing the packages is the release routine in [how-to/plugins-and-signing.md](https://github.com/unkn0wn1/skewstone/blob/main/docs/how-to/plugins-and-signing.md). The private key stays outside this repository.

## Environment

These are commented in `deploy/env.example`. Leave them unset on a production install unless a line says otherwise.

- `SITEBUILDER_PLUGIN_REPO_URL` is the catalogue base. The default is `https://plugins.skewstone.com`.
- `SITEBUILDER_PLUGIN_REPO_HTTP_HOST` allows `http` only for that host, and only when the host is loopback or private. A public host in the variable is ignored.
- `SITEBUILDER_PLUGIN_SIGNING_KEY` is for author machines only.
- `SITEBUILDER_PLUGIN_ALLOW_TEST_KEYS` is for tests. It must never be set in production. When it is `1`, `SITEBUILDER_PLUGIN_EXTRA_OFFICIAL_KEYS` may add up to three public keys. The flag off ignores that list even if it is set.
