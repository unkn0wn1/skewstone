# How to share a draft with a preview link

**Type:** how-to. Decision and threat model: [ADR 0022](../decisions/0022-preview-links.md).

A preview link lets someone without a builder login see a draft exactly as it will publish. It is read only, pinned
to the draft as it was when you made the link, and ends after 7 days by default (30 at most). The address is
`https://<builder host>/s/<secret>`. The secret is 43 characters. A shorter `/s/<slug>/` is a builder page, not a link.

## Turn the feature on (admin, once)

1. The builder origin (`SITEBUILDER_ORIGIN`) is the address written into a new link. Set `SITEBUILDER_PREVIEW_ORIGIN`
   only when the link should use a different origin. Leave it unset to use the builder.
2. nginx on the builder host already serves a 43-character `/s/<secret>` and drops cookies and the authorization header
   on that path. Do not send every `/s/` request there: site pages live under `/s/<slug>/`.
3. In the builder: **Settings, Security, Preview links**: on.

`SITEBUILDER_PREVIEW_LINKS=0` switches the feature off whatever the setting says (the kill switch).

## Make a link

Open the draft page and press **Share preview**. The dialog opens over the page. Choose how long it lasts, and
copy the link. It is shown once. Anyone who can edit the page can share it (publisher and up), including an agent
token or the assistant acting as that person (`create_preview_link` on MCP / `/agent/v1`).

## See and end links

The dialog lists the page's active links with their expiry and view count. **Revoke** ends one at once. A link
also ends when the page goes live (it then points at the live page), when the page is binned, or when the person who
made it loses access.

## What the viewer sees

The draft, drawn by the publish renderer, with a banner saying it is a preview and, if the draft has changed since,
that a newer draft exists. Search engines are told not to index it. A plugin widget that needs a script shows a note
that it runs once the page is published. The script does not run.
