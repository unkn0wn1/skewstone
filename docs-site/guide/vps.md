---
title: Deploy on a $6 VPS in 10 minutes
---

# Deploy on a $6 VPS in 10 minutes

This puts Skewstone on one small server with automatic HTTPS. You need no Cloudflare account and no Node on the server: Docker runs the builder, nginx (the published site) and [Caddy](https://caddyserver.com) (certificates).

## What you need

- A VPS with 1 vCPU, 2 GB RAM and Debian 12/13 or Ubuntu 24.04 (Hetzner, DigitalOcean, Vultr and others all have one for about $6 a month). A local Compose run of the builder used about 70 MB at idle and about 220 MB with Chromium open; leave about 1 GB for the whole server (OS, nginx, Caddy and the builder). Building the image from source needs about 3 GB, or swap; a 1–2 GB server is OOM-killed (exit 137) if it tries to build. A tagged release from v0.4.0 pulls the published image, so a 2 GB server is enough unless you pass `--build`.
- A domain, with two names pointing at the server's IP address (A records, and AAAA if it has IPv6):
  - the public site, for example `example.org`
  - the builder, for example `builder.example.org`
- A later site needs its own hostname on that same IP (for example `harbour.example.org`, or a custom domain). nginx will serve it once DNS points here. The bundled Caddyfile only lists the first site and the builder. `PREVIEW_HOST` is not needed: preview links are served on the builder host. Leave it unset. Add a later site name to `deploy/Caddyfile` and recreate Caddy, or put Cloudflare (or a wildcard certificate) in front. See [Several sites](/guide/multisite).
- Ports 80 and 443 open.
- Public names, if you want Let's Encrypt. A private trial (a `.test` name, or `site.localhost` and `builder.localhost`, in `/etc/hosts`) is below, and needs `--tls internal`. Some machines do not resolve `*.localhost` until those names are in `/etc/hosts`.

## 1. Install Docker and get the code (3 minutes)

This guide describes the current code. The latest tagged release is v0.4.0. That release publishes `ghcr.io/unkn0wn1/skewstone:0.4.0`. v0.3.1 and earlier built from source.

```bash
ssh root@your-server
curl -fsSL https://get.docker.com | sh
git clone https://github.com/unkn0wn1/skewstone.git /opt/skewstone-src
cd /opt/skewstone-src
```

To install the latest tagged release:

```bash
git fetch --tags
git checkout v0.4.0
```

`git describe --tags --abbrev=0` also names that tag. An annotated tag is not a commit; Git prints a warning and then checks out the commit the tag names.

To install the code this guide describes, stay on the default branch.

## 2. Run the quickstart (5 minutes)

```bash
sudo ./deploy/quickstart.sh --site example.org --builder builder.example.org --email you@example.org
```

It creates `/srv/skewstone` (database, media, published files, backups and `.env`), starts the three containers and creates the first admin. **Copy the password it prints**; it is shown once. Caddy fetches the certificates the first time each name is visited. Pass `--dir` to use another folder. The `.env` file is mode 600 and owned by root, so later `docker compose` commands need `sudo` unless you are root.

The quickstart pulls `ghcr.io/unkn0wn1/skewstone:<version>` for this checkout. Pass `--build` to skip the pull and build from source. Building needs about 3 GB of RAM, or swap. If the pull fails, the script builds from source.

Back up `SITEBUILDER_SECRET_KEY` from `/srv/skewstone/.env` somewhere other than this server. Without it, stored secrets (AI key, mail tokens) have to be entered again.

## Private names

Let's Encrypt only issues certificates for public names. For a trial on a machine you can reach, put two names in `/etc/hosts` on that machine and on the server (for example `site.example.test` and `builder.example.test`), and tell Caddy to sign the certificates itself:

```bash
sudo ./deploy/quickstart.sh --tls internal --site site.example.test --builder builder.example.test --email you@example.org
```

Open the same `https://` addresses. The browser warns until you trust Caddy's root (`ERR_CERT_AUTHORITY_INVALID` until then). Copy it off the server:

```bash
docker compose --env-file /srv/skewstone/.env -f deploy/docker-compose.yml --profile https cp caddy:/data/caddy/pki/authorities/local/root.crt caddy-root.crt
```

Add `caddy-root.crt` to the trust store on the machine you browse from. `curl --cacert caddy-root.crt` checks the certificate without installing it.

This guide uses ports 80 and 443. A trial that cannot bind those ports can set `SITEBUILDER_CADDY_HTTP_PORT` and `SITEBUILDER_HTTPS_PORT` in `.env` and recreate Caddy. Then set `SITEBUILDER_ORIGIN` to the exact browser origin, including the port (`https://builder.example.test:18443`). Sign-in checks that origin; a mismatch answers "This request did not come from the builder." HTTP on nginx's loopback port cannot sign in: the session cookie is Secure, and the origin is not `SITEBUILDER_ORIGIN`.

## 3. Sign in and secure your account (2 minutes)

1. Open `https://builder.example.org` and sign in with your email and the printed password.
2. Change the password, then turn on **two-factor sign-in** on Your account (the menu under your name) with any authenticator app. Save the recovery codes. An operator can later add [company sign-in](/guide/sign-in) in **Global, Sign-in**.
3. Open the draft Home page, change the words, and press Publish. A Home page needs a Hero section; seed already puts a text Hero on it. The page appears at `https://example.org`. Until Home is published, the public site answers 403. `/volunteer` redirects to `/volunteer/`.

## Good to know

- **MCP is on by default.** Connect an AI at `https://builder.example.org/agent/mcp`. Set `SITEBUILDER_AGENT_GATEWAY=0` in `.env` and recreate the builder (`docker compose ... up -d`) to turn the gateway off. See [Connect an AI by MCP](/guide/connect-ai).
- **Cloudflare is optional.** You can still put Cloudflare in front later (cache, purge on publish, Access on the builder). Follow [Put Cloudflare in front](/guide/cloudflare). Set the Access values in `.env` and recreate the builder (`docker compose ... up -d`). A plain `restart` does not reload `.env`.
- **Backups** go to `/srv/skewstone/backups` (Global › Backups). Only an operator can run them. Copying them off the server is up to you.
- **Upgrades:** take a backup, then `git fetch --tags && git checkout <new tag>` and run `sudo ./deploy/quickstart.sh` again from that checkout. With an existing `.env` you can omit `--site`, `--builder` and `--email`. It keeps your `.env` and data. It pulls the new image; pass `--build` to build from source. The same pull is `docker compose --env-file /srv/skewstone/.env -f deploy/docker-compose.yml --profile https pull && docker compose --env-file /srv/skewstone/.env -f deploy/docker-compose.yml --profile https up -d`. From v0.3.1 the first start of this release copies the site into `sites/<id>/`. The first start also re-renders every live site in the background. Drafts are not published. When it has finished, **Settings, Releases** shows a new Live release (Full rebuild) and Recent activity shows `site.rebuilt`.
- **Logs:** `docker compose --env-file /srv/skewstone/.env -f deploy/docker-compose.yml --profile https logs -f builder`.
- **Locked out of two-factor?** `docker compose ... exec builder npm run reset-2fa -- you@example.org`.
- **Email** (invites, password resets) needs Google Workspace connected in **Settings, Integrations**, or the install mailer in **Global, Mail**. A site mailer is used first. Otherwise invite links can be copied by hand. See [Global](/guide/global).
