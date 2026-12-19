---
title: Get started
---

# Get started

Skewstone is an AI-first CMS. The AI can do everything a user can do, authorized only by that user's role. Connect ChatGPT, Claude or Grok over MCP and ask for the page you need. It builds from your page types, blocks and brand through the same validation and publish path as the UI. The site goes live as static HTML. The in-app assistant and the editor work on the same drafts.

You need Node 24. Node 22.22.3 or newer also runs the app. A server install does not need Node: [Deploy on a VPS](/guide/vps) pulls the published Docker image.

```bash
npm install
npm run seed
npm run dev
```

`npm run dev` serves the builder at `http://localhost:3000`. `npm run seed` creates a local database and prints a one-off admin password unless you set `SEED_ADMIN_PASSWORD`. MCP is at `http://localhost:3000/agent/mcp`. The gateway is on by default; set `SITEBUILDER_AGENT_GATEWAY=0` to turn it off.

The public demo, when it is running, is a separate copy of the builder at `https://demo-admin.skewstone.com`. The sign-in on that host is published on the marketing page. It is not the password for your own install.

Company OpenID Connect sign-in is described in [Company sign-in](/guide/sign-in).

Next: [Connect an AI by MCP](/guide/connect-ai), then the [Editing overview](/guide/editing).
