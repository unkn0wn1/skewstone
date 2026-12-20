---
title: Global
---

# Global

An operator opens **Global** from the left menu. The address is `/global`. These screens belong to the whole install, not to one site. A site admin does not see them.

The Global home lists:

- **Sites.** Every site: create, archive, restore, and open.
- **System.** Version, disk, each site's queue, last backup, root domain and Cloudflare zone.
- **Backups.** The backup folder, optional encryption, recent runs, and Back up now. Backups cover the whole install.
- **People.** Everyone on the install. Open a person for their sites, the operator flag, two-factor reset, and deactivate.
- **Tokens.** Bearer tokens and app connections across sites. Pause or revoke one token here.
- **Mail.** The install mailer.
- **Sign-in.** Company OpenID Connect providers, and domains that must use them.

A site admin stays on that site's Settings screens. People on sites they administer are under **Settings, Users**.

## Mail

Connect Google Workspace in **Global, Mail**. A site with its own mailer, in **Settings, Integrations**, keeps sending as itself. A site with none uses the install mailer. If neither is set, invites are not emailed: the builder shows a one-time link instead.

Each of those screens shows the exact Google redirect URI for that mailer, with a **Copy** button. Add that URI to the Google OAuth client as an authorised redirect. A mismatch is Google's `redirect_uri_mismatch` error.

The install mailer URI is:

`https://<builder>/api/v1/install/mail/google/callback`

A site mailer uses:

`https://<builder>/api/v1/settings/mail/google/callback`

**Workspace domain** is optional on both screens. When it is set, Google's account chooser only offers accounts on that domain (`hd=<domain>`), and Connect refuses an account outside it. Leave it blank to allow any Google account the OAuth client accepts.

When the install mailer sends for a site, the from address is the site's from address if Google accepts it. If Google refuses that address, mail goes from the install default, with reply-to set to the site address. The site's Integrations screen says which mailer is in use.

See [Several sites](/guide/multisite), [Company sign-in](/guide/sign-in) and [Connect an AI by MCP](/guide/connect-ai).
