---
title: Several sites
---

# Several sites

One Skewstone install can hold more than one site. That is the default: the pool starts once a site exists, and `SITEBUILDER_MULTISITE` is ignored (see [Install anywhere](/guide/hosting)). An install with one site keeps the plain paths. An operator opens **Global** at `/global` for install-wide screens. See [Global](/guide/global).

## What changes for you

- **One sign-in, a role per site.** You sign in once. Each site gives you a role there (publisher, designer or admin), and the builder shows only what that role allows. A person who is not a member of a site gets a "not found" page on it, whether or not it exists.
- **Addresses.** With one site, the builder stays at the plain paths, for example `/pages`. With several sites, a signed-in browser's plain paths are the last site that session opened, and every site is also under its own prefix, for example `/s/harbour/pages`.
- **Site switcher.** If you can open more than one site, the site name at the top of the left menu is a drop-down. Choosing another site reloads the builder on that site. An operator can open every site, so they see the switcher once a second site exists.
- **Most things are per site.** Pages, media, brand, settings, plugins (and which version of each) and published files belong to one site. Backups cover the whole install. A bearer token or an app connection belongs to a person and can open every site that person can open, unless the token is limited to named sites.
- **AI connections.** An app connection or a bearer token is made for a person and works on every site they can open, with their role there. The address to give a connector is `/agent/s/<slug>/mcp`. With one site, `/agent/mcp` is that site. With several sites, a token limited to one site can use `/agent/mcp`; a token for several sites is told the per-site address. An OAuth connection uses the per-site address. On a site the person cannot open, the call gets `403`. See [Connect an AI by MCP](/guide/connect-ai).
- **Create a site.** A platform operator opens **Global, Sites**, picks a kit or starts empty, types a name (and optionally an address name, used in `/s/<slug>` and the built-in hostname) and chooses Create site. They become the first admin and can open it in the builder straight away. The same call is `POST /api/v1/sites`. The same screen lists every site, including archived ones, and can archive a site or put it back. Files stay.
- **Invites.** A site admin invites from **Settings, Users**. An operator invites from **Global, People** and picks the site. If they already have an account, they can sign in and open that site at once. If they are new, the invite is emailed when the site can send mail, or when the install mailer is set. Otherwise you are shown a one-time link (`/invite#token=…`): it works once, for 7 days. They set a name and password on that page, or sign in with a company provider when one is enabled. If their email domain must use company sign-in, the password form is hidden. The token is stored hashed in the install database and is not shown again. A site admin is not told whether the email already had an account.
- **People.** An operator opens **Global, People** for everyone on the install. The list shows one row per person. Add a person opens the invite form. Open a person for their sites and account settings. A site admin stays on **Settings, Users** and sees people on sites they administer.
- **Platform operators** can open every site without being a member of it, and can create sites. What they do is recorded in the audit log. An operator can grant that flag from **Global, People**.

## Addresses

**Settings, Domains** lists this site's addresses. **Settings, General** shows the primary host and does not change it. An admin can add a custom hostname. The screen shows the DNS records to create: a CNAME pointing at the site's built-in address (or an ALIAS / flattened CNAME for a bare domain such as `example.org`), and a TXT record at `_skewstone.<hostname>` that proves the domain is yours. The new address stays waiting for DNS until a platform operator checks those records and puts it live, or marks it failed. An admin can make a live address the primary (the others redirect) or remove a custom address that is not the live primary.

A second site gets its public address from DNS and the edge, not from a new server. Point that site's hostname (the built-in `<slug>.example.org`, or a custom domain) at the same machine as the first site. The builder writes `sites.conf`; the shipped nginx loads it, so the new host is served after nginx reloads.

With the bundled Caddy, `deploy/Caddyfile` only names `PUBLIC_HOST` and `BUILDER_HOST`. `PREVIEW_HOST` is not needed: preview links are served on the builder host. Caddy will not obtain a certificate for a later site until that hostname is added to the Caddyfile and the Caddy container is recreated, or TLS is terminated somewhere else (Cloudflare, or a wildcard certificate for `*.example.org`). `--tls internal` still only signs the names in the Caddyfile. There is no ask endpoint for on-demand certificates yet.

Built-in addresses such as `<slug>.example.org` work at nginx when the wildcard DNS and edge config are in place. HTTPS for those names still needs a certificate that covers them.

## Not available yet

- Cloudflare for SaaS (automatic DNS checks and certificates). Confirmation is done by hand today.
