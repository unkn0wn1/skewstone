# Plan: install anywhere (guide, Cloudflare notes, demo hostnames from env, guard test)

Slug: `install-anywhere`. Size M. Dev-server port if needed: 3102.

Status: implemented. The guard's search strings live in `tests/repo-hygiene.test.ts` and are not repeated in this file, so the guard can pass on the plan itself.

## Background

Skewstone is an open-source self-hosted site builder. The repository must describe the product, not the
maintainer's own servers. PR #407 already moved the project's own deploy bundles to a private ops repository and made
the release, plugin and demo docs host-neutral. This plan finishes the job.

## 1. The "Install anywhere" guide

Done. `docs-site/guide/hosting.md` (public docs) and `docs/08-hosting.md` (internal) describe hosting. `docs-site/guide/vps.md`
is the quickstart (`deploy/quickstart.sh`, Compose with nginx and Caddy). The hosting guide is "Install
anywhere": what Skewstone needs (a Linux host with Docker, or Node 22; one data folder; two hostnames, site and
builder), then short sections for: Compose with the bundled Caddy (link the VPS guide); your own nginx, Caddy or
Traefik in front (which headers and paths matter: `deploy/nginx.conf.template` and `deploy/proxy-real-ip.conf`);
Cloudflare in front; Node with systemd and no Docker; and a line that a hypervisor, a VPS or a home server is just a Linux host. Claims are checked
against the code and `deploy/env.example`.

Decision: Node with systemd and no Docker is not supported. `deploy/install.sh` and `deploy/quickstart.sh` both start
Docker Compose. `deploy/systemd.md` has no unit file and says the layout is not tested. The guide says so.

## 2. Cloudflare notes (in that guide)

Done.

- Cloudflare does not cache HTML by default, so `s-maxage=86400` on published pages does nothing until there is a
  Cache Rule ("cache everything" for the site hostname). Publish purges by tag when `SITEBUILDER_CLOUDFLARE_ZONE_ID`
  and a token (`SITEBUILDER_CLOUDFLARE_TOKEN` or the `cloudflare_token` secret) are set. A demo install uses
  `SITEBUILDER_DEMO_CF_ZONE_ID` and `SITEBUILDER_DEMO_CF_TOKEN` (`server/services/cloudflare.ts`).
- Cloudflare's browser integrity and bot checks block plain HTTP clients (Python's default user agent) on `/agent/*`
  on the builder hostname. The guide documents a WAF skip rule for `/agent/*` and `/.well-known/*` on the builder host.
- The builder hostname stays uncached.

## 3. Demo hostnames from env

Done. Demo mode reads hostnames from the environment. There is no built-in domain.

- `SITEBUILDER_SITES_ROOT_DOMAIN` (existing) is the parent domain. The session cookie is `.<that domain>`.
- `SITEBUILDER_ORIGIN` (existing) is the builder origin written into the golden snapshot.
- `SITEBUILDER_DEMO_RIVERSIDE_HOST` and `SITEBUILDER_DEMO_CORPORATE_HOST` are new. Riverside's public hostname is not
  the site slug, and the corporate site uses a custom hostname because its slug cannot be the reserved word used for
  that hostname. They are not derived in code.
- If a value is missing, demo mode refuses to start and `npm run demo:golden` refuses to build.
- Listed in `deploy/env.example` and `docs/how-to/demo-mode.md`.

## 4. Guard test

Done. `tests/repo-hygiene.test.ts` walks tracked files (`git ls-files`) and fails on maintainer-environment details:
container exec and push commands, three-digit container ids in the 100s, the two private data-directory trees, and the
hypervisor name, outside a short allow-list (`CHANGELOG.md`, `changes/released/**`, and the one line in the new guide
that says that hypervisor is just a Linux host). It prints the file and line on failure.

## Out of scope

The private ops repo; the quickstart script's behaviour; the plugin catalogue default (`plugins.skewstone.com` is the
real public catalogue and stays).

## Acceptance

- The new guide reads as one path for a stranger with their own server.
- Demo mode has no `skewstone.com` literals in `server/` except where it is the documented default catalogue.
- The guard test passes and fails if a container id in the 100s is added to a doc (checked, then removed).
- Existing demo tests still pass; they set the env.
