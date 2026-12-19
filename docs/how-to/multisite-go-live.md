# Multisite go-live checklist (stage 6, ADR 0025)

**Type:** how-to. How to serve several sites from one install, step by step, with a rollback for each step. What the
settings do is in [16-operations.md](../16-operations.md#multisite).

The internal install went through these steps on 3 Dec 2026, with the owner's approval for each step that
touches DNS or the tunnel. Do the same on any other install: take each step alone, and check before the next.
`SITEBUILDER_MULTISITE` is ignored: the pool starts once a site exists. Paths assume the standard compose install (`deploy/docker-compose.yml`), with `install.db` at
`/var/lib/sitebuilder/data/install.db` in the container. New sites then live in `<data>/sites/<id>/`.

## 0. Before anything
1. Back up `install.db`, every `sites/<id>/`, and, when they are still on disk, the pre-move `sitebuilder.db`, media and `site/` (the normal backup plus a file copy).
2. Upgrade and restart. `SITEBUILDER_MULTISITE` is ignored. Smoke-test the first site: `/pages`, `/api/v1` and `/agent/mcp` are that site while it is the only one.

## 1. Optional root domain (the builder's `.env`, then restart the builder container)
```
SITEBUILDER_INSTALL_DB=/var/lib/sitebuilder/data/install.db
SITEBUILDER_SITES_ROOT_DOMAIN=skewstone.com    # only if step 3 (wildcard DNS) is going ahead; otherwise leave unset
```
Effect: sign-in already uses `install.db`, so people stay signed in. With one site, the plain paths are that site.
Rollback: roll the builder image back to the previous version. Unsetting a flag does not turn the pool off. The session is still there. New sites stay on disk.

## 2. nginx (the compose nginx of the install)
1. The builder server block already proxies `/s/<slug>/` like `location /`, and serves a 43-character `/s/<secret>` without cookies. Leave both of those, and leave the preview host's `/s/` block alone. The builder host must keep overwriting `x-skewstone-surface` on ordinary pages (it does today).
2. Create `<data>/edge` and generate the edge config once. After that the builder keeps it in step with install.db
   (at start, every 10 seconds and straight after a site is created; off with `SITEBUILDER_EDGE_SYNC=0`), and the nginx
   entrypoint reloads after `nginx -t` passes. To run it by hand:
   `docker compose exec builder npx tsx scripts/edge-config.ts --install /var/lib/sitebuilder/data/install.db --out /var/lib/sitebuilder/data/edge --sites-root /var/lib/sitebuilder/sites`
3. The shipped Compose file already mounts `${SITEBUILDER_DATA_DIR}/sites` read-only at `/var/lib/sitebuilder/sites` and
   `${SITEBUILDER_DATA_DIR}/edge` at `/etc/nginx/sites-edge`. The public site is not hardcoded: the template includes
   `/etc/nginx/public-site.conf`. The entrypoint copies `edge/public-site.conf` there (or `public-site.default.conf`,
   the pre-move paths, until the builder has written one) and reloads after `nginx -t`.
4. The shipped template includes `/etc/nginx/sites-edge/00-*.conf` and `/etc/nginx/sites-edge/sites*.conf`. Those globs
   match nothing until the builder writes the files, so nginx still starts on a fresh install. Do not include
   `sites-edge/*.conf`: `public-site.conf` is written into that directory and a wildcard would load the public server
   twice. `sites.conf`'s `default_server` returns 404 for unknown hosts. The public site has an explicit `server_name`
   of `PUBLIC_HOST`. `sites.conf` leaves `PUBLIC_HOST`, `BUILDER_HOST` and `PREVIEW_HOST` to the template blocks.
5. Keep `variables_hash_bucket_size 128`, `variables_hash_max_size 4096`, `map_hash_bucket_size 128` and
   `map_hash_max_size 4096` (the shipped template has them): without them `nginx -t` fails once edge sites or long
   published map keys exist.
6. nginx renders its template only when it starts, so recreate the nginx container rather than reloading it after a
   template change. Run `nginx -t` first. Rollback: remove the include and volumes, restore the `/s/` 404 rule, `nginx -t`, restart nginx.

## 3. DNS and tunnel (Cloudflare, only with explicit approval)
- For `<slug>.skewstone.com` built-in addresses: a proxied wildcard `*.skewstone.com` CNAME to the existing tunnel, and
  a matching `*.skewstone.com` ingress rule in cloudflared pointing at the install's nginx. The internal install uses exactly this.
  Without it, sites are reachable in the builder only, and get published with custom domains later.
- Rollback: delete the wildcard record and the ingress rule.
- `skewstone.com` and `www` stay as they are ([ADR 0024](../decisions/0024-skewstone-com-own-install.md), served from their own install until stage 7).

## 4. The edge and static hosts
- The public edge (skewstone.com marketing copy): no change unless step 3 routes the wildcard through it.
- The showcase host: no change expected (confirm before going live).

## 5. Smoke test after go-live
Sign in once, create a site as a platform operator (Global, Sites, or `POST /api/v1/sites`), switch to it with the site
switcher, add a page, publish, check `<data>/sites/<id>/current`, and check that a member of the first site only gets a 404 at
`/api/v1/s/<slug>/pages`. Then issue an AI token limited to the new site (Your account, AI access). `/agent/s/<slug>/mcp` answers, and so does `/agent/mcp` for that token. A token that can open several sites gets `410` on `/agent/mcp`, and the message names `/agent/s/<slug>/mcp`.
