# Plan: fresh-install test, fixes, then cut v0.3.1

Slug: `fresh-install`. Size M. Dev-server port if needed: 3107.

## Why

Nobody has installed Skewstone from the public repo on a clean machine by following the docs. This is the last check
before anyone downloads it. The acceptance bar is a stranger with a Linux box who gets a working builder and a
published page by following the README, with no help.

## What the clean install showed

Tried on a throwaway Ubuntu 24.04 VM (`skewstone-fresh`, 2 vCPU, 4 GB, 20 GB) from the public GitHub repository,
following `docs-site/guide/vps.md`. Docker's convenience script, the clone, the quickstart and the first admin all
succeeded. `GET /api/health` inside the builder was OK. Two things blocked a stranger:

1. **Private names.** The guide has no path for a name that cannot get a public certificate. Caddy asked Let's
   Encrypt for `site.skewstone.test` and `builder.skewstone.test`. Let's Encrypt rejected them (`Domain name does not
   end with a valid public suffix`). HTTP answered 308 to HTTPS, and the TLS handshake failed. `*.localhost` already
   gets a local certificate; other private names do not.
2. **The upgrade the guide describes.** `sudo ./deploy/quickstart.sh` with no flags fails once `.env` exists, because
   `--site`, `--builder` and `--email` are still required. The guide says to run the quickstart again. The image also
   has no `.git` directory, and the quickstart does not pass `SITEBUILDER_BUILD_COMMIT`, so the running version is
   only `package.json`. A rebuild of the same version does not queue the upgrade re-render.

The guide checks out `git describe --tags --abbrev=0`. On this date that tag is v0.3.0. The trial continued on
`main`. Cutting v0.3.1 makes that tag current, so the guide's checkout line stays.

3. **Settings › System showed `unknown`.** The screen read `npm_package_version`. The container starts with `node`, so npm never sets that variable. It now uses the same version as the upgrade stamp: `package.json`, plus the build commit when the image has one.

Left alone: the `--email` flag is the first admin, and Caddy's ACME account has no contact. The guide assumes
`ssh root@`; a sudo user has to re-login before `docker` works without `sudo`. Neither blocked the root path. The
seeded Home page refuses to publish until it has a Hero; a new page published and the public site served it.

## Fix

- `deploy/quickstart.sh --tls internal` writes `CADDY_GLOBAL_OPTIONS=local_certs`. The Caddyfile's global block
  expands that to `local_certs`, so Caddy signs every name itself. Unset, Let's Encrypt is unchanged.
- When `.env` already has the site, the builder and the email, a later run can omit those flags.
- The quickstart exports `SITEBUILDER_BUILD_COMMIT` from `git rev-parse HEAD` before `docker compose up --build`.

## Release

After this is on `main`, cut v0.3.1 as in `docs/releasing.md`. Do not publish the npm package and do not deploy.
