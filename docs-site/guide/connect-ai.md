---
title: Connect an AI by MCP
---

# Connect an AI by MCP

Skewstone has an agent gateway: an MCP server at `/agent/mcp` and the same operations as REST at `/agent/v1`. A chat
AI connected to it can read your site, draft pages and changes, preview them, and publish when you say so.

## 1. Switch it on

Set `SITEBUILDER_AGENT_GATEWAY=1` on the builder and restart. Until then the routes answer 404. On a Docker Compose install, add that line to the install's `.env` and recreate the builder (`docker compose --env-file … -f deploy/docker-compose.yml up -d`). A plain `restart` does not reload `.env`.

## 2. Make a token

A token belongs to a person. In the builder, click your name in the left rail to open **Your account**, and under
**AI access** choose **Issue a token**. An admin can do the same for anyone from **Settings, Users, AI access**, for
example when a colleague asks to use their own AI with the site.

The secret starts `sbt_` and is shown **once**, as a ready-made `claude mcp add` line for this site. Only a hash is
stored, so if it is lost you regenerate the token (the old secret stops working at once) rather than read it again. You
can also revoke it there. The token acts as its person, with their role on the site: it can never do more than that
role allows, and it stops if they are deactivated. **Settings, Agents** shows what each token has done, and is where an
admin sets rules, limits and an expiry, or pauses a token.

## Token access

Each token has one of two access levels.

- **Read only**: the token can read the site. Every write is refused.
- **Full access**: the token has the same rights as its owner's role on the site, including editing and
  publishing, unless deny rules narrow it. It can never do more than that role allows.

## 3. Connect your client

Claude Code:

```bash
claude mcp add --transport http skewstone https://builder.example.org/agent/mcp \
  --header "Authorization: Bearer sbt_..."
```

Cursor and other clients configured by JSON:

```json
{ "mcpServers": { "skewstone": { "url": "https://builder.example.org/agent/mcp", "headers": { "Authorization": "Bearer sbt_..." } } } }
```

With one site, `/agent/mcp` is that site. With several sites, give the connector `/agent/s/<slug>/mcp`. A token limited
to exactly one site can also use `/agent/mcp`. A token for several sites gets `410` there, and the message names the
per-site address. On a site the person cannot open, the token gets `403`. The setup line in the builder already has
the right address for the site you are on.

Web connectors (ChatGPT, claude.ai, Grok) run in the provider's cloud. They need the builder's `/agent/` path to be
reachable from the internet and a screen that can send an `Authorization` header; OAuth is not offered yet. A
builder on a private network (for example a tailnet) is reachable only from desktop or command-line clients on that
network.

If the builder is behind Cloudflare, Browser Integrity Check, Bot Fight Mode and managed challenges block those
plain HTTP clients on `/agent/`, and they also break `/oauth/` and `/.well-known/oauth-*`. Add the WAF skip rule
in [Put Cloudflare in front](/guide/cloudflare). Bot Fight Mode cannot be skipped by a rule.

## 4. Ask for a page

> Make a landing page for our spring open day from the Landing page type: a hero with our hall photo, three
> reasons to come, and a button to the booking form. Draft only.

The AI builds it from your page types and blocks, in one change. It can change one field in a list or a card
without sending the whole list again. Ask it to show you the draft (a picture, or a link you can open) and say
what changed, then say "publish it". "Undo that change" puts things back.

Every edit is a draft until it is published. The AI uses the same blocks, validation and rights as the person the token acts for — including Custom HTML when that site setting is on.

Full details, including rules, limits and the safety model, are in the repository:
[agent-gateway.md](https://github.com/unkn0wn1/skewstone/blob/main/docs/agent-gateway.md).
