---
title: Install anywhere
---

# Install anywhere

Skewstone runs on a Linux host you control. Proxmox, a VPS or a home server is just a Linux host.

## What you need

- Docker. That is the supported install. Compose pulls `ghcr.io/unkn0wn1/skewstone:<version>` (linux/amd64 and linux/arm64) for v0.4.0 and later. No earlier release published that image. A checkout of the default branch tries the image named in `package.json` and builds if that pull fails. `--build` always builds from source. A running builder used about 70 MB at idle and about 220 MB with Chromium open; leave about 1 GB for the server. Building from source needs about 3 GB, or swap. Node 24 is for development, and for `deploy/install.sh`, which writes the environment file and then starts Compose. Node with systemd and no Docker is not supported. `deploy/systemd.md` describes that layout; there is no unit file and CI does not run it.
- One directory for the database, media, published files, backups and `.env`. `deploy/quickstart.sh` uses `/srv/skewstone` (override with `--dir`). The paths are `SITEBUILDER_DATA_DIR`, `SITEBUILDER_MEDIA_HOST_DIR`, `SITEBUILDER_SITE_DIR` and `SITEBUILDER_BACKUP_HOST_DIR` in `deploy/env.example`. Compose starts a one-shot `prepare` service that creates `data/sites` and `data/edge` and gives those directories to uid 1000 before nginx mounts them.
- Two hostnames, both pointing at the server: the public site (`PUBLIC_HOST`, for example `example.org`) and the builder (`BUILDER_HOST`, for example `builder.example.org`). `PREVIEW_HOST` is not needed. Preview links are served on the builder host. Leave `PREVIEW_HOST` unset. nginx still names an unused preview server block with it (Compose defaults that name to `preview.localhost`). The bundled Caddyfile lists only `PUBLIC_HOST` and `BUILDER_HOST`, so Caddy does not ask for a certificate for a preview name. If you set `SITEBUILDER_PREVIEW_ORIGIN` to another hostname, add that name to `deploy/Caddyfile` and point its DNS at this server. Without that, Caddy has no certificate for the preview hostname and those links fail HTTPS.

## Compose with the bundled Caddy

The short path is [Deploy on a VPS](/guide/vps). `deploy/quickstart.sh` starts three containers: the builder, nginx and Caddy. It pulls the published builder image. If that pull fails, it builds from the checkout. Caddy obtains certificates for `PUBLIC_HOST` and `BUILDER_HOST`. `PREVIEW_HOST` is not one of them. A public name gets a Let's Encrypt certificate. For a name that is not public, such as a `.test` name, pass `--tls internal` so Caddy signs the certificate itself. Ports 80 and 443 must reach the server. nginx stays on loopback (`SITEBUILDER_HTTP_PORT=127.0.0.1:8080`) and `SITEBUILDER_REAL_IP_CONF=./proxy-real-ip.conf` so the builder sees the visitor address rather than Caddy.

`deploy/install.sh` is the same Compose stack. It needs Node on the host only to run the installer. After it writes `.env`, pull and start: `docker compose pull && docker compose up -d`. To build from the checkout instead, add `-f deploy/docker-compose.build.yml` and `--build`.

## Your own nginx, Caddy or Traefik

`deploy/nginx.conf.template` is the origin nginx. The public site is `public-site.conf`, which the builder writes for the site under `sites/<id>/`. A new install writes it on start when there is one site. An older install writes it when that site moves. Until that file exists, nginx serves the pre-move release. The same nginx reverse-proxies the builder to port 3000.

A proxy in front (Caddy, Traefik or another nginx) terminates TLS and must:

- send `X-Forwarded-Proto` (`https` when the visitor used HTTPS). The shipped config sends `Strict-Transport-Security` only when that value, or nginx's own scheme, is `https`;
- send the visitor address in `X-Forwarded-For`;
- allow request bodies up to 500 MB, which is `client_max_body_size` on the builder server;
- forward `Upgrade` and `Connection` on the builder hostname.

On the builder hostname the shipped nginx then replaces `X-Forwarded-For` with the address it sees (`$remote_addr`) and clears `CF-Connecting-IP` before the request reaches the app. Sign-in limits use that address. Appending to `X-Forwarded-For`, or trusting `CF-Connecting-IP` in the app, is not what this build does.

Which real-IP file nginx loads:

- Cloudflare in front of nginx: the default `deploy/cloudflare-real-ip.conf` (Cloudflare's ranges, header `CF-Connecting-IP`), on the builder server only.
- Caddy or another proxy on a private network in front of nginx: `SITEBUILDER_REAL_IP_CONF=./proxy-real-ip.conf`. That file (`deploy/proxy-real-ip.conf`) trusts private ranges and reads `X-Forwarded-For`.

Paths:

- Public site: `/` is the current release. `/media/` is served from the media renditions directory. HTML is `Cache-Control: public, max-age=0, s-maxage=86400`. Responses 404 and 410 are `no-store`.
- Builder: `/` and, when the install has more than one site, `/s/<slug>/`. Operators also use `/global`. `/_nuxt/` is hashed and may be cached for a long time. Builder HTML and the API are `private, no-store`.
- Preview links: a 43-character `/s/<secret>` on the builder host. GET and HEAD only. Cookies and `Authorization` are stripped.
- Agent gateway: `/agent/` on the builder host. On by default; set `SITEBUILDER_AGENT_GATEWAY=0` to turn it off. Every call still needs a token or an OAuth connection.

## Cloudflare

Optional. You can use Caddy instead, as the VPS guide does. The dashboard steps are [Put Cloudflare in front](/guide/cloudflare).

Cloudflare does not cache HTML by default. Published pages send `s-maxage=86400`, and a request that is not eligible for cache is `cf-cache-status: DYNAMIC`. Add a Cache Rule for the public site hostnames: **Eligible for cache**, Edge TTL **Use cache-control header if present, use default Cloudflare caching behavior if not**. The rule must not match the builder hostname, `/agent/`, `/api/`, `/oauth/`, or `/.well-known/`.

The builder hostname stays uncached. A cached builder page is a stale shell.

Publish purges by cache tag. Each HTML response carries `Cache-Tag`. Tags are per site (`<site id>:<tag>`), so one site's purge does not clear another site on the same zone. A page publish purges that page's tag. A header, footer, menu or theme change purges `shell`. The purge runs only when both are set:

- `SITEBUILDER_CLOUDFLARE_ZONE_ID`
- a token, either `SITEBUILDER_CLOUDFLARE_TOKEN` or the `cloudflare_token` secret saved in Settings

The token needs **Zone, Cache Purge** on that zone. If either value is missing, publish still succeeds and the purge is skipped. The job purges by tag only; it does not fall back to another purge method. Tag purge is available on every Cloudflare plan, including Free. A demo install uses `SITEBUILDER_DEMO_CF_ZONE_ID` and `SITEBUILDER_DEMO_CF_TOKEN` instead of the pair above (`server/services/cloudflare.ts`).

Cloudflare's browser integrity check and bot checks block plain HTTP clients, including Python's default user agent, on `/agent/` on the builder hostname. The same checks break `/oauth/` token calls and `/.well-known/oauth-*` metadata. Add a WAF custom rule with action **Skip** for those paths on the builder host. Bot Fight Mode (Free plan) cannot be skipped by a rule: turn it off for that zone, or put the builder on a separate zone or hostname.

Cloudflare Access on the builder is optional. Without it, people sign in with a password, or with [company sign-in](/guide/sign-in) when an operator has added a provider, and can turn on [two-factor sign-in](/guide/two-factor).

## Node without Docker

Node with systemd and no Docker is not supported as a server install. Use Compose.

A local try on your own machine is the native path in [Get started](/guide/getting-started): Node, `npm run seed`, `npm run dev`. That path runs the builder. It does not start nginx, so it does not serve the published site.

## Several sites

The site pool starts once a site exists. `SITEBUILDER_MULTISITE` is ignored. Built-in addresses such as `<slug>.example.org` need `SITEBUILDER_SITES_ROOT_DOMAIN`. Point each extra site's hostname at this same server. The shipped nginx loads the generated edge config. The bundled Caddyfile only lists `PUBLIC_HOST` and `BUILDER_HOST`, so a later hostname needs a Caddyfile edit, Cloudflare, or a wildcard certificate. See [Several sites](/guide/multisite). The operator checklist is `docs/how-to/multisite-go-live.md` in the repository.
