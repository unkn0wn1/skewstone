# Tutorial: install Skewstone and publish a first page

**Type:** tutorial. **Time:** about 45 minutes. **You need:** a small Linux server with Docker and Docker Compose,
a domain on Cloudflare, and this repository checked out on the server.

## 1. Prepare the install directory

```bash
deploy/install.sh --dir /srv/sitebuilder
```

This creates the data, media and site folders and writes `/srv/sitebuilder/.env` with a new secret key (keep a
copy of the key somewhere safe; it is not in backups). Fill in the builder origin, the public and builder
hostnames, and, if you use Access, its audience in `.env`. Details: [16-operations.md, Install](../16-operations.md#install).

## 2. Pull and start

Run the `docker compose` commands the install script printed. They pull `ghcr.io/unkn0wn1/skewstone:<version>`
and start two containers: `builder` and `nginx`. `GET /api/v1/health` on the builder host should answer. To build
from the checkout instead, add `-f deploy/docker-compose.build.yml` and `--build`.

## 3. Make the first admin

```bash
docker compose exec -e SEED_ADMIN_EMAIL=you@example.org builder node --import tsx scripts/seed.ts
```

It creates the site under `sites/<id>/`, the starter page types, header and footer, and a draft Home page with a
text Hero. If you do not pass `SEED_ADMIN_PASSWORD`, a random password is printed once; change it after signing in.
`SEED_SAMPLE_PAGES=1` also adds an example page with a sample donation form (off by default). Restart the builder
after seed so nginx serves the new site.

## 4. Put Cloudflare in front

Point `example.org` and `builder.example.org` at the server (a tunnel or proxied DNS). Then add the Cache Rule,
purge token and WAF skip rule in [how-to/cloudflare.md](../how-to/cloudflare.md). Cloudflare Access in
front of the builder host is optional ([ADR 0007](../decisions/0007-single-site-install.md)). The public site is static files
from nginx; Cloudflare caches them only after that Cache Rule ([08-hosting.md](../08-hosting.md)).

## 5. Run the setup wizard and publish

Sign in at `https://builder.example.org/login`. The wizard asks for the site name, logo, colours and fonts
([06-setup-wizard.md](../06-setup-wizard.md)). Open the draft Home page, change the words, press **Publish**.
A Home page needs a Hero section. Until Home is published, the public hostname answers 403.

## Next

- Build pages from a chat: [first-page-with-mcp.md](first-page-with-mcp.md).
- Deploys, backups and rollback: [how-to/deploy-and-rollback.md](../how-to/deploy-and-rollback.md).
