---
title: Connect an AI by MCP
---

# Connect an AI by MCP

Skewstone has an agent gateway: an MCP server at `/agent/mcp` and the same operations as REST at `/agent/v1`. A chat
AI connected to it can read your site, draft pages and changes, preview them, and publish when you say so.

ChatGPT, claude.ai, Grok and Cursor can connect with OAuth. You paste the site's MCP address, sign in on this builder,
and allow the app. Developer tools and scripts can still send a bearer token.

## 1. The gateway is on by default

The agent gateway is on by default; set `SITEBUILDER_AGENT_GATEWAY=0` to turn it off. The routes then answer 404. Every call still needs a token or an OAuth connection. After editing `.env`, recreate the builder (`docker compose ... up -d`); a plain `restart` does not reload `.env`.

OAuth also needs `SITEBUILDER_ORIGIN`: the public `https` address of this builder, with no path. `http://localhost` and
`http://127.0.0.1` work on a development machine. Until that address is set, bearer tokens still work and app
connections stay off.

The address must be reachable from the internet if the app runs in the provider's cloud. A builder on a private
network (for example a tailnet) is reachable only from desktop or command-line clients on that network.

## 2. Copy the MCP address

An admin opens **Settings › Agents**. Under **Connect an AI app**, choose **Copy**.

With one site, that address is `/agent/mcp`. With several sites, it is `/agent/s/<slug>/mcp` for the site you are on.
Paste that address into the app. The address picks the site a call talks to. After a second site exists, `/agent/mcp` and `/agent/v1` answer 410 and name the first site's per-site address.

## 3. Connect an AI app

The app sends you to this builder. Sign in, including two-factor if you use it. Then read the consent page and choose
**Allow**. Company sign-in uses the same builder session the consent page reads, so a person who signed in with a company provider can allow the app the same way.

The page says "This app calls itself …". The name is chosen by the app. Anyone can call their app "ChatGPT". The large
line is the real redirect domain. Check that domain before you allow the connection. For Cursor that domain is
`www.cursor.com`.

### Cursor

This path was tested on 19 December 2026 against a real install, from Cursor's MCP connector (including Grok Bot
inside Cursor). Cursor registered itself as "Cursor" with a `www.cursor.com` redirect. Sign-in, consent, and live
tool calls all worked.

Add a server whose config is the URL only:

```json
{ "mcpServers": { "skewstone": { "url": "https://builder.example.org/agent/mcp" } } }
```

With several sites, use `https://builder.example.org/agent/s/<slug>/mcp`. Cursor opens a browser on this builder.
Sign in, read the redirect domain, pick access, and choose **Allow**.

A bearer token still works in Cursor when you add an `Authorization` header. That path is under
[Bearer tokens](#bearer-tokens).

### ChatGPT

**Not yet tested with Skewstone.** The steps below follow OpenAI's current help:
[Connecting custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
and [Add a custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server). Those pages were
checked on 19 December 2026.

Custom MCP servers are for ChatGPT Business and Enterprise/Edu, on the web. On Business, only admins and owners can
create and publish them. On Enterprise/Edu, admins can grant selected members permission to create a connection.

1. Open **Plugins**.
2. Choose the plus button, then **Add custom MCP server**.
3. Enter a name. Under **Connection**, paste the MCP address from **Settings › Agents**.
4. Set authentication to **OAuth**.
5. Read the risk warning and tick **I understand and want to continue**.
6. Choose **Create as a plugin**. ChatGPT should send you to this builder to sign in and allow the connection.
7. Install the plugin. In a chat, type `@` and pick it.

OpenAI's help also says the authorization server should issue refresh tokens. Skewstone always returns a refresh
token when the app finishes sign-in. That ChatGPT path has not been tried here yet.

### claude.ai

**Not yet tested with Skewstone.** The steps below follow Anthropic's current help:
[Get started with custom connectors using remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
and [Add a connector that isn't in the directory](https://claude.com/docs/connectors/custom/add-unlisted). Those
pages were checked on 19 December 2026.

Claude calls the MCP address from Anthropic's servers. The builder must be on the public internet, on port 443.

On Free, Pro, Max or Ultra:

1. Open the connectors page.
2. Choose **Add**, then **Add custom connector**.
3. Paste the MCP address from **Settings › Agents**. Choose **Continue**.
4. Check the name. Under sign-in, keep **OAuth** if Claude detected it.
5. For the OAuth client, keep the option Claude selected. Skewstone supports Claude's published identity and
   automatic registration.
6. Choose **Add**. If the connector shows **Connect**, choose it and sign in on this builder.

On Team or Enterprise, an Owner first adds the connector in **Organization settings › Connectors**. Members then
open their connectors list and choose **Connect**.

### Grok

Tested with Skewstone in December 2026. The steps below follow xAI's current help:
[Connectors](https://docs.grok.com/grok/connectors) and
[Connector management](https://docs.grok.com/grok/connector-management). xAI's page says to enter the MCP URL and
complete whatever authentication it asks for. Check the redirect domain on the consent page before you choose
**Allow**.

1. Open [grok.com/connectors](https://grok.com/connectors).
2. Choose **New Connector**, then **Custom**.
3. Paste the MCP address from **Settings › Agents**.
4. Complete the sign-in Grok asks for. That should be this builder's consent page.

On Grok Business or Enterprise, a team admin first adds the connector in the cloud console: **Grok Business ›
Connectors**, then **Add Connector**, then **Other**, and the MCP address. Members then connect on
grok.com/connectors.

## What the consent screen means

- **Read only.** The app can read. Every write is refused.
- **Read and edit.** The app acts as you, with your role on each site. Publishing follows that role, the same as in
  the builder. There is no separate publish switch.

One connection covers every site you can open. A site you later lose stops working on its own. An operator can open
every site, including sites added later.

The address picks the site a call talks to. With several sites, give the app `/agent/s/<slug>/mcp` for the site you
want.

A connection lasts at most 30 days from consent. After that the app asks you to sign in again. Until then the app
refreshes its own access.

## See, pause and disconnect

**Settings › Agents**, under **Connected apps**, lists every app connection on this site: the name, the redirect
host, the access, and when it was last used. An admin can **Pause**, **Resume** or **Revoke** a connection there.

**Your account** (click your name in the left rail), under **AI access**, lists your own connections. Choose
**Disconnect** to end one. You cannot pause a connection from that page.

## Two switches

On **Settings › Agents**:

- The app-connections switch is on by default. The line reads **AI apps can connect to this site.** **Turn off**
  stops new connections and existing app calls on this site. Bearer tokens keep working. Other sites are unchanged.
  **Turn on** lets apps in again.
- **Pause all agents** stops every token and every app connection on this site until you choose **Resume all
  agents**.

## Bearer tokens

A bearer token is for developer tools and scripts that can send a header.

A token belongs to a person. In the builder, click your name in the left rail to open **Your account**, and under
**AI access** choose **Issue a token**. A site admin can do the same for anyone on that site from **Settings, Users, AI access**, for
example when a colleague asks to use their own AI with the site. An operator manages people from **Global, People**.

The secret starts `sbt_` and is shown **once**, as a ready-made `claude mcp add` line for this site. Only a hash is
stored, so if it is lost you regenerate the token (the old secret stops working at once) rather than read it again. You
can also revoke it there. The token acts as its person, with their role on the site: it can never do more than that
role allows, and it stops if they are deactivated. **Settings, Agents** shows what each token has done, and is where an
admin sets rules, limits and an expiry, or pauses a token. A token is not refused for publishing several times in an hour; a high hourly count raises an alert. An operator can also open **Global, Tokens** to see bearer
tokens and app connections across sites, and pause or revoke one token there.

### Token access

Each token has one of two access levels.

- **Read only**: the token can read the site. Every write is refused.
- **Full access**: the token has the same rights as its owner's role on the site, including editing and
  publishing, unless deny rules narrow it. It can never do more than that role allows.

### Connect a client with a token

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

## 4. Ask for a page

> Make a landing page for our spring open day from the Landing page type: a hero with our hall photo, three
> reasons to come, and a button to the booking form. Draft only.

The AI builds it from your page types and blocks, in one change. It can change one field in a list or a card
without sending the whole list again. Ask it to show you the draft (a picture, or a link you can open) and say
what changed, then say "publish it". "Undo that change" puts things back.

Every edit is a draft until it is published. The AI uses the same blocks, validation and rights as the person the
connection acts for, including Custom HTML when that site setting is on.

## Troubleshooting

**The app says it cannot connect.** Check that the gateway is on (the default; `SITEBUILDER_AGENT_GATEWAY=0` turns it off) and that
`SITEBUILDER_ORIGIN` is the public `https` address of this builder. The MCP address must be `https`. If a proxy or
Cloudflare sits in front, allow `/agent/`, `/oauth/` and `/.well-known/` through any bot check. On Cloudflare, follow
[Put Cloudflare in front](/guide/cloudflare). Bot Fight Mode cannot be skipped by a rule.

**The app says the connection is temporarily unavailable.** An admin has paused all agents, or turned off app
connections for this site. The connection itself is kept. When the switch is turned back on, the app can refresh and
carry on.

**The consent page shows a domain you do not recognise.** Cancel. The name on the page is chosen by the app. The
redirect domain is the one to trust.

**The app asks you to sign in again after about 30 days.** That is the end of the connection. Allow it again.

Full details, including rules, limits and the safety model, are in the repository:
[agent-gateway.md](https://github.com/unkn0wn1/skewstone/blob/main/docs/agent-gateway.md).
