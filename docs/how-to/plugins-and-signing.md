# How to release an official plugin update (pack, sign, publish, reinstall)

**Type:** how-to. The format, trust rules and key handling are in [plugins.md](../plugins.md) (reference) and
[ADR 0020](../decisions/0020-plugins.md) (decision). This page is the release routine.

The rule that matters: **plugins are installed per site, and an update is a reinstall.** After every plugin
release, remove the old version and install the new one on each site that uses it (and rebuild the demo's golden
snapshot). There is no shared plugin library, and on a multisite install each site has its own copy and version ([ADR 0021](../decisions/0021-multisite.md)).

## You need

- The signing key on your own machine (never in the repository, CI or a server):
  `SITEBUILDER_PLUGIN_SIGNING_KEY=/path/outside/the/repo`. Make one once with `npx tsx scripts/plugin-keygen.ts`;
  its public key must be in `shared/plugins/keys.ts`.
- A checkout of this repository.

## 1. Change the package and bump the version

Edit `plugins/official/<id>/` (manifest, templates, CSS, assets). Bump `version` in `plugin.json`. If a block's
props changed shape, bump that block's `v` and add a migration (`rename`, `delete`, `set`); a downgrade is refused.

## 2. Test

```bash
npx vitest run tests/plugins*.test.ts
```

## 3. Build the signed repository

```bash
SITEBUILDER_PLUGIN_SIGNING_KEY=/path/outside/the/repo npx tsx scripts/plugin-repo-build.ts \
  --source plugins/official --out /tmp/plugin-repo
```

This packs every package in `plugins/official/`, signs each archive and the index, and writes `index.json`,
`index.json.sig`, `index.html` and `packages/<id>/<version>/...`. Sign one archive by hand with
`scripts/plugin-pack.ts` then `scripts/plugin-sign.ts` (see [plugins.md, Pack and sign](../plugins.md#pack-and-sign)).

## 4. Publish the catalogue

A catalogue is static files. Serve the output folder over https at the address your installs fetch
(`SITEBUILDER_PLUGIN_REPO_URL`; the official catalogue is `https://plugins.skewstone.com`). A demo build reads a
local copy instead (`SITEBUILDER_PLUGIN_REPO_DIR`) and installs every index entry, so that index must not list a
version its core rejects.

Back up the folder being served, then swap, so a half-copied catalogue is never live. On the server, in the folder
that holds `plugins/`:

```bash
set -euo pipefail
STAMP=$(date -u +%Y%m%d-%H%M%S)
rm -rf plugins.next && mkdir plugins.next
tar -xzf plugin-repo.tgz -C plugins.next
test -f plugins.next/index.json && test -f plugins.next/index.json.sig
mv plugins "plugins.prev-$STAMP" && mv plugins.next plugins
```

Make `plugin-repo.tgz` with `tar -C /tmp/plugin-repo -czf plugin-repo.tgz .` and copy it there first. Check that
`<catalogue address>/index.json` shows the new version. The maintainers publish the official catalogue and the
public demo's copy from their private ops repository.

## 5. Reinstall on every site that uses it

In each site: **Settings, Plugins**. Remove the old version, then **Add from the Skewstone repository** and install
the new one. Sections already on pages keep their content (migrations run forward on read). Republish pages that
use the plugin if you want the live HTML updated straight away.

For a demo install, rebuild the golden snapshot so new visitors get the new version. That rebuild installs
whatever is in its local catalogue copy after the publish above.
See [how-to/demo-mode.md](demo-mode.md#rebuild-the-golden-snapshot).

## Rotate the official signing key

The catalogue index has one signature. An install refuses the catalogue when that signature is not from a built-in
public key in `shared/plugins/keys.ts`. After you publish an index signed with a new key, older installs that do not
yet trust that key cannot list or install from the catalogue until they upgrade. A 0.3.x install rejects a catalogue
signed with the current official key.

Already-installed plugins keep the trust recorded at install. Re-signing is for new packages and the next index.

1. Generate a new key on the author machine. Put its public key in `shared/plugins/keys.ts`. If the old private key
   is lost or retired, that list holds only the new key.
2. Release a core that trusts the new key, and upgrade the installs that must keep using the catalogue.
3. Pack, sign, and publish as above, with the new key. Then reinstall on sites that need the new packages, and
   rebuild a demo golden snapshot from the new catalogue copy.

Until step 3, an upgraded install rejects a catalogue that is still signed with a retired key. Already-installed
plugins on that install keep working.

## Roll back

On each server you published to, move `plugins.prev-*` back to `plugins`. Reinstall the previous version on the
sites that took the new one.
