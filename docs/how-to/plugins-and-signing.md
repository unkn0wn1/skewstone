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

## 4. Publish both copies

The same signed output goes to two trees. Back up each one, then swap. Every install fetches the public one.
The demo golden reads the other and installs every index entry (the Riverside kit, applied in `server/services/kits/apply.ts`), so that
index must not list a version the core on the demo host rejects.

- **Public repository.** nginx on the internal/public host (Proxmox CT 119, the public marketing host) serves
  `https://plugins.skewstone.com` from `/srv/skewstone-public/plugins`.
- **Demo golden.** The demo host (Proxmox CT 117) reads `/srv/skewstone/plugins`. Nothing serves that tree.
  `deploy-demo.sh` only reads it, when it builds the golden snapshot.

`PVE` is the Proxmox node's SSH host, as in the other deploy scripts. There is no default.

```bash
set -euo pipefail
: "${PVE:?Set PVE to the Proxmox SSH host}"
STAMP=$(date -u +%Y%m%d-%H%M%S)
tar -C /tmp/plugin-repo -czf /tmp/plugin-repo.tgz .
scp -q /tmp/plugin-repo.tgz "$PVE":/tmp/plugin-repo.tgz
# ct:directory. 119 is the public catalogue, 117 is the demo golden input.
for spec in "119:/srv/skewstone-public" "117:/srv/skewstone"; do
  ct=${spec%%:*}
  dir=${spec#*:}
  ssh "$PVE" "pct push $ct /tmp/plugin-repo.tgz /tmp/plugin-repo.tgz"
  ssh "$PVE" "pct exec $ct -- bash -s" <<REMOTE
set -euo pipefail
cd "$dir"
rm -rf plugins.next && mkdir plugins.next
tar -xzf /tmp/plugin-repo.tgz -C plugins.next && rm /tmp/plugin-repo.tgz
test -f plugins.next/index.json && test -f plugins.next/index.json.sig
mv plugins "plugins.prev-$STAMP" && mv plugins.next plugins
REMOTE
done
ssh "$PVE" rm /tmp/plugin-repo.tgz
rm -f /tmp/plugin-repo.tgz
```

Check `https://plugins.skewstone.com/index.json` shows the new version.

## 5. Reinstall on every site that uses it

In each site: **Settings, Plugins**. Remove the old version, then **Add from the Skewstone repository** and install
the new one. Sections already on pages keep their content (migrations run forward on read). Republish pages that
use the plugin if you want the live HTML updated straight away.

For the public demo, rebuild the golden snapshot so new visitors get the new version. That rebuild installs
whatever is in CT 117's `/srv/skewstone/plugins` after the publish above.
See [how-to/demo-mode.md](demo-mode.md#rebuild-the-golden-snapshot).

## Roll back

On CT 119 (`/srv/skewstone-public`) and on CT 117 (`/srv/skewstone`), move that host's `plugins.prev-*` back to
`plugins`. Reinstall the previous version on the sites that took the new one.
