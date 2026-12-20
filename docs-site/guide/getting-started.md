---
title: Get started
---

# Get started

Skewstone is an AI-first CMS. The AI can do everything a user can do, authorized only by that user's role. Connect ChatGPT, Claude or Grok over MCP and ask for the page you need. It builds from your page types, blocks and brand through the same validation and publish path as the UI. The site goes live as static HTML. The in-app assistant and the editor work on the same drafts.

This page is the local native path: Node on your machine, the builder in the browser. A server install uses Docker: [Deploy on a VPS](/guide/vps).

## What you need

- Node 24. Node 22.22.3 or a later 22.x also runs the app. Older 22.x builds, including some distribution packages, are below that floor.
- Git.

## Clone a release and start the builder

```bash
git clone https://github.com/unkn0wn1/skewstone.git
cd skewstone
git fetch --tags
git checkout v0.4.0
npm install
mkdir -p .data/backups
export SITEBUILDER_BACKUP_DIR="$PWD/.data/backups"
npm run seed
npm run dev
```

`git checkout v0.4.0` installs the latest tagged release. Stay on the default branch if you want the code these docs describe. An annotated tag is not a commit; Git will say so and then check out the commit the tag names.

On a fresh install, `npm run seed` creates the operator and the first site. It writes `.data/install.db` for user accounts and sessions, then sets up that site under `.data/sites/<id>/` with a draft Home page. The default admin is `admin@example.org`, and the command prints a one-off password unless you set `SEED_ADMIN_PASSWORD`. Sign in with that email and password. There is no separate first-run screen to create the operator.

The default backup folder is `/opt/skewstone/backups`, which a local account usually cannot create. Set `SITEBUILDER_BACKUP_DIR` as above, or the builder shows that the last backup failed.

`npm run dev` serves the builder at `http://localhost:3000`. Another port: `PORT=3100 npm run dev`. With one site, MCP is at `http://localhost:3000/agent/mcp`. After a second site exists, that short address answers 410 and names `/agent/s/<slug>/mcp`. The gateway is on by default; set `SITEBUILDER_AGENT_GATEWAY=0` to turn it off.

## After you sign in

1. Open the draft Home page, change the words, and press **Publish**. A Home page needs a Hero section; seed already puts a text Hero on it.
2. To add another page, choose **New page**. A new Standard page starts empty. If you add a Hero, its default look uses a sample photo that is not in the media library, and Publish stops until you switch the Hero look to **Text**, choose a photo from the library, or type `Publish anyway?`.
3. An operator can create another site from **Global, Sites**.

Publish writes static HTML under `.data/sites/<id>/current/`. This native path does not start nginx, so `http://localhost:3000/` is the builder, not the public site. The editor preview is the draft. To open the published site as a visitor would, use [Deploy on a VPS](/guide/vps).

Issue a bearer token from **Your account, AI access**. Then a REST read is `GET /agent/v1/site` with `Authorization: Bearer sbt_…`. With several sites, use `/agent/s/<slug>/v1/site`. See [Connect an AI by MCP](/guide/connect-ai).

One install can hold more than one site. An operator opens **Global** for people, tokens, mail, company sign-in, backups and sites. See [Several sites](/guide/multisite) and [Global](/guide/global).

The public demo, when it is running, is a separate copy of the builder at `https://demo-admin.skewstone.com`. The sign-in on that host is published on the marketing page. It is not the password for your own install.

Company OpenID Connect sign-in is described in [Company sign-in](/guide/sign-in).

Next: [Connect an AI by MCP](/guide/connect-ai), then the [Editing overview](/guide/editing).
