# How to connect an AI client by MCP

**Type:** how-to. For the full reference (rules, limits, tool groups, safety model) see
[agent-gateway.md](../agent-gateway.md). For a guided first run see
[tutorials/first-page-with-mcp.md](../tutorials/first-page-with-mcp.md).

## Before you start

- The agent gateway is on by default; set `SITEBUILDER_AGENT_GATEWAY=0` to turn it off (the routes then answer `404`). On Docker Compose, recreate the builder after editing `.env` (`docker compose up -d`); a plain `restart` does not reload it.
- For OAuth, also `SITEBUILDER_ORIGIN`: the public `https` address of this builder, with no path.
- For a bearer token: make one for yourself from **Your account** (click your name in the left rail, AI access, Issue a token). An admin can
  make one for you from **Settings, Users, AI access**. You can also use `npm run agent-token -- create --name ... --preset drafts`.
  It starts `sbt_`, acts as its person with their role on this site, and is shown **once** (only a hash is stored, so a
  lost one is regenerated, not recovered).
- The MCP address: `https://<builder host>/agent/mcp`. REST is at `/agent/v1`. With one site, that address is the site.
  With several sites, the address to give a connector is `https://<builder host>/agent/s/<slug>/mcp` (REST `/agent/s/<slug>/v1`).
  A token limited to exactly one site can also use `/agent/mcp`. A token for several sites gets `410` there and the
  message names the per-site address. Your token works on every site you can open, with your role there. On a site you
  cannot open it gets `403`. Settings › Agents, **Connect an AI app**, copies the right address for the site you are on.

## Claude Code

```bash
claude mcp add --transport http skewstone https://<builder host>/agent/mcp \
  --header "Authorization: Bearer sbt_..."
```

## Cursor, and clients configured by JSON

```json
{ "mcpServers": { "skewstone": { "url": "https://<builder host>/agent/mcp", "headers": { "Authorization": "Bearer sbt_..." } } } }
```

## ChatGPT, claude.ai, Grok and Cursor on the web

These apps connect with OAuth. Copy the MCP address from **Settings › Agents**, paste it into the app, then sign in
on this builder and allow the connection. The public steps are
[Connect an AI by MCP](https://docs.skewstone.com/guide/connect-ai.html). Cursor was tried on 19 December 2026.
ChatGPT, claude.ai and Grok have not been tried against a real install yet.

The builder must be reachable from the public internet on `/agent/`, `/oauth/` and `/.well-known/` (for example a
Cloudflare Access bypass on those paths: [agent-gateway.md, Cloudflare Access](../agent-gateway.md#cloudflare-access)).
Behind Cloudflare, also skip bot checks on those paths ([how-to/cloudflare.md](cloudflare.md)).

A builder that is only on a private network (a tailnet) cannot be reached by a web connector. Use a desktop or
command-line client on a machine on that network.

## Private installs: a tailnet door

To keep the agent gateway off the public internet entirely, publish only `/agent/` on a private network.

1. Add a loopback-only nginx listener that proxies to the builder and passes only `/agent/` (everything else
   `404`).
2. Publish it on your tailnet, never through a public tunnel:

   ```bash
   tailscale serve --bg --https=8446 http://127.0.0.1:8086
   ```

3. Set `SITEBUILDER_DEMO_AGENT_ORIGIN` (demo) or `SITEBUILDER_ORIGIN` (a private builder) to the tailnet address so
   Settings, Agents shows the right URL.
4. Connect the client from a machine on the tailnet:
   `https://<machine>.<tailnet>.ts.net:8446/agent/mcp`.

Turn the door off with `tailscale serve --https=8446 off`.

The public demo uses exactly this shape, with sandbox-scoped, capped tokens: see
[how-to/demo-mode.md](demo-mode.md#the-private-agent-door) and [ADR 0023](../decisions/0023-demo-agent-door.md).

## Check it works

```bash
curl -s https://<builder host>/agent/v1/site -H "Authorization: Bearer sbt_..."
```

You should get the site name and what the token may do. `401` means a missing or wrong token; `404` means the
gateway is off or the path is not routed. In a chat, ask "What can you do on this site?"; the AI calls `get_site`.

To see exactly what an AI sees: `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter the URL and
the header.

## Revoke or pause

An admin or operator token can also do it from chat: `create_token`, `rotate_token` and `revoke_token` (the new secret comes back once, in the chat). Minted secrets come back in the AI's reply, so they sit in the chat history and in the AI provider's logs. Run agents that hold an admin or operator token on a provider or plan that does not train on your chats and keeps little or no data (zero data retention where offered), give minted tokens an expiry, and rotate or revoke one if a chat may have leaked.

Revoke or regenerate on Your account or Settings, Users, AI access (Settings, Agents shows the activity and has the rules and pause controls), or `npm run agent-token -- revoke agt_...`. `npm run agent-token -- pause-all` stops every token
at once (`resume-all` undoes it).
