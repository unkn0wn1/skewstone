# create-skewstone-plugin

Start a Skewstone plugin: a folder with a valid manifest, a template, scoped CSS and a README, ready to check and pack.

```sh
npx create-skewstone-plugin acme-note --block Note --category Text
npx create-skewstone-plugin acme-header --type header
cd acme-note
npx create-skewstone-plugin check . --pack ../acme-note.tgz
```

## Commands

- `create-skewstone-plugin <dir> [options]` creates `<dir>` (it must be empty or missing). The folder name becomes the plugin id unless you pass `--id`.
  - `--id`, `--name`, `--block` (capitalised type, default `Note`), `--label`, `--description`
  - `--type`: `block` (the default), `header` or `footer`. A header or footer package is chrome: one template, CSS and settings. The site picks it in Site parts, Header or Footer. `--block`, `--label`, `--category` and `--heading` are only for a section.
  - `--category`: one of `Headers`, `Text`, `Media`, `Lists`, `Calls to action`, `Embeds` (quote the two-word one: `--category "Calls to action"`)
  - `--heading`: an optional Add-panel heading of its own (core 0.1.1 or newer)
- `create-skewstone-plugin check <dir> [--pack <file.tgz>]` runs the manifest, template and CSS checks. With `--pack` it writes the archive and prints its content hash. A min-width or max-width that is not 480, 700, 1024 or 1200px (or the matching max-width one pixel less) prints a warning and still passes.

## Scripts and limits

A package may list `scripts` (up to 8 `.js` files, for example `assets/widget.js`) and `csp.script` https origins. `check` reads `.js` files. The builder does not run them. On a self-installed package, the person installing has to confirm that it may run its own JavaScript on the public site. An Official signature is that confirmation.

A package may have 32 blocks and 128 files. One CSS file stays 8 KiB, because a published page only reserves 8 KiB for plugin CSS. The archive stays 1 MiB gzip.

## Templates

The checker is the same one the builder uses. `{{link field}}` is a button and `{{textlink field}}` is a plain link. `{{#field}}` can wrap an image, a link, rich text or a number, and 0 counts as present. A class may mix static classes and prefixed enum bindings (`class="row tone-{{tone}} layout-{{layout}}"`). An enum on a block may set `default` to one of its options. A plain link, a presence section on an image, link, rich text or number, and more than one class binding need a `sitebuilder` range that leaves 0.3.0 out. The checker fills the upper bound from the core it was built for (the next minor while the core is 0.x), for example `>=0.3.1 <0.5.0` on 0.4.0. `class="poster layout-{{layout}}"` does not. The plugin guide in the Skewstone repository is `docs/plugins.md`.

## Backend contract

A block that calls the site owner's backend declares `endpoints` and one `"type": "endpoint"` setting per backend. The setting holds an https address or a path on the site. The contract is the method (`GET`), query parameters, the reply shape and an example. `check` accepts that contract and rejects an example that does not match. The range must leave core 0.3.1 out, for example `>=0.4.0 <0.5.0`. The guide is `docs/plugins.md` in the Skewstone repository. This package does not add a backend of its own.

## What it does not do

- It never signs. A package you upload installs as **Self-installed**. Official signing happens offline, by the maintainer.
- The full test render runs when the builder installs the archive (Settings, Plugins). This tool runs the static checks only.

The checks are the same code the builder uses, built for the core version printed by `check`. See `docs/plugins.md` in the Skewstone repository for the manifest format.

## License

MIT
